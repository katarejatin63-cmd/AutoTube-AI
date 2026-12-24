# ARCHITECTURE.md — AutoTube AI System Architecture

## 1. High-Level Boundaries

AutoTube AI enforces strict separation between the local desktop control centre, the cloud control API, the persistent PostgreSQL state store, and the isolated cloud rendering/AI worker.

```
[Desktop UI: Electron + React + Vite (Windows)]
          |  HTTPS + Owner Session Auth + CSRF/Origin Checks
          v
[Cloud API + AutoTube Shield: Node.js + Express (Render Native)]
          |---> [PostgreSQL: Supabase / Neon (Migrations + State)]
          |---> [GitHub API: workflow_dispatch]
          |
[Cloud Scheduler: Cloudflare Worker Cron] ---> [Cloud API /scheduler/tick]
          |
          v
[Cloud Worker + FFmpeg: GitHub Actions ubuntu-latest (packages/worker)]
   - Cortex Orchestrator (Fast deterministic path / Deep AI path)
   - Declarative GitHub Skill Loader (untrusted input isolation)
   - Research / Script / TTS / Visuals / FFmpeg Render / QA
   - YouTube Data API v3 Resumable Upload & Analytics Sync
```

## 2. Monorepo Module Structure

| Package / App | Responsibility | Key Dependencies |
|---|---|---|
| `packages/shared` | Canonical domain schemas, task state machine, AutoTube Shield redaction/sanitization rules, error codes | `zod` |
| `packages/api` | Express REST API, AutoTube Shield security middleware, owner authentication, DB adapter (`pg` + `node:sqlite` dev/test fallback), task orchestrator & scheduler dispatch | `express`, `helmet`, `cors`, `express-rate-limit`, `pg`, `dotenv` |
| `packages/worker` | Independent cloud background worker: heartbeats, job lease claims, FFmpeg capability probe, and Phase 3–8 production pipeline execution | `@autotube/shared`, native `ffmpeg`/`ffprobe` |
| `apps/desktop` | Electron shell + React + Vite dark control centre; communicates solely with the Cloud API; zero local production rendering | `electron`, `react`, `react-dom`, `vite`, `lucide-react` |

## 3. Core Data & Security Invariants

1. **No Docker:** All services run natively via Node.js/TypeScript and OS-native FFmpeg binaries.
2. **No Desktop Cloud-Fallback:** The Electron app is strictly a control plane. Offline/background video tasks run only on cloud workers.
3. **Secrets Isolation:** OAuth refresh tokens, API secrets, and DB credentials reside strictly in server/cloud environment variables and encrypted DB columns (AES-256-GCM). Never exposed to React renderer logs, IPC returns, or AI skills.
4. **Database Adapter Honesty:** Production requires PostgreSQL (`DATABASE_URL`). Automated tests and offline local bootstrap may use built-in `node:sqlite` (`STORAGE_DRIVER=sqlite`), which `GET /api/health` explicitly reports rather than masquerading as a connected cloud database.
