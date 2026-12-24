# ARCHITECTURE.md — AutoTube AI System Architecture

## 1. High-Level Boundaries

AutoTube AI cleanly separates the local desktop control centre, the cloud control API, PostgreSQL state persistence, Google OAuth 2.0 server-side vaulting, lightweight edge scheduling, and bounded ephemeral batch rendering workers.

```
[Desktop UI: Electron + React + Vite (Windows)]
          |  HTTPS + Owner Bearer Auth
          |  (Opens system browser only to https://accounts.google.com for OAuth consent)
          v
[Cloud API + AutoTube Shield: Node.js + Express (Render Native, 0.0.0.0:$PORT)]
          |---> [Google OAuth 2.0 & YouTube Data API v3 (Server-Side Only)]
          |       - Single-use SHA-256 oauth_states
          |       - AES-256-GCM encrypted refresh token vault
          |       - channels.list?part=snippet,statistics,status&mine=true (1 unit)
          |       - api_quota_usage tracking
          |
          |---> [PostgreSQL: Supabase / Neon (Migrations 001, 002, 003)]
          |---> [Artifact Storage Adapter: Backblaze B2 Private / Supabase <=50MB / Ephemeral Temp]
          |
[Cloud Scheduler: Cloudflare Worker Cron (*/15m UTC, <=10ms CPU)]
          |  POST /api/v1/scheduler/tick (X-Scheduler-Token)
          v
[Ephemeral Batch Worker: GitHub Actions ubuntu-latest (packages/worker --once)]
```

## 2. Monorepo Module Structure

| Module | Responsibility |
|---|---|
| `packages/shared` | Canonical Zod schemas, connection & task state enums, 17-state task state machine, recursive credential redactor |
| `packages/api` | Express API, AutoTube Shield middleware, provisioning-protected atomic owner bootstrap, Google OAuth 2.0 & YouTube identity service, PostgreSQL (`pg`) & dev/test `node:sqlite` adapters, worker lease/retry/scheduler engine, artifact storage adapters |
| `packages/worker` | Ephemeral cloud worker (`--once` / `--poll`), FFmpeg/FFprobe probe, real multi-scene subtitled MP4 synthetic renderer & FFprobe validator |
| `workers/scheduler-cron` | Lightweight Cloudflare Worker Cron trigger blueprint (`<= 10 ms` CPU, zero media work) |
| `apps/desktop` | Hardened Electron `36.9.5` + React + Vite dark control centre; opens system browser for Google OAuth; zero server/OAuth secrets in renderer |
