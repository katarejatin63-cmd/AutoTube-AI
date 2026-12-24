# ARCHITECTURE.md — AutoTube AI System Architecture

## 1. High-Level Boundaries & Ephemeral Batch Worker Flow

AutoTube AI cleanly separates the local desktop control centre, the cloud control API, PostgreSQL state persistence, lightweight edge scheduling, and bounded ephemeral batch rendering workers.

```
[Desktop UI: Electron + React + Vite (Windows)]
          |  HTTPS + Owner Bearer Auth
          v
[Cloud API + AutoTube Shield: Node.js + Express (Render Native, 0.0.0.0:$PORT)]
          |---> [PostgreSQL: Supabase / Neon (001 + 002 Migrations)]
          |---> [Artifact Storage Adapter: Backblaze B2 Private / Supabase <=50MB / Ephemeral Temp]
          |
[Cloud Scheduler: Cloudflare Worker Cron (*/15m UTC, <=10ms CPU)]
          |  POST /api/v1/scheduler/tick (X-Scheduler-Token)
          v
[Cloud API: Reclaim expired leases -> Cleanup TTL artifacts -> Check daily/monthly quotas]
          |  GitHub REST workflow_dispatch (only when queued tasks & quota allow)
          v
[Ephemeral Batch Worker: GitHub Actions ubuntu-latest (packages/worker --once)]
   1. Probe native FFmpeg / FFprobe binaries & register heartbeat
   2. Claim leased job (POST /api/v1/workers/lease, lease_expires_at)
   3. Retrieve inputs & render MP4 via native FFmpeg
   4. Validate MP4 via FFprobe (streams, codecs, duration, resolution)
   5. Renew lease heartbeat during long jobs
   6. Upload verified output via storage adapter (or YouTube in Phase 7)
   7. Report verified completion / retryable failure & terminate runner safely
```

## 2. Monorepo Module Structure

| Module | Responsibility |
|---|---|
| `packages/shared` | Canonical Zod schemas, 17-state task state machine, recursive credential redactor |
| `packages/api` | Express API, AutoTube Shield middleware, atomic owner bootstrap, PostgreSQL (`pg`) & dev/test `node:sqlite` adapters, worker lease/retry/scheduler engine, artifact storage adapters |
| `packages/worker` | Ephemeral cloud worker (`--once` / `--poll`), FFmpeg/FFprobe binary probe, real multi-scene subtitled MP4 synthetic renderer & FFprobe validator |
| `workers/scheduler-cron` | Lightweight Cloudflare Worker Cron trigger blueprint (`<= 10 ms` CPU, zero media work) |
| `apps/desktop` | Hardened Electron `36.9.5` + React + Vite dark control centre; never runs production rendering or scheduling |

## 3. Core Data & Environment Invariants

1. **Strict Production DB Enforcement:** SQLite (`node:sqlite`) is permitted ONLY when `NODE_ENV=development` or `NODE_ENV=test`. Unset `NODE_ENV` or `NODE_ENV=production` requires `STORAGE_DRIVER=postgres` and a valid `postgres://` / `postgresql://` `DATABASE_URL` or startup aborts.
2. **No Docker:** All components run natively via Node.js/TypeScript and OS-native FFmpeg binaries.
3. **Zero-Cost Guardrails:** Scheduler refuses worker dispatch once `MAX_DAILY_WORKER_RUNS` or `MAX_MONTHLY_WORKER_RUNS` is reached; storage adapters enforce single-file and total byte caps before upload.
