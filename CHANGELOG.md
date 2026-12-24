# CHANGELOG.md

## [0.1.1] — Phase 1.1 Cloud Readiness, Worker Validation & Security Hardening (2026-12-24)
- **Production DB Safety:** Prohibited SQLite outside explicit `NODE_ENV=development` or `NODE_ENV=test` across `config.ts` and `db/factory.ts`; added strict `postgres://` URL validation, production secret validation (`SCHEDULER_SHARED_SECRET`, `WORKER_SHARED_SECRET`, `TOKEN_ENCRYPTION_KEY`), `0.0.0.0` production binding, and `trust proxy` configuration.
- **Database Migration 002:** Added `002_worker_leases_and_storage.sql` introducing task lease ownership/timeout columns (`leased_by_worker_id`, `lease_expires_at`, `heartbeat_at`, `timeout_sec`), `storage_objects`, and `worker_dispatch_runs`.
- **Security Hardening:** Implemented atomic transactional `bootstrapOwnerIfEmpty` (PostgreSQL `pg_advisory_xact_lock` / SQLite `BEGIN IMMEDIATE`) eliminating bootstrap race conditions; rejected wildcard `*` in `ALLOWED_ORIGINS`; isolated scheduler auth (`X-Scheduler-Token`); enforced worker lease ownership (`403 LEASE_OWNERSHIP_MISMATCH`).
- **Cloud Worker & Scheduler Readiness:** Added lease heartbeat renewal (`/api/v1/workers/tasks/:id/heartbeat`), expired-lease recovery (`reclaimExpiredLeases`), retry bounds (`max_retries`), scheduler dispatch endpoint (`POST /api/v1/scheduler/tick`) with daily/monthly zero-cost quota guardrails, and lightweight Cloudflare Cron blueprint (`workers/scheduler-cron`).
- **Storage Architecture:** Added `ArtifactStorageAdapter` (`LocalTempArtifactStorage`, `SupabaseArtifactStorage` enforcing 50 MB single-file cap, `BackblazeB2ArtifactStorage` private-bucket adapter) with path-traversal protection and TTL cleanup.
- **Real FFmpeg Video Validation:** Added `syntheticRender.ts` generating 2 original 1280x720 BMP scenes, 4s two-tone WAV audio, and SRT subtitles, rendering a multi-scene subtitled `output.mp4` (`h264` + `aac`) verified via `ffprobe`, explicitly separating binary probe, command execution, actual render, and remote cloud execution levels.
- **Infrastructure Audit Corrections:** Rechecked official docs (`docs.github.com`, `render.com`, `developers.cloudflare.com`, `supabase.com`, `backblaze.com`) and corrected `INFRASTRUCTURE.md` (notably private-repo `on: schedule` behavior and Render 30-day free DB expiry).

## [0.1.0] — Phase 0 Audit & Phase 1 Application Foundation (2026-12-24)
- Completed initial Phase 0 workspace audit, monorepo setup (`shared`, `api`, `worker`, `desktop`), core documentation, PostgreSQL schema `001`, Cloud API + AutoTube Shield baseline, and Electron control centre.
