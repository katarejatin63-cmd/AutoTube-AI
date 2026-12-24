# KNOWN_ISSUES.md — Reproducible Blockers & Limitations

1. **Zero-Cost Cloud Provider Sleep Limits (Infrastructure Constraint):**
   - Render Free Web Service sleeps after 15 minutes of inactivity (30–60s cold start) and prohibits dedicated Background Workers.
   - Supabase Free pauses databases after 7 days of zero activity (Neon Free scales to zero after 5 minutes but wakes automatically).
   - GitHub Actions Free suppresses `on: schedule` cron triggers on private free-tier repositories; external Cloudflare Worker cron dispatch is required for private repos.
2. **Pending Owner Credentials (Phase 2+ Blockers):**
   - Cloud Postgres (`DATABASE_URL`), Google OAuth Client (`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`), GitHub PAT for `workflow_dispatch`, and optional free-tier LLM keys are not yet provisioned in the workspace environment. Phase 1 uses `node:sqlite` for local integration tests while shipping complete PostgreSQL DDL and `pg` adapters ready for cloud connection.
