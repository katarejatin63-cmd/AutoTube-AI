# KNOWN_ISSUES.md — Reproducible Blockers & Limitations

1. **Live Google OAuth 2.0 Connection (`REQUIRES AUTHORIZATION`):**
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` are not provisioned in the workspace environment. Mocked Google OAuth and YouTube Data API tests pass (`5/5`), while live YouTube channel verification remains `REQUIRES AUTHORIZATION` until the owner provides OAuth credentials on the server.
2. **Google OAuth Testing Mode 7-Day Expiration:**
   - External Google Cloud apps in Testing mode restrict authorization to listed test users and expire issued refresh tokens every 7 days (`invalid_grant`). Unattended long-term operation requires moving the Google Cloud Consent Screen out of Testing mode (and completing applicable Google verification when publishing scopes are added in Phase 7).
3. **Unprovisioned Cloud Infrastructure Accounts:**
   - Live PostgreSQL (`DATABASE_URL` on Supabase Free / Neon Free), Render Free Web Service, GitHub remote secrets for `cloud-worker.yml`, Cloudflare Cron Worker deployment, and Backblaze B2 private bucket keys remain unprovisioned in this workspace.
4. **Verified Free-Tier Platform Constraints:**
   - Render Free Web Service (512 MB RAM, 0.1 CPU, 15-min sleep, 30-day free Postgres expiry — use Supabase/Neon instead).
   - Supabase Free (50 MB max single file upload, 7-day inactivity pause).
   - Backblaze B2 Free (10 GB private storage card-free; public buckets require a credit card).
   - GitHub Actions Free (ephemeral batch runner only; 2,000 Linux mins/mo private, 500 MB artifacts, 360 min max job).
