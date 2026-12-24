# KNOWN_ISSUES.md — Reproducible Blockers & Limitations

1. **Unprovisioned External Cloud Accounts (Deployment Blockers):**
   - No live `DATABASE_URL` (Supabase/Neon), Render Free Web Service, GitHub remote repository secrets (`AUTOTUBE_API_URL`, `WORKER_SHARED_SECRET`, `GITHUB_DISPATCH_TOKEN`), Cloudflare Cron Worker deployment, or Backblaze B2 private bucket keys are provisioned in this workspace yet.
   - Consequently, PostgreSQL migrations (`001`, `002`) and GitHub Actions `ubuntu-latest` cloud FFmpeg rendering (`cloudRenderingExecuted: true`) have not been executed against live remote cloud infrastructure yet.
2. **Verified Free-Tier Platform Constraints:**
   - **Render Free Web Service:** Spins down after 15 minutes of inactivity (~1 min cold start), 512 MB RAM, 0.1 CPU, 5 GB/mo egress, no background workers; free Render PostgreSQL expires after 30 days (use Supabase Free or Neon Free instead).
   - **Supabase Free:** 50 MB max single-file upload limit prohibits storing full 8-minute 1080p MP4 renders; pauses DB + storage after 7 days of zero activity.
   - **Backblaze B2 Free:** 10 GB private storage without a credit card (SMS phone verification may be required); public buckets require a credit card (forbidden under ₹0/no-card policy), so downloads must use authenticated signed endpoints.
   - **GitHub Actions Free:** Ephemeral batch runner only (max 360 min/job, 2,000 Linux mins/mo on private repos, 500 MB artifact cap). Public repos disable `on: schedule` after 60 days without repo activity.
3. **Pending Phase 2 Credentials:**
   - Google OAuth Client (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`) is not yet configured; YouTube OAuth and publishing remain `NOT STARTED` until Phase 2.
