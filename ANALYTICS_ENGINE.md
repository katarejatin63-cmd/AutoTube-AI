# ANALYTICS_ENGINE.md — YouTube Analytics Intelligence Engine

## 1. Official API Scope & Sources

Implemented in `packages/api/src/analytics/youtubeAnalyticsService.ts` and `packages/api/src/routes/analytics.ts`:
- **No Scraping:** AutoTube AI never scrapes YouTube Studio.
- **OAuth Scope:** Incremental authorization for `https://www.googleapis.com/auth/yt-analytics.readonly` via `includeAnalyticsScope: true` on `POST /api/v1/youtube/oauth/start`.
- **APIs Used:**
  - `GET https://youtubeanalytics.googleapis.com/v2/reports` (`ids=channel==MINE`) for channel overview (`views`, `estimatedMinutesWatched`, `averageViewDuration`, `subscribersGained`, `subscribersLost`, `likes`, `comments`, `shares`), daily series (`dimensions=day`), per-video summary (`dimensions=video`), and optional retention curve (`dimensions=elapsedVideoTimeRatio` -> `audienceWatchRatio,relativeRetentionPerformance`).
  - `GET https://www.googleapis.com/youtube/v3/videos?part=snippet` (1 quota unit) to populate video titles, `publishedAt`, and tags when `youtube.readonly` is granted.

## 2. Honest Unavailable Metrics Policy

- Standard targeted `reports.query` calls do not reliably supply `impressions` or `impressionCtr` (those require separate **YouTube Reporting API** bulk reach report jobs).
- AutoTube AI stores and returns `impressions: null` and `impressionCtr: null` with metadata `unavailable_from_reports_query_requires_reporting_api_reach_bulk`.
- Desktop `AnalyticsView` renders `null` as **`Unavailable (API)`** — never fabricated as `0`.

## 3. Database Tables (Migration `010`)

- `analytics_sync_jobs` — idempotent sync records (`QUEUED`, `SYNCING`, `COMPLETED`, `PARTIAL`, `BLOCKED`, `FAILED`), quota usage, error code.
- `channel_analytics_snapshots` — periodic channel aggregates with `verification_status` and `data_freshness` (`fresh`, `stale`, `unavailable`, `mock_fixture`).
- `video_analytics` — per-video metrics + JSON `retention_curve` array.
- `analytics_metric_history` — historical daily time-series rows for longitudinal trend comparison.
- `analytics_insights` — deterministic rule-based insights with `sample_size`, `confidence_label`, `is_deterministic`, `correlation_warning`, and confirmation status.
- `analytics_reports` — saved deterministic report snapshots.

## 4. Deterministic Insights & Channel Brain Loop

- Because live external AI inference remains `BLOCKED`, all Phase 8 insights are strictly **deterministic rule-based calculations** (`isDeterministic: true`) — never labeled as AI reasoning.
- **Minimum Sample Thresholds:** `MIN_VIDEOS_FOR_STRATEGY_INSIGHT = 3` and `MIN_VIEWS_FOR_COMPARISON = 50`. Fewer than 3 videos produce `confidenceLabel: 'insufficient_sample'`.
- **Correlation Warning:** Every insight warns that correlation does not prove causation and no strategy shift happens automatically from a single outlier.
- **Owner Confirmation:** `POST /api/v1/analytics/:channelId/insights/:insightId/confirm` persists confirmed insights into Channel Brain memory with `source: 'verified_analytics_confirmed'`.

## 5. Quota, Sync & Data Deletion

- HTTP `429` or missing `yt-analytics.readonly` pauses sync safely (`BLOCKED`, zero fake snapshots).
- Repeated syncs for the same channel/date-range/mode deduplicate `COMPLETED` jobs (`deduplicated: true`).
- `POST /api/v1/privacy/delete` with `categories: ['analytics_data']` removes all 6 analytics tables for the owner while preserving security audit events.
- **Current Live Status:** Mock-verified only (`phase8AnalyticsAndCredentials.test.ts`). Live YouTube Analytics retrieval remains **`REQUIRES AUTHORIZATION`**.
