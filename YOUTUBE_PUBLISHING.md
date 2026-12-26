# YOUTUBE_PUBLISHING.md — Phase 7 YouTube Upload, Scheduling & Automation Engine

**Status:** Implemented and mocked-Google-transport verified (`phase7YoutubePublishing.test.ts`). Live Google OAuth / YouTube uploading remains **`REQUIRES AUTHORIZATION`** and disabled (`YOUTUBE_LIVE_PUBLISHING_ENABLED=false` by default).

---

## 1. Incremental OAuth 2.0 Scope Model

- **Baseline (Phase 2):** `https://www.googleapis.com/auth/youtube.readonly` (`channels.list?mine=true` verification).
- **Phase 7 Upload Expansion:** `https://www.googleapis.com/auth/youtube.upload` requested incrementally via `POST /api/v1/youtube/oauth/start` (`includeUploadScope: true`).
- **Scope Guarantees:**
  - Read-only `youtube.readonly` access is preserved (`include_granted_scopes=true`).
  - Missing `youtube.upload` rejects uploads (`MISSING_UPLOAD_SCOPE`, `BLOCKED` / `PERMISSION_DENIED`) instead of silently requesting broader permissions (`youtube.force-ssl` is **not** requested).
  - Playlist membership changes (`playlistItems.insert`) require broader scopes not included in `youtube.upload`; AutoTube AI stores any target `playlistId` cleanly as `playlistDeferredNote` and logs the scope boundary rather than silently escalating scopes.
  - Refresh tokens and OAuth client secrets remain encrypted in PostgreSQL (`AES-256-GCM`) and are never sent to Electron or React.

---

## 2. Verified YouTube Data API v3 Quota & Limits

AutoTube AI enforces official YouTube Data API v3 quota rules resetting daily at **Midnight Pacific Time (`America/Los_Angeles`)**:

| Operation | Quota Pool & Cost | AutoTube Enforcement |
|---|---|---|
| `videos.insert` (Resumable) | **1 call** against isolated **100 calls/day upload bucket** (`videosInsertBucketCost`) | Guarded by `YOUTUBE_DAILY_UPLOAD_LIMIT` (default `10`, clamped `<= 100`) |
| `thumbnails.set` | **50 units** (general `10,000`/day pool) + **2 MB** image max | Enforces `YOUTUBE_THUMBNAIL_MAX_BYTES = 2 MiB`; verifies general pool headroom |
| `videos.list` | **1 unit** (general `10,000`/day pool) | Used to independently verify actual `processingStatus`, `privacyStatus`, and `publishAt` |
| `channels.list` | **1 unit** (general `10,000`/day pool) | Authoritative channel identity check (`mine=true`) |
| General Quota Safety Cap | `YOUTUBE_DAILY_QUOTA_LIMIT` (default `9000` `< 10,000`) | Blocks further requests immediately when exhausted; zero automatic quota/billing upgrades |

> Note: Google OAuth apps remaining in **Testing** consent mode expire refresh tokens after **7 days** (`invalid_grant` -> `REAUTHORIZATION_REQUIRED`). Never claim unattended multi-week publishing while in Testing mode.

---

## 3. Metadata Validation (`YoutubeMetadataSchema`)

- `title`: required, trimmed `1–100` chars, rejects `<` and `>`.
- `description`: `<= 5000` UTF-8 bytes (`TextEncoder`), rejects `<` and `>`.
- `tags`: per-tag validation + total combined length `<= 500` chars.
- `categoryId`, `defaultLanguage`, `defaultAudioLanguage`, `privacyStatus` (`private | unlisted | public`), optional `publishAt`, `madeForKids`, `selfDeclaredMadeForKids`, `containsSyntheticMedia`.
- **Scheduled Publication Rule:** Whenever `publishAt` is present, YouTube requires `privacyStatus === 'private'` (validated on schema & API routes).
- **Development Safety Guard:** Immediate `public` publishing is disabled when `NODE_ENV === 'development'`.

---

## 4. Ten Mandatory Upload Preconditions

Before initializing `videos.insert`, `YouTubeUploadProvider.checkPreconditions` verifies all 10 conditions:

1. Linked render job state is `READY` (not `FAILED`, `PROCESSING`, or `BLOCKED`).
2. Rendered MP4 asset record (`outputAssetId`) exists, belongs to the owner, and passes binary retrieval.
3. `FFprobeQaReport` exists with `passed === true`.
4. Retrieved MP4 SHA-256 checksum matches `renderJob.outputChecksumSha256` and `asset.checksumSha256`.
5. Owner matches `renderJob.userId`, `channel.userId`, and `uploadJob.userId`.
6. Metadata passes `YoutubeMetadataSchema` + development public-publish restriction.
7. Verified YouTube channel (`channel.connectionStatus === 'CONNECTED'` & non-empty `channelId`) matches `uploadJob.verifiedYoutubeChannelId` (or channel mismatch throws `CHANNEL_MISMATCH`).
8. Granted OAuth scopes include `https://www.googleapis.com/auth/youtube.upload` (`hasUploadScope`).
9. **Persistent Owner Consent (`OWNER_CONSENT_RECORDED`):** Active non-revoked consent record accepts YouTube Terms of Service (`https://www.youtube.com/t/terms`), Google Privacy Policy (`https://policies.google.com/privacy`), data scope disclosure, and personal single-owner V1 restrictions.
10. **Publishing Mode Authorization & Approval Integrity:**
    - Approval Mode requires explicit confirmation of exact summary (`confirmedSummary: true`), matching `approvalSnapshotHash` (any material metadata or schedule edit clears `approvedAt` and returns the job to `WAITING_FOR_APPROVAL`), and single-use `approvalToken` non-replay.
    - Autopilot Mode is disabled by default and verifies `evaluateAutopilotEligibility`.
    - Live gate requires `YOUTUBE_LIVE_PUBLISHING_ENABLED=true` and rejects immediate `public` publishing in `NODE_ENV=development`.
11. Daily general YouTube API quota, `youtube.upload` daily call bucket (`YOUTUBE_DAILY_UPLOAD_LIMIT`), and active channel `automationActive` pause flag pass without security blocks.

> **Visibility & Scheduled Publication Safeguards:** `YoutubeMetadataSchema.privacyStatus` is strictly required (never omitted on API wire payloads). Every scheduled `publishAt` requires `privacyStatus === 'private'`, a valid future UTC-converted timestamp, and a video not previously `PUBLISHED`. Post-upload `videos.list` verification confirms real state independently instead of equating HTTP 200 with publication.

> **V1 Single-Owner Upload Project Restriction:** AutoTube AI V1 authorizes only the single personal owner's own verified channel(s). Multi-user upload sharing on a single OAuth project is prohibited, and future SaaS editions cannot reuse V1's upload authorization model without separate Google OAuth App Verification and multi-tenant compliance architecture.

---

## 5. Resumable Upload & 15-State Lifecycle

States in `UPLOAD_JOB_STATES`:
`QUEUED` -> `VALIDATING` -> `WAITING_FOR_APPROVAL` (Approval default) -> `AUTHORIZING` -> `UPLOAD_INITIALIZING` -> `UPLOADING` <-> `UPLOAD_INTERRUPTED` -> `UPLOAD_RESUMING` -> `UPLOAD_VERIFICATION` -> (`UPLOADED_PRIVATE` | `SCHEDULED` | `PUBLISHED`) + `FAILED`, `BLOCKED`, `CANCELLED`.

- **Resumable Security:** Google's `Location` resumable session URI is encrypted immediately with `encryptSecret` (`AES-256-GCM`) in `youtube_upload_jobs.resumable_session_encrypted`, redacted from logs, and never returned in API responses or desktop views.
- **Chunked Recovery:** `YouTubeUploadProvider` uploads in `chunkSizeBytes` (`1 MiB` default, `<= 64 MiB`), handles HTTP `308 Resume Incomplete` (`Range: bytes=0-<last>`), detects interrupted HTTP `5xx`/network faults -> `UPLOAD_INTERRUPTED`, resumes from exact acknowledged byte offset, persists `youtubeVideoId` immediately upon creation, and verifies final privacy/schedule state separately via `videos.list`.

---

## 6. Approval Mode vs. Bounded Autopilot Mode

- **Approval Mode (Default):** Every job enters `WAITING_FOR_APPROVAL`. No upload occurs until the owner reviews preview/metadata and explicitly invokes `POST /api/v1/publishing/jobs/:jobId/approve` (`Upload Now` or `Schedule Publication`).
- **Autopilot Mode:** Disabled by default (`AutopilotPolicySchema.enabled = false`). Requires `channel.publishingMode === 'autopilot'`, `CONNECTED` channel with `youtube.upload`, explicit `maxVideosPerDay` (`1..5`), `maxVideosPerWeek` (`1..14`), permitted local publishing windows, `allowedTopics`, `defaultPrivacyStatus` (`private` or `unlisted` default), `approvalExceptions` (`requireManualForPublic`, `requireManualForNewTopics`, `maxAutoPublishDurationSec`), and `failureBehavior.pauseAutopilotOnFailures` (auto-pauses automation after consecutive failures). Instant emergency `Pause Autopilot` is available via `POST /api/v1/publishing/autopilot/:channelId/pause`.
