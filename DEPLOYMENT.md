# DEPLOYMENT.md — Zero-Cost Cloud Deployment Guide

*Note: Live cloud deployment requires owner-provisioned free accounts (Supabase or Neon, Render, GitHub, Cloudflare, and optionally Backblaze B2 private bucket). No credit card is required for any selected service.*

## 1. PostgreSQL Setup (Supabase Free or Neon Free)
1. Create a free PostgreSQL project (do not use Render's 30-day expiring free Postgres).
2. Set `STORAGE_DRIVER=postgres` and `DATABASE_URL=<postgres-connection-url>` (SQLite is strictly blocked outside explicit `NODE_ENV=development|test`).
3. Apply migrations `001` through `007`:
   `pnpm --filter @autotube/shared build && pnpm --filter @autotube/api build && pnpm --filter @autotube/api migrate`

## 2. Cloud API Setup (Primary: Cloudflare Workers + Hyperdrive — See [CLOUDFLARE_DEPLOYMENT.md](CLOUDFLARE_DEPLOYMENT.md))
- Primary deployment target is `workers/cloudflare-api` (`autotube-cloud-api`, `nodejs_compat`, `cloudflare:node` `httpServerHandler`, zero `node:sqlite`, zero FFmpeg).
- Requires an owner-provisioned Hyperdrive config (`--caching-disabled`) pointing at external PostgreSQL (`001`–`011`) and `wrangler secret put` for secrets (`TOKEN_ENCRYPTION_KEY`, `OWNER_BOOTSTRAP_SECRET`, `WORKER_SHARED_SECRET`, `SCHEDULER_SHARED_SECRET`).
- **Do NOT enable Cloudflare R2 checkout** (requires credit card / usage-based billing under INR 0 policy).

### Legacy Alternative: Render Free Web Service (Native Node, No Docker)
1. Push repository to a private GitHub repository and connect to Render Free Web Service.
2. Build Command: `pnpm install --frozen-lockfile && pnpm --filter @autotube/shared build && pnpm --filter @autotube/api build`
3. Start Command: `node packages/api/dist/server.js`
4. Required Production Environment Variables:
   - `NODE_ENV=production`
   - `STORAGE_DRIVER=postgres`
   - `DATABASE_URL=<supabase-or-neon-postgres-url>`
   - `TOKEN_ENCRYPTION_KEY=<64-hex-random>`
   - `OWNER_BOOTSTRAP_SECRET=<32+-char-random>`
   - `WORKER_SHARED_SECRET=<32+-char-random>`
   - `SCHEDULER_SHARED_SECRET=<32+-char-random>`
   - `ALLOWED_ORIGINS=<explicit-allowed-origin-or-empty-for-electron-ipc>` *(never `*`)*
   - `MAX_DAILY_WORKER_RUNS=12`, `MAX_MONTHLY_WORKER_RUNS=100`, `MAX_MONTHLY_WORKER_MINUTES=1500`
   - `SCHEDULER_DISPATCH_COOLDOWN_SEC=600`

## 3. Ephemeral Cloud FFmpeg Worker Setup (GitHub Actions `ubuntu-latest`)
1. Push repository to a private GitHub repository (`git remote add origin <repo-url>`).
2. Add GitHub Actions Repository Secrets: `AUTOTUBE_API_URL`, `WORKER_SHARED_SECRET`.
3. Set `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_WORKFLOW_ID=cloud-worker.yml`, and a fine-grained PAT (`actions:write` only) as `GITHUB_DISPATCH_TOKEN` on Render API so `/api/v1/scheduler/tick` can dispatch `workflow_dispatch` runs.

## 4. Cloudflare Workers Free Cron Scheduler (`workers/scheduler-cron`)
1. Configure Wrangler secrets: `AUTOTUBE_API_URL`, `SCHEDULER_SHARED_SECRET`.
2. Deploy `workers/scheduler-cron` (`wrangler deploy`). Do **not** enable R2 or paid Workers plans (card required).

## 5. Artifact Storage Configuration
- For thumbnails and `ECO` previews `<= 45 MB`, set `ARTIFACT_STORAGE_PROVIDER=supabase` with `SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY` (private bucket).
- For finished MP4 videos `> 50 MB` (`STANDARD` profile up to `500 MB`) prior to Phase 7 YouTube upload, configure a **private** Backblaze B2 bucket (`ARTIFACT_STORAGE_PROVIDER=backblaze_b2`) keeping usage under 9 GB (never enable public buckets on B2).
