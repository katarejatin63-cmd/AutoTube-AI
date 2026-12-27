# CLOUDFLARE_DEPLOYMENT.md — Safe Deployment & Owner Provisioning Runbook

> **Current Status:** **`BLOCKED / REQUIRES AUTHORIZATION`** — No Cloudflare account credentials, `HYPERDRIVE` ID, or remote PostgreSQL `DATABASE_URL` exist in this workspace. **Zero resources have been deployed and no `workers.dev` URL has been fabricated.**

## 1. Pre-Deployment Verification Checklist
1. Eligible Cloudflare Free account (no credit card required for Workers Free; **do NOT activate R2 checkout** under the INR 0 budget).
2. Existing free-tier PostgreSQL project (Supabase Free or Neon Free) with migrations **`001`–`011`** already applied via CLI:
   ```powershell
   $env:DATABASE_URL="postgres://..."
   pnpm --filter @autotube/api migrate
   ```
3. Verify zero-cost backup snapshot / export before connecting production.
4. Authenticate Wrangler locally as the authorized account owner:
   ```powershell
   npx wrangler login
   ```

## 2. Create Hyperdrive Binding (Transactional Consistency)
See [HYPERDRIVE_SETUP.md](HYPERDRIVE_SETUP.md):
```powershell
npx wrangler hyperdrive create autotube-pg --connection-string="<POSTGRES_URL>" --caching-disabled
```
Replace `REPLACE_WITH_YOUR_HYPERDRIVE_CONFIG_ID` in `workers/cloudflare-api/wrangler.jsonc` with the returned UUID (do NOT commit real database URLs or secrets).

## 3. Provision Encrypted Worker Secrets
Run inside `workers/cloudflare-api/` (never paste secrets into chat or `wrangler.jsonc`):
- `TOKEN_ENCRYPTION_KEY` (64 hex chars / 32 bytes)
- `OWNER_BOOTSTRAP_SECRET` (`>= 32` chars)
- `WORKER_SHARED_SECRET` (`>= 32` chars)
- `SCHEDULER_SHARED_SECRET` (`>= 32` chars)
- Optional (only when authorized): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `GITHUB_DISPATCH_TOKEN`, `GITHUB_SKILLS_TOKEN`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` (or `B2_KEY_ID`, `B2_APP_KEY`, `B2_BUCKET_ID`, `B2_BUCKET_NAME`).

```powershell
npx wrangler secret put TOKEN_ENCRYPTION_KEY
npx wrangler secret put OWNER_BOOTSTRAP_SECRET
npx wrangler secret put WORKER_SHARED_SECRET
npx wrangler secret put SCHEDULER_SHARED_SECRET
```

## 4. Dry-Run & Deploy
```powershell
cd workers/cloudflare-api
pnpm dlx wrangler@4.177.0 deploy --dry-run --env=""
pnpm dlx wrangler@4.177.0 deploy --env=""
```
Record the actual returned `https://<name>.<subdomain>.workers.dev` URL, then configure `workers/scheduler-cron/` (`AUTOTUBE_API_URL`, `SCHEDULER_SHARED_SECRET`) and deploy `workers/scheduler-cron`.
*(Verified locally via `--dry-run` on 2026-12-27: `autotube-cloud-api` = `2464.34 KiB` / `559.16 KiB` gzipped; `autotube-scheduler-cron` = `1.61 KiB` / `0.75 KiB` gzipped.)*

## 5. Connect Installed Windows Electron App
Open **AutoTube AI**, paste the **actual** deployed HTTPS Worker URL into **First-Launch Cloud Setup**, click **Verify Connection** -> **Save Configuration**, and complete Owner Bootstrap / Sign In. No installer rebuild required.
