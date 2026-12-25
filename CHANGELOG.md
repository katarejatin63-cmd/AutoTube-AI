# CHANGELOG.md

## [0.7.0] — Phase 7 YouTube Video Upload, Publication Scheduling & Automation Engine (2026-12-25)
- **Shared Publishing Contracts (`packages/shared/src/publishing.ts`):** Added `YOUTUBE_UPLOAD_SCOPE`, `YOUTUBE_QUOTA_COSTS` (`100`/day isolated `videos.insert` upload bucket + `10,000`/day general pool), 15 `UPLOAD_JOB_STATES` with strict transition checks, `YoutubeMetadataSchema` (UTF-8 byte & char limits + `publishAt` requires `privacyStatus='private'`), and `AutopilotPolicySchema` (disabled by default).
- **Incremental OAuth 2.0 & Midnight-PT Quota Engine (`googleYouTubeService.ts`, `routes/youtube.ts`, `config.ts`):** Added incremental `includeUploadScope` flow (`include_granted_scopes=true`), `getAuthorizedAccessToken()`, `YOUTUBE_LIVE_PUBLISHING_ENABLED=false` kill switch, `YOUTUBE_DAILY_UPLOAD_LIMIT` (default `10`, clamped `<= 100`), `America/Los_Angeles` DST-safe quota window bounds, and separate upload bucket accounting.
- **Resumable Upload, 10-Point Preconditions & Scheduler (`youtubeUploadProvider.ts`, `routes/publishing.ts`, `routes/workers.ts`, `routes/scheduler.ts`, `packages/worker/src/index.ts`, migration `008`):** Created 4 PostgreSQL/SQLite tables (`youtube_upload_jobs`, `youtube_publication_schedules`, `youtube_upload_attempts`, `youtube_upload_events`) + `autopilot_policy_json`; implemented encrypted AES-256-GCM resumable `Location` URI storage, HTTP `308` chunk resumption, `thumbnails.set` (`<= 2 MB`), separate `videos.list` verification, IANA timezone UTC conversion (`convertScheduleToUtcIso`), bounded Autopilot policy & failure auto-pause, emergency `Pause Autopilot`, worker upload-lease priority loop, and scheduler upload-lease reclaim.
- **Desktop Publishing Calendar & Integration (`PublishingCalendarView.tsx`, `ChannelsView.tsx`, `VideoStudioView.tsx`, `electron/preload.ts`, `App.tsx`):** Added `Grant Upload Scope` in Channels, `Send to Publishing` from ready renders in Video Studio, and `PublishingCalendarView` (real byte transfer progress without fake percentages, 10-point preconditions, Approval controls, IANA schedule picker, Autopilot policy & Pause button, `PUT` Electron IPC support).
- **Tests & Verification:** Added `phase7YoutubePublishing.test.ts` (4 mocked Google API transport suites covering all 20 security/recovery/scheduling/quota cases) + worker upload-lease test in `worker.test.ts`. `pnpm typecheck`, `pnpm build`, `pnpm test` (**53/53 passed** across `12` files), `e2e-smoke.cjs` (`exit 0`), and desktop bundle secret scan all passed. Live YouTube uploading remains `REQUIRES AUTHORIZATION` / disabled.

## [0.6.1] — Phase 6.1 Cloud Rendering, Storage & Infrastructure Verification Audit (2026-12-25)
- **Audit & Stray File Investigation:** Verified all cloud configuration variables (`DATABASE_URL`, `AUTOTUBE_API_URL`, `SUPABASE_*`, `B2_*`, `GITHUB_*`), CLI availability (`gh`/`wrangler` absent, git remote unset), and investigated untracked 299-byte `package-lock.json` (empty `lockfileVersion: 3` stub created at `16:10:12`; left untouched & excluded from git commits in favor of `pnpm-lock.yaml`).
- **Paired Task <-> Render Job Lifecycle Sync (`postgresRepository.ts`, `sqliteRepository.ts`, `routes/workers.ts`, `routes/renders.ts`):** Fixed Phase 6 task-state desync where paired `tasks` rows (`triggerSource: 'video_render_job'`) stayed `QUEUED` after render claim/completion because `QUEUED -> ANALYZED` was invalid. `claimNextQueuedRenderJob` now moves paired tasks to `RUNNING`, lease reclaim resets both cleanly, manual `/retry` requeues both, and `/complete` transitions the paired task to `ANALYZED`/`BLOCKED`/`FAILED` via valid state transitions.
- **Scheduler Hardening (`routes/scheduler.ts`, `config.ts`, `app.ts`):** Reclaims expired task, media, and render leases on every tick; checks both `queuedTasks` and `queuedRenderJobs`; adds active-lease and cooldown (`SCHEDULER_DISPATCH_COOLDOWN_SEC=600`) duplicate-dispatch protection (`dispatch_already_in_flight`); adds monthly worker-minute governance (`MAX_MONTHLY_WORKER_MINUTES=1500` protecting GitHub Free's `2,000` linux mins/mo pool); adds `15s` `AbortSignal.timeout` on GitHub dispatch fetch.
- **Expired Lease Guard, Orphan Cleanup & Storage Hardening (`artifactStorage.ts`, `renderManifestService.ts`, `routes/{media,workers,renders}.ts`, `server.ts`, `migrate.ts`, `.github/workflows/cloud-worker.yml`):** Enforced `409 LEASE_EXPIRED` across render heartbeat/download/upload/complete; added automatic `cleanupOrphanedRenderOutputs` on terminal `FAILED`, `BLOCKED`, `CANCELLED`, and max-retry-exhausted lease reclaim; added SHA-256 read integrity check (`500 STORAGE_INTEGRITY_ERROR`); fixed Backblaze B2 per-segment object key encoding (`/file/...` & `X-Bz-File-Name` without turning `/` into `%2F`); added `30s–60s` timeouts on Supabase/B2 fetches; redacted startup/migration error logs; added fast pre-flight secret check and `timeout-minutes: 25` to `cloud-worker.yml`.
- **Tests & Verification:** Added `phase6_1CloudReadiness.test.ts` (4 suites) and worker checksum/upload-interruption recovery test in `phase6Rendering.test.ts`. `pnpm typecheck`, `pnpm build`, `pnpm test` (**48/48 passed** across `11` files), production config failure checks (`exit 1` with redacted PG errors), compiled API + compiled worker local HTTP Hindi ECO render E2E (`73,581` B, `1280×720`, `shaMatch: true`), and Electron `36.9.5` smoke (`exit 0`) all passed. Live remote cloud infrastructure remains `UNVERIFIED / BLOCKED` due to unprovisioned external accounts/secrets.

## [0.6.0] — Phase 6 Cloud FFmpeg Video Production Studio & QA Engine (2026-12-25)
- Added 10-module FFmpeg rendering engine, migration `007`, `/api/v1/renders/*`, worker render loop dispatch, `VideoStudioView`, and visually verified Hindi-subtitled Landscape & Vertical fixture MP4s (`42cb8a1`).

## [0.5.0-alpha] — Phase 5A Voice, Visual Asset & Media Production Infrastructure (2026-12-25)
- Added migration `006`, browser-safe media provider interfaces, honest `BLOCKED` null providers, magic-byte/SVG security validators, Hindi SRT/VTT prep & editor, storage quota enforcement, and `MediaStudioView` (`eda9741`).

## [0.4.1] — Phase 4.1 Inference Compliance, Research Security & Output Trust Hardening (2026-12-25)
- Hardened `NullFreeAiProvider` unconditional default, `outputOrigin`, claim statuses + anti-spoof guard, DNS-pinned SSRF defenses, and prompt secret redaction (`4c95dfa`).

## [0.4.0] — Phase 4 AI Inference Gateway, Research Engine & Scriptwriting System (2026-12-25)
- Added migration `005`, `AiProviderGateway`, `OpenRouterFreeAiProvider`, `GeminiFreeAiProvider`, research engine, content planner, immutable script versions, storyboards, deterministic claim verifier, and `ContentStudioView` (`548d02d`).

## [0.3.0] — Phase 3 Channel Brain & GitHub AI Skills Manager (2026-12-25)
- Added migration `004`, Channel Brain memory/corrections, Hindi-safe `\p{M}` topic deduplication, SSRF-safe GitHub `SKILL.md` inspector, declarative-only registry, `ChannelBrainView`, and `SkillsManagerView` (`9a18855`).

## [0.2.0] — Phase 2 YouTube OAuth 2.0 & Channel Integration (2026-12-24)
- Added provisioning-protected bootstrap, migration `003`, Google OAuth 2.0 web-server flow, AES-256-GCM vault, and `ChannelsView` OAuth controls (`d88c0aa`).

## [0.1.1] — Phase 1.1 Cloud Readiness & Security Hardening (2026-12-24)
- Production PostgreSQL enforcement, atomic bootstrap, worker leases/retries, storage adapters, and real FFmpeg/FFprobe synthetic MP4 validation (`1bbd636`).

## [0.1.0] — Phase 0 Audit & Phase 1 Application Foundation (2026-12-24)
- Initialized monorepo, schema `001`, Cloud API, AutoTube Shield baseline, worker probe, and Electron control centre (`37c63d2`).
