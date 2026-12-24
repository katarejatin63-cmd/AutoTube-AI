# DEPLOYMENT.md — Zero-Cost Cloud Deployment Guide

*Note: Live cloud deployment requires owner-provisioned free accounts (Render, Supabase or Neon, GitHub, Cloudflare). No credit card is required for any selected service.*

## 1. Database Setup (Supabase Free or Neon Free)
1. Create a free PostgreSQL project (no card).
2. Copy the PostgreSQL `DATABASE_URL` connection string.
3. Run migrations from `packages/api/migrations/001_initial_schema.sql` using `pnpm --filter @autotube/api migrate`.

## 2. Cloud API Setup (Render Free Web Service — Native Node, No Docker)
1. Connect GitHub repository to Render Free Web Service.
2. Build Command: `pnpm install --frozen-lockfile && pnpm --filter @autotube/shared build && pnpm --filter @autotube/api build`
3. Start Command: `node packages/api/dist/server.js`
4. Required Environment Variables:
   - `NODE_ENV=production`
   - `STORAGE_DRIVER=postgres`
   - `DATABASE_URL=<supabase-or-neon-postgres-url>`
   - `SESSION_SECRET=<64-hex-random>`
   - `TOKEN_ENCRYPTION_KEY=<64-hex-random>`
   - `WORKER_SHARED_SECRET=<64-hex-random>`
   - `ALLOWED_ORIGINS=http://localhost:5173,app://autotube`

## 3. Cloud FFmpeg Worker Setup (GitHub Actions `ubuntu-latest`)
- Workflow template in `.github/workflows/cloud-worker.yml` (activated once repo is pushed and secrets `AUTOTUBE_API_URL` + `WORKER_SHARED_SECRET` are set in GitHub Actions Secrets).
