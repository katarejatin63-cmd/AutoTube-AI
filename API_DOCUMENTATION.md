# API_DOCUMENTATION.md — Cloud API Contracts (Phase 7)

Base path: `/api/v1` (plus `/api/health`).
- Owner routes: `Authorization: Bearer <sessionToken>`.
- Bootstrap: `X-Bootstrap-Token` | Worker: `X-Worker-Token` | Scheduler: `X-Scheduler-Token`.
- Global JSON body limit: `100 KB`. Route-scoped caps apply **strictly** to `POST /api/v1/media/assets/upload` (`7 MB`) and `POST /api/v1/workers/render-jobs/:id/upload-output` (`65 MB`).

## YouTube Publishing & Scheduling (`/api/v1/publishing`) *(Owner Auth — Phase 7)*
- `GET /api/v1/publishing/quota` — Returns Midnight-PT quota summary (`usedUnitsToday`, `dailyLimit`, `remainingUnits`, `uploadCallsToday`, `uploadDailyBucketLimit`, `uploadBucketRemaining`, `quotaWindowResetAt`) and OAuth config status.
- `GET /api/v1/publishing/autopilot/:channelId` — Returns channel profile, bound `AutopilotPolicy`, and current 24h / 7d upload counts.
- `PUT /api/v1/publishing/autopilot/:channelId` — Updates bounded `AutopilotPolicy`; rejects `enabled: true` unless `channel.publishingMode === 'autopilot'` and verified `CONNECTED` channel (`youtube.upload`).
- `POST /api/v1/publishing/autopilot/:channelId/pause` — Emergency pause (`automationActive = false`, `autopilot.enabled = false`).
- `GET /api/v1/publishing/jobs` & `GET /api/v1/publishing/jobs/:jobId` — Lists or inspects upload jobs, metadata revisions, `bytesUploaded`/`totalBytes`, schedule record, attempts, event log, and fresh 10-point `preconditions` (never exposes `resumableSessionEncrypted` or tokens).
- `POST /api/v1/publishing/jobs` — Creates an idempotent upload job from a `READY` render (`WAITING_FOR_APPROVAL` in Approval Mode; or `QUEUED` under verified Autopilot).
- `PATCH /api/v1/publishing/jobs/:jobId/metadata` — Saves validated metadata revision (`YoutubeMetadataSchema`).
- `POST /api/v1/publishing/jobs/:jobId/schedule` — Sets IANA timezone schedule (`scheduledDate`, `scheduledTime`, `timezone`), rejects invalid/past dates, forces `privacyStatus = 'private'` + `publishAt` UTC ISO-8601.
- `POST /api/v1/publishing/jobs/:jobId/approve` — Explicit owner approval; queues job (`QUEUED`) and optionally executes/dispatches upload.
- `POST /api/v1/publishing/jobs/:jobId/upload-now` / `pause` / `cancel` / `retry` / `verify` — Triggers immediate execution, pauses active upload, cancels job/schedule, retries `FAILED`/`BLOCKED`/`UPLOAD_INTERRUPTED`, or runs separate `videos.list` verification.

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
