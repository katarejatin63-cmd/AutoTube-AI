# KNOWN_ISSUES.md — Reproducible Blockers & Limitations

1. **Live Google OAuth 2.0 Connection (`REQUIRES AUTHORIZATION`):**
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` are not provisioned in the workspace environment. Mocked Google OAuth and YouTube Data API tests pass (`5/5`), while live YouTube channel verification remains `REQUIRES AUTHORIZATION` until the owner provides OAuth credentials on the server.
2. **Google OAuth Testing Mode 7-Day Expiration:**
   - External Google Cloud apps in Testing mode restrict authorization to listed test users and expire issued refresh tokens every 7 days (`invalid_grant`).
3. **Unconfigured Zero-Cost AI & Semantic Embedding Providers (`NOT_CONFIGURED`):**
   - `GEMINI_API_KEY` is not set in the local workspace, so `NullFreeAiProvider` returns `503 AI_PROVIDER_NOT_CONFIGURED` and `SemanticEmbeddingAdapter` reports `NOT_CONFIGURED` (duplicate detection currently uses `deterministic_lexical_similarity` only).
   - No live GitHub API integration test against public GitHub repos was executed in automated offline CI tests (all Skill Inspector tests use deterministic mock `fetchImpl` responses; unauthenticated live GitHub API calls are subject to GitHub's 60 req/hr IP rate limit unless `GITHUB_SKILLS_TOKEN` is optionally configured).
4. **Executable Third-Party Skills Disabled Under No-Docker Policy:**
   - Because Docker is strictly prohibited (`DECISIONS.md` / `PROJECT_SPEC.md`) and bare subprocesses are not a secure OS sandbox, third-party GitHub skills containing executable code, dependencies, network calls, or filesystem calls remain permanently classified `disabled_executable` (`403 SKILL_ACTIVATION_BLOCKED`). Only audited declarative `SKILL.md` skills with verified permissive licenses can activate.
5. **Unprovisioned Cloud Infrastructure Accounts:**
   - Live PostgreSQL (`DATABASE_URL` on Supabase Free / Neon Free), Render Free Web Service, GitHub remote secrets for `cloud-worker.yml`, Cloudflare Cron Worker deployment, and Backblaze B2 private bucket keys remain unprovisioned in this workspace.
6. **Verified Free-Tier Platform Constraints:**
   - Render Free Web Service (512 MB RAM, 0.1 CPU, 15-min sleep, 30-day free Postgres expiry — use Supabase/Neon instead).
   - Supabase Free (50 MB max single file upload, 7-day inactivity pause).
   - Backblaze B2 Free (10 GB private storage card-free; public buckets require a credit card).
   - GitHub Actions Free (ephemeral batch runner only; 2,000 Linux mins/mo private, 500 MB artifacts, 360 min max job).
