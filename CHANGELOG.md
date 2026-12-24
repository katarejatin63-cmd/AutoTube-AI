# CHANGELOG.md

## [0.1.0] — Phase 0 Audit & Phase 1 Application Foundation (2026-12-24)
- Completed Phase 0 audit of greenfield workspace (`c:\Users\PC\Desktop\ITACHI AUTOTUBE AI`), local Windows 10 toolchain (`Node v24.21.0`, `pnpm 12.14.0`, `ffmpeg 9.1`, `Python 3.13.15`), and zero-cost cloud hosting feasibility (`INFRASTRUCTURE.md`).
- Initialized Git repository on `main` and established all living specification, architecture, security, schema, deployment, and test docs.
- Implemented `@autotube/shared` (Zod schemas, 17-state task state machine, recursive credential redactor).
- Implemented `@autotube/api` (PostgreSQL `001_initial_schema.sql` + `PostgresRepository`, offline `SqliteDevRepository` fallback, `scrypt` owner bootstrap/login/session revocation, AES-256-GCM secret encryption utility, AutoTube Shield baseline middleware, Channel CRUD, Automation Pause/Resume, Task Queue & Worker Heartbeat/Lease endpoints).
- Implemented `@autotube/worker` (FFmpeg/FFprobe capability probe + `--once` cloud heartbeat/lease runner) and `.github/workflows/cloud-worker.yml`.
- Implemented `@autotube/desktop` (hardened Electron `36.9.5` shell with Windows DPAPI `safeStorage` token storage + React/Vite dark control centre covering all 12 navigation views).
- Verified `pnpm typecheck`, `pnpm build`, `pnpm test` (10/10 tests passing across `shared`, `api`, `worker`), and live Windows Electron + API + Worker E2E smoke test.
