# TEST_REPORT.md — Executable Acceptance & Phase 1.1 Verification Log

Tests are recorded **only after execution** with exact environment, command, expected outcome, observed output, and limitations.

## Execution Environment (2026-12-24, Phase 1.1 Post-Edit)
- **Host OS:** Microsoft Windows 10 (`Win32NT 10.0.19045.0`, `x64`)
- **Toolchain:** Node.js `v24.21.0`, pnpm `12.14.0`, FFmpeg `9.1-essentials_build-www.gyan.dev` (`ffprobe` present), Electron `36.9.5`
- **Commands Executed After Final Code Edit:**
  - `pnpm typecheck` — passed (exit `0`) across `shared`, `api`, `worker`, `desktop` + `electron`.
  - `pnpm build` — passed (exit `0`) across all 4 packages.
  - `pnpm test` — passed (**13/13 tests**): `@autotube/shared` (3/3), `@autotube/api` (7/7), `@autotube/worker` (3/3).
  - Live E2E Smoke (`node ".../scratch/e2e-smoke.cjs"`): Cloud API (`127.0.0.1:4567`), `worker --once`, and Electron `36.9.5` (`--user-data-dir` isolated) all exited `0`.
  - Production SQLite Refusal Check (`node packages/api/dist/server.js` with `NODE_ENV=production`, `STORAGE_DRIVER=sqlite`): exited `1` with `Failed to start AutoTube Cloud API: SQLite is permitted only in explicit NODE_ENV=development or NODE_ENV=test`.
  - Frontend Bundle Secret Scan (`apps/desktop/dist`): `0` matches for server secret identifiers.

## Test Results Matrix

| Test / Requirement | Phase | Status | Observed Evidence & Explicit Limitations |
|---|---|---|---|
| Production DB Safety (`loadConfig`, `createStorageRepository`, `server.js`) | 1.1 | PASSED | Unit tests and live `node dist/server.js` launch both aborted when SQLite or missing/non-postgres `DATABASE_URL` was supplied outside explicit dev/test. *Limitation:* Live PostgreSQL (`Supabase`/`Neon`) connection not executed because `DATABASE_URL` is not provisioned. |
| Atomic One-Time Owner Bootstrap | 1.1 | PASSED | `api.test.ts` sent 5 simultaneous `POST /api/v1/auth/bootstrap` requests via `Promise.all`; strictly `1` returned `201`, `4` returned `409 OWNER_ALREADY_EXISTS`, and `users` row count remained `1`. |
| AT-01: Desktop UI Launch & API Communication | 1 / 1.1 | PASSED (Local API) | Electron `36.9.5` loaded built renderer, exposed `window.autotubeDesktop`, and received `HTTP 200` `{ status: "ok", database: { driver: "sqlite-dev", connected: true } }`. *Limitation:* Local API only, not Render remote URL. |
| AT-02 & AT-32: Health & DB Failure Honesty | 1 / 1.1 | PASSED (`sqlite-dev`) | Returned `200 ok` when open and `503 degraded` (`connected: false`) when DB closed. |
| AT-03 & AT-27: Owner Auth & Log Redaction | 1 / 1.1 | PASSED | Login/logout revocation (`401` after logout) verified; captured structured log output redacted passwords, bearer tokens, and `ya29.*` OAuth strings. |
| AT-05: Channel Config Persistence | 1 / 1.1 | PASSED | Channel saved, DB closed and reopened to simulate restart, channel configuration retrieved intact. |
| AT-26: AutoTube Shield Regressions | 1 / 1.1 | PASSED | Verified `401` unauth, `403 CORS_ORIGIN_BLOCKED`, `403` invalid worker token, `403` invalid scheduler token, `429` auth rate limit, and `SECURITY_EVENTS` persistence. |
| Worker Leases, Ownership, Timeout Recovery & Retries | 1.1 | PASSED | Worker B rejected with `403 LEASE_OWNERSHIP_MISMATCH`; expired leases reclaimed back to `QUEUED`; `retryCount` enforced up to `maxRetries=3` before terminal `FAILED`. |
| Zero-Cost Scheduler Quota Guard | 1.1 | PASSED | `POST /api/v1/scheduler/tick` blocked with `429 zero_cost_quota_exhausted` once `MAX_DAILY_WORKER_RUNS` reached; unconfigured GitHub dispatch returned `dispatched: false` honestly. |
| Artifact Storage Limits & TTL Cleanup | 1.1 | PASSED | `SupabaseArtifactStorage` rejected `50 MB + 1 byte` buffer pre-network; `LocalTempArtifactStorage` blocked `../escape.txt`, enforced total quota, and deleted expired files on `runCleanup`. |
| Real FFmpeg Synthetic Render & FFprobe Validation | 1.1 | PASSED (Local Windows FFmpeg 9.1) | Generated 2 BMP scenes + 4s WAV + SRT subtitles; FFmpeg rendered `output.mp4` (`h264` 1280x720, `aac`, 3.5–4.5s) verified via `ffprobe`. **Levels:** `ffmpegBinaryDetected: true`, `ffmpegCommandExecuted: true`, `actualVideoRendered: true`, **`cloudRenderingExecuted: false`** (Windows host, not remote GitHub Actions cloud). |
