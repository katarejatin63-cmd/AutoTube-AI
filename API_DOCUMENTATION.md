# API_DOCUMENTATION.md — Cloud API Contracts (Phase 6)

Base path: `/api/v1` (plus `/api/health`).
- Owner routes: `Authorization: Bearer <sessionToken>`.
- Bootstrap: `X-Bootstrap-Token` | Worker: `X-Worker-Token` | Scheduler: `X-Scheduler-Token`.
- Global JSON body limit: `100 KB`. Route-scoped caps apply **strictly** to `POST /api/v1/media/assets/upload` (`7 MB`) and `POST /api/v1/workers/render-jobs/:id/upload-output` (`65 MB`).

## Video Studio & Render Queue (`/api/v1/renders`) *(Owner Auth)*
- `GET /api/v1/renders/profiles` — Lists `ECO` and `STANDARD` profiles, supported formats/transitions/motions/subtitle styles, storage summary, and policy flags (`localProductionRenderingAllowed: false`, `remoteCloudWorkerVerified: false`).
- `GET /api/v1/renders/jobs?projectId=&state=` — Lists owner's `video_render_jobs` with manifests, stage labels, origins, `ffprobeReport`, and `stateHistory`.
- `GET /api/v1/renders/jobs/:jobId` — Single render job detail plus linked `outputAsset`, `thumbnailAsset`, and `subtitleSidecarAsset`.
- `POST /api/v1/renders/jobs` — Validates `CreateRenderJobSchema`, resolves assets owned by caller, checks `validation_status === 'valid'`, narration requirement (`400 MISSING_NARRATION` unless `allowSilentPreview`), aspect/resolution/profile caps, storage quota (`429 STORAGE_QUOTA_EXCEEDED`), concurrency cap (`429 CONCURRENCY_LIMIT_REACHED`), idempotency key deduplication, creates `video_render_jobs` (`QUEUED`) + paired cloud `task` (`video_render_job`).
- `POST /api/v1/renders/jobs/:jobId/cancel` — Cancels non-terminal render job + linked task.
- `POST /api/v1/renders/jobs/:jobId/retry` — Requeues `FAILED`/`BLOCKED` render job within `maxRetries`.

## Worker Render Endpoints (`/api/v1/workers/render-jobs/*`) *(Worker Token)*
- `POST /api/v1/workers/render-jobs/lease` — Reclaims expired render leases and claims next `QUEUED` job (`PROCESSING`).
- `POST /api/v1/workers/render-jobs/:id/heartbeat` — Renews lease & records truthful `stageLabel` (`403` on lease mismatch).
- `GET /api/v1/workers/render-jobs/:id/assets/:assetId` — Streams strictly manifest-declared input assets to the active lease owner (`403 ASSET_NOT_IN_MANIFEST` otherwise) with `X-AutoTube-Asset-Sha256` & `X-AutoTube-Asset-Ext`.
- `POST /api/v1/workers/render-jobs/:id/upload-output` — Accepts `rendered_video`, `video_preview`, `thumbnail`, or `subtitle_sidecar` (`<= maxOutputBytes`), verifies SHA-256 + MP4 `ftyp` / PNG magic bytes, stores via `ArtifactStorageAdapter`, registers `media_assets` row.
- `POST /api/v1/workers/render-jobs/:id/complete` — Refuses `READY` unless `outputAssetId` exists, `ffprobeReport.passed === true`, and `outputChecksumSha256` matches DB record (`400 QA_VALIDATION_REQUIRED`). Retryable `FAILED` auto-requeues until `maxRetries`.

## Existing Endpoints (Phases 1–5A)
- `/api/health`, `/api/v1/auth/*`, `/api/v1/channels/*`, `/api/v1/brain/*`, `/api/v1/ai/*`, `/api/v1/content/*`, `/api/v1/media/*`, `/api/v1/skills/*`, `/api/v1/youtube/*`, `/api/v1/tasks/*`, `/api/v1/workers/media-jobs/*`, `/api/v1/scheduler/*`, `/api/v1/shield/*`.
