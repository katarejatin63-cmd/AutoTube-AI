# API_DOCUMENTATION.md — Cloud API Contracts (Phase 5A)

Base path: `/api/v1` (plus `/api/health`).
- Owner routes require `Authorization: Bearer <sessionToken>`.
- Bootstrap: `X-Bootstrap-Token` | Worker: `X-Worker-Token` | Scheduler: `X-Scheduler-Token`.
- Global JSON body cap is `100 KB`; **only** `POST /api/v1/media/assets/upload` accepts up to `7 MB` JSON (for `<= 4 MB` base64 media payloads).

## Media Studio (`/api/v1/media`) *(Owner Auth)*
- `GET /api/v1/media/providers` — Lists Voice, Visual, Subtitle (ASR & script-aligned), Audio Processing, and Validation provider descriptors, policy flags, and storage quota summary.
- `GET /api/v1/media/storage/summary` — Active bytes, `maxTotalBytes`, `maxSingleFileBytes`, `objectCount`, `utilizationPct`, `quotaExceeded`, `pausedReason`.
- `POST /api/v1/media/storage/cleanup` — Executes TTL cleanup of expired storage objects.
- `GET /api/v1/media/assets?projectId=&channelId=&mediaType=` — Lists owner-scoped media assets.
- `GET /api/v1/media/assets/:assetId` — Returns asset metadata (`404` if not owned by caller).
- `GET /api/v1/media/assets/:assetId/content` — Streams verified asset bytes with `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store` (forces `Content-Disposition: attachment` + sandbox CSP for SVGs).
- `POST /api/v1/media/assets/upload` — Validates magic bytes, extension, dimensions/audio/subtitles, strict SVG XSS scan, SSRF-safe `sourceUrl`, rejects `origin: 'AI_GENERATED'`, redacts secret metadata, enforces storage quota (`429 STORAGE_QUOTA_EXCEEDED`), stores via `ArtifactStorageAdapter`.
- `DELETE /api/v1/media/assets/:assetId` — Deletes storage object and soft-deletes DB record (owner-scoped).
- `POST /api/v1/media/voice/requests` — Idempotent narration request linked to script/storyboard/scene. Returns `503 VOICE_PROVIDER_NOT_CONFIGURED` (`BLOCKED` job) under `NullVoiceProvider`, `202` when `queueForWorker: true`, or `201` labeled `ORIGINAL_FIXTURE` sine-tone WAV when `fixtureMode: true`.
- `POST /api/v1/media/visual/requests` — Idempotent visual request. Returns `503 VISUAL_PROVIDER_NOT_CONFIGURED` (`BLOCKED` job) under `NullVisualProvider`, or `201` labeled `ORIGINAL_FIXTURE` PNG/SVG when `fixtureMode: true`.
- `POST /api/v1/media/subtitles/prepare` — Prepares & validates UTF-8 NFC SRT/VTT from manual input, cues, or storyboard/script scenes (`asrPerformed: false`).
- `PATCH /api/v1/media/subtitles/:assetId` — Saves edited SRT/VTT, re-validates timing/Hindi Unicode, recomputes SHA-256.
- `GET /api/v1/media/jobs?projectId=&state=` — Lists media jobs with `stateHistory`.
- `POST /api/v1/media/jobs/:jobId/cancel` — Cancels non-terminal media job + linked task.
- `POST /api/v1/media/jobs/:jobId/retry` — Requeues `FAILED`/`BLOCKED` job within `maxRetries` (checks storage quota first).
- `GET /api/v1/media/history?channelId=&projectId=&limit=` — Lists `media_generation_history`.

## Worker Media Job Endpoints (`/api/v1/workers/media-jobs/*`) *(Worker Token)*
- `POST /api/v1/workers/media-jobs/lease` — Reclaims expired leases and atomically claims next `QUEUED` media job (`PROCESSING`).
- `POST /api/v1/workers/media-jobs/:id/heartbeat` — Renews lease (verifies `workerId` ownership; `403` on mismatch).
- `POST /api/v1/workers/media-jobs/:id/complete` — Completes job (`READY` requires existing validated `outputAssetId`, else `400 MISSING_VALID_OUTPUT`; retryable `FAILED` auto-requeues until `maxRetries`; `BLOCKED` stops honestly).

## Existing Endpoints (Phases 1–4.1)
- `/api/health`, `/api/v1/auth/*`, `/api/v1/channels/*`, `/api/v1/brain/*`, `/api/v1/ai/*`, `/api/v1/content/*`, `/api/v1/skills/*`, `/api/v1/youtube/*`, `/api/v1/tasks/*`, `/api/v1/workers/*`, `/api/v1/scheduler/*`, `/api/v1/shield/*`.
