# API_DOCUMENTATION.md — Cloud API Contracts (Phase 9)

Base path: `/api/v1` (plus `/api/health`).
- **`GET /api/health` (Public, non-sensitive — updated Phase 10.1):** Returns `{ status: 'ok' | 'degraded', service: 'autotube-cloud-api', version: '0.1.0', database: { driver, connected, error }, worker: { status: 'CONNECTED' | 'UNAVAILABLE' | 'UNKNOWN', activeCount }, scheduler: { status: 'CONFIGURED' | 'UNAVAILABLE' | 'UNKNOWN' }, timestamp }` (`200` when DB connected, `503` when DB offline). Zero secrets, worker IDs, or DB credentials exposed.
- Owner routes: `Authorization: Bearer <sessionToken>`.
- Bootstrap: `X-Bootstrap-Token` | Worker: `X-Worker-Token` | Scheduler: `X-Scheduler-Token`.
- Global JSON body limit: `100 KB`. Route-scoped caps apply **strictly** to `POST /api/v1/media/assets/upload` (`7 MB`) and `POST /api/v1/workers/render-jobs/:id/upload-output` (`65 MB`).

## AutoTube Shield Advanced Security (`/api/v1/shield`) *(Owner Auth + `MANAGE_SECURITY` — Phase 9)*
- `GET /api/v1/shield/events?limit=&severity=&eventType=` — Clamped `1..200` redacted security audit stream + Shield status.
- `GET /api/v1/shield/overview` — Real subsystem metrics, 4-layer honesty matrix, owner permissions, open alerts, and Emergency Mode status.
- `GET /api/v1/shield/network` & `PUT /api/v1/shield/network/policy` — Network runtime counters, suspicious origins, IP blocklist/allowlist, blocked HTTP methods, and request timeout config.
- `GET /api/v1/shield/credentials` — Vault metadata, key version, expiring connections, and `credential_access_audit` (zero secret values).
- `GET /api/v1/shield/skills` & `GET /api/v1/shield/workers` — Skill inspection/prompt-injection events, worker identities, and lease security logs.
- `GET /api/v1/shield/sessions`, `POST /sessions/:sessionId/revoke`, `POST /sessions/revoke-others` — Active session audit & immediate revocation (zero `tokenHash` returned).
- `GET /api/v1/shield/alerts`, `POST /alerts/evaluate`, `POST /alerts/:alertId/status` — 10 deterministic rule-based threat detections and acknowledgement/resolution.
- `GET /api/v1/shield/emergency`, `POST /emergency/activate`, `POST /emergency/recover` — Atomic Emergency Mode (`423` lock across uploads/credentials/skills/leases/scheduler; exact `"RECOVER AUTOTUBE SHIELD"` phrase required).
- `GET /api/v1/shield/checklist` — Cloud-vs-local security configuration checklist.

## Analytics Intelligence Engine (`/api/v1/analytics`) *(Owner Auth — Phase 8)*
- `GET /api/v1/analytics/:channelId/overview` — Returns latest channel snapshot, historical snapshots, per-video metrics (`impressions`/`impressionCtr` as honest `null` when unavailable), daily series, deterministic insights, reports, sync jobs, freshness, and topic/format/language breakdowns.
- `POST /api/v1/analytics/:channelId/sync` — Runs idempotent YouTube Analytics API v2 `reports.query` + Data API v3 `videos.list` sync (optional `includeRetentionForVideoIds`); blocks with `409 MISSING_ANALYTICS_SCOPE` or `QUOTA_EXHAUSTED` cleanly.
- `POST /api/v1/analytics/:channelId/insights/generate` — Generates deterministic rule-based insights (`isDeterministic: true`, minimum `3` video threshold, correlation warning).
- `POST /api/v1/analytics/:channelId/insights/:insightId/confirm` & `/dismiss` — Confirms insight (optionally persisting `verified_analytics_confirmed` memory into Channel Brain) or dismisses it.
- `GET /api/v1/analytics/:channelId/reports` & `GET /api/v1/analytics/:channelId/videos/:videoId/retention` — Retrieves saved reports or per-video `elapsedVideoTimeRatio` retention curve points.

## Integrations & Credential Center (`/api/v1/integrations`) *(Owner Auth — Phase 8)*
- `GET /api/v1/integrations/catalogue` — Returns allowlisted `INTEGRATION_CATALOGUE`, `FEATURE_DEPENDENCY_MAP`, and `validateIntegrationCatalogue()` result.
- `GET /api/v1/integrations/vault` & `/infrastructure` — Strictly returns masked metadata (`StoredCredentialSummary`) + read-only infrastructure secret statuses; **zero plaintext secrets ever returned**.
- `GET /api/v1/integrations/health`, `/dependencies`, `/history`, `/pricing` — 12-state health overview, 9-feature dependency readiness, redacted lifecycle/switch/security history, and INR 0 pricing governance matrix.
- `POST /api/v1/integrations/vault/rotate-key` — Re-encrypts stored vault credentials under a new 256-bit key and version tag (defined before `:integrationId` param routes).
- `POST /api/v1/integrations/vault/:integrationId` & `PUT .../vault/:integrationId` — Stores or replaces encrypted `v2:<keyVersion>:` credential with optimistic concurrency (`409 CONCURRENT_MODIFICATION`), rejecting infrastructure keys (`403 INFRASTRUCTURE_SECRET_PROTECTED`) and `PAID`/`UNKNOWN` providers (`403 COST_POLICY_BLOCKED`).
- `POST /api/v1/integrations/vault/:integrationId/upload` — Parses validated `google_oauth_client_json` / `service_api_key_json` in memory (`rawFileRetained: false`), rejecting `.zip`/`.env`/scripts/binary/`refresh_token`/extra fields.
- `POST /api/v1/integrations/vault/:integrationId/verify`, `/disconnect`, `DELETE .../vault/:integrationId` — Runs non-destructive provider probe (respecting expiration and `AI_EXTERNAL_PROVIDERS_VERIFIED`) or clears stored secrets.
- `GET /api/v1/integrations/selection`, `GET/PUT /api/v1/integrations/selection/:featureKey`, `POST .../selection/:featureKey/resolve` — Manages zero-cost selection/failover policies (`403` on `PAID`/`UNKNOWN`), evaluates eligible configured free providers, logs `provider_switch_events`, and pauses safely (`409`) if no free fallback remains.

## Privacy, Disclosures, Persistent Consent & Data Deletion (`/api/v1/privacy`) *(Phase 7.1)*
- `GET /api/v1/privacy/disclosures` — Returns YouTube Terms of Service (`https://www.youtube.com/t/terms`), Google Privacy Policy (`https://policies.google.com/privacy`), data accessed/stored/external providers, OAuth scopes, retention policy, and V1 single-owner personal app disclosure.
- `GET /api/v1/privacy/consent` & `PUT /api/v1/privacy/consent` *(Owner Auth)* — Inspects or saves persistent consent (`user_consent_records`) covering ToS/Privacy, scopes, publishing mode, default visibility, scheduled publication acknowledgement, and retention days.
- `GET /api/v1/privacy/inventory` *(Owner Auth)* — Inspects stored counts across channel profiles, connected OAuth vaults, analytics, memory, scripts/projects, media/render assets, upload jobs/schedules, and preserved security audit logs.
- `POST /api/v1/privacy/delete` *(Owner Auth)* — Requires explicit `"DELETE SELECTED DATA"` phrase; deletes selected categories + storage files cleanly, attempts remote OAuth revocation on `oauth_tokens` / `channel_profile`, and preserves redacted `security_events` audit logs.

## YouTube Publishing & Scheduling (`/api/v1/publishing`) *(Owner Auth — Phase 7 & 7.1)*
- `GET /api/v1/publishing/quota` — Returns Midnight-PT quota summary (`usedUnitsToday`, `dailyLimit`, `remainingUnits`, `uploadCallsToday`, `uploadDailyBucketLimit`, `uploadBucketRemaining`, `quotaWindowResetAt`) and OAuth config status.
- `GET /api/v1/publishing/autopilot/:channelId` — Returns channel profile, bound `AutopilotPolicy`, and current 24h / 7d upload counts.
- `PUT /api/v1/publishing/autopilot/:channelId` — Updates bounded `AutopilotPolicy`; rejects `enabled: true` unless `channel.publishingMode === 'autopilot'`, verified `CONNECTED` channel (`youtube.upload`), and active saved owner consent (`CONSENT_REQUIRED`).
- `POST /api/v1/publishing/autopilot/:channelId/pause` — Emergency pause (`automationActive = false`, `autopilot.enabled = false`).
- `GET /api/v1/publishing/jobs` & `GET /api/v1/publishing/jobs/:jobId` — Lists or inspects upload jobs, metadata revisions, `bytesUploaded`/`totalBytes`, schedule record, attempts, event log, and fresh 11-point `preconditions` (never exposes `resumableSessionEncrypted` or tokens).
- `POST /api/v1/publishing/jobs` — Creates an idempotent upload job from a `READY` render (`WAITING_FOR_APPROVAL` in Approval Mode; or `QUEUED` under verified consented Autopilot); requires explicit `privacyStatus`.
- `PATCH /api/v1/publishing/jobs/:jobId/metadata` — Saves validated metadata revision (`YoutubeMetadataSchema`, explicit `privacyStatus`), **invalidates any previous approval** (`WAITING_FOR_APPROVAL`, clears `approvalSnapshotHash` & single-use `approvalToken`), and audits `YOUTUBE_UPLOAD_APPROVAL_INVALIDATED`.
- `POST /api/v1/publishing/jobs/:jobId/schedule` — Sets IANA timezone schedule, rejects invalid/past/duplicate dates & already-published videos (`409 ALREADY_PUBLISHED`), forces `privacyStatus = 'private'` + `publishAt` UTC ISO-8601, and invalidates any prior pre-upload approval.
- `POST /api/v1/publishing/jobs/:jobId/approve` — Requires `{ confirmedSummary: true }` (plus optional `expectedMetadataRevision`) and active saved owner consent (`CONSENT_REQUIRED`); binds `approvalSnapshotHash` & returns single-use `approvalToken`.
- `POST /api/v1/publishing/jobs/:jobId/upload-now` / `pause` / `cancel` / `retry` / `verify` — Enforces approval snapshot + single-use `approvalToken` non-replay (`403 APPROVAL_TOKEN_REPLAYED`), executes resumable upload, pauses/cancels/retries, or runs separate `videos.list` verification.

## Video Studio & Render Queue (`/api/v1/renders`) *(Owner Auth — Phase 6)*
- `GET /api/v1/renders/profiles` — Lists `ECO` and `STANDARD` profiles, supported formats/transitions/motions/subtitle styles, storage summary, and policy flags (`localProductionRenderingAllowed: false`, `remoteCloudWorkerVerified: false`).
- `GET /api/v1/renders/jobs?projectId=&state=` — Lists owner's `video_render_jobs` with manifests, stage labels, origins, `ffprobeReport`, and `stateHistory`.
- `GET /api/v1/renders/jobs/:jobId` — Single render job detail plus linked `outputAsset`, `thumbnailAsset`, and `subtitleSidecarAsset`.
- `POST /api/v1/renders/jobs` — Validates `CreateRenderJobSchema`, resolves assets owned by caller, checks `validation_status === 'valid'`, narration requirement (`400 MISSING_NARRATION` unless `allowSilentPreview`), aspect/resolution/profile caps, storage quota (`429 STORAGE_QUOTA_EXCEEDED`), concurrency cap (`429 CONCURRENCY_LIMIT_REACHED`), idempotency key deduplication, creates `video_render_jobs` (`QUEUED`) + paired cloud `task` (`video_render_job`).
- `POST /api/v1/renders/jobs/:jobId/cancel` — Cancels non-terminal render job + linked task.
- `POST /api/v1/renders/jobs/:jobId/retry` — Requeues `FAILED`/`BLOCKED` render job within `maxRetries`.

## Worker Render & Upload Endpoints (`/api/v1/workers/*`) *(Worker Token)*
- `POST /api/v1/workers/upload-jobs/lease` — Reclaims expired upload leases and leases the next `QUEUED`/`UPLOAD_RESUMING` upload job to the worker.
- `POST /api/v1/workers/upload-jobs/:id/process` — Executes resumable `videos.insert`, optional `thumbnails.set`, and `videos.list` verification under the active worker lease (`YouTubeUploadProvider`).
- `POST /api/v1/workers/render-jobs/lease` — Reclaims expired render leases and claims next `QUEUED` job (`PROCESSING`).
- `POST /api/v1/workers/render-jobs/:id/heartbeat` — Renews lease & records truthful `stageLabel` (`403` on lease mismatch).
- `GET /api/v1/workers/render-jobs/:id/assets/:assetId` — Streams strictly manifest-declared input assets to the active lease owner (`403 ASSET_NOT_IN_MANIFEST` otherwise) with `X-AutoTube-Asset-Sha256` & `X-AutoTube-Asset-Ext`.
- `POST /api/v1/workers/render-jobs/:id/upload-output` — Accepts `rendered_video`, `video_preview`, `thumbnail`, or `subtitle_sidecar` (`<= maxOutputBytes`), verifies SHA-256 + MP4 `ftyp` / PNG magic bytes, stores via `ArtifactStorageAdapter`, registers `media_assets` row.
- `POST /api/v1/workers/render-jobs/:id/complete` — Refuses `READY` unless `outputAssetId` exists, `ffprobeReport.passed === true`, and `outputChecksumSha256` matches DB record (`400 QA_VALIDATION_REQUIRED`). Retryable `FAILED` auto-requeues until `maxRetries`.

## Existing Endpoints (Phases 1–5A)
- `/api/health`, `/api/v1/auth/*`, `/api/v1/channels/*`, `/api/v1/brain/*`, `/api/v1/ai/*`, `/api/v1/content/*`, `/api/v1/media/*`, `/api/v1/skills/*`, `/api/v1/youtube/*`, `/api/v1/tasks/*`, `/api/v1/workers/media-jobs/*`, `/api/v1/scheduler/*`, `/api/v1/shield/*`.
