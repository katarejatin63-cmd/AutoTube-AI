# CLOUDFLARE_API.md — Cloud API Routes & Worker Entry Point

- **Entry Point:** `workers/cloudflare-api/src/index.ts` (delegating to `packages/api/src/cloudflareAdapter.ts`)
- **Config:** `workers/cloudflare-api/wrangler.jsonc` (`name: "autotube-cloud-api"`, `compatibility_date: "2026-12-23"`, `compatibility_flags: ["nodejs_compat"]`)
- **Typed Env:** `workers/cloudflare-api/worker-configuration.d.ts`
- **Verified Dry-Run Bundle (`wrangler@4.177.0 --dry-run --env=""`):** `2464.34 KiB` uncompressed / `559.16 KiB` gzipped (`node:sqlite`: 0, `dotenv`: 0, `node:child_process`: 0)

## Route Parity (Reuses Existing `packages/api/src/app.ts`)
- `GET /api/health` *(public, non-sensitive: `status`, `service`, `version`, `database`, `worker`, `scheduler`)*
- `/api/v1/auth/*` *(bootstrap, login, logout, me, status)*
- `/api/v1/channels/*`
- `/api/v1/brain/*`
- `/api/v1/skills/*`
- `/api/v1/ai/*`
- `/api/v1/content/*` *(research, candidates, projects, scripts, storyboards, claims)*
- `/api/v1/media/*`
- `/api/v1/renders/*`
- `/api/v1/publishing/*`
- `/api/v1/analytics/*`
- `/api/v1/integrations/*` *(Credential Center, Vault, Failover)*
- `/api/v1/privacy/*` *(Terms/Privacy disclosures, consent, inventory, selective delete)*
- `/api/v1/shield/*` *(Network policy, RBAC, vault access audit, threat alerts, sessions, Emergency Mode)*
- `/api/v1/tasks/*`, `/api/v1/workers/*`, `/api/v1/scheduler/*`

## Fail-Closed Startup Behavior
If `env.HYPERDRIVE?.connectionString` or required production secrets (`TOKEN_ENCRYPTION_KEY`, `OWNER_BOOTSTRAP_SECRET`, `WORKER_SHARED_SECRET`, `SCHEDULER_SHARED_SECRET`) are missing, the Worker returns HTTP `503` JSON `{ error: "WORKER_CONFIGURATION_ERROR", message: "<redacted>" }` and **never** falls back to SQLite.

## Large Media Guidance
Do **not** route large base64 video payloads through the Worker API (`128 MB` isolate RAM limit). GitHub Actions workers transfer rendered MP4s directly to approved private artifact storage (`supabase` `<= 50 MB` or `backblaze_b2`).
