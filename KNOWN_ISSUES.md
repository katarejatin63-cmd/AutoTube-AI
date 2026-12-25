# KNOWN_ISSUES.md — Reproducible Blockers & Limitations

1. **Live Free-Tier AI Inference Unconfigured (`BLOCKED` / `REQUIRES AUTHORIZATION`):**
   - `GEMINI_API_KEY` (`+ GEMINI_MODEL` + `GEMINI_FREE_TIER_CONFIRMED=true`) and `OPENROUTER_API_KEY` (`+ OPENROUTER_MODEL` ending in `:free`) are not set in this workspace. `NullFreeAiProvider` remains the safe active default and honestly returns `503 AI_PROVIDER_NOT_CONFIGURED`. No live AI-generated scripts have been produced yet — Phase 4 workflow tests ran against `DeterministicFixtureAiProvider` (`isFixture: true`) and mocked `fetch` responses.
2. **Free-Tier Data Privacy Trade-Off:**
   - Official Google AI Studio Free Tier and many OpenRouter `:free` hosts may retain or train on prompt/response content. Secrets, tokens, and private credentials must never be included in prompts.
3. **OpenRouter Unfunded Daily Limit & Provider Availability:**
   - Unfunded OpenRouter accounts are capped at `20 RPM` and `50 RPD` (failed calls count toward the cap); local gateway defaults to `AI_DAILY_REQUEST_LIMIT=40`. Specific `:free` models can change availability dynamically.
4. **Live Google OAuth 2.0 Connection (`REQUIRES AUTHORIZATION`):**
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` remain unconfigured; external Google Testing mode expires refresh tokens after 7 days.
5. **Unconfigured Semantic Embeddings & Offline Research/Skill Fetch Tests:**
   - `SemanticEmbeddingAdapter` remains `NOT_CONFIGURED` (duplicate detection and claim verification use deterministic lexical/numeric overlap).
   - Live GitHub API / live public HTML/RSS network calls were not executed in automated offline CI tests.
6. **Executable Third-Party Skills Disabled Under No-Docker Policy:**
   - Third-party GitHub skills with executable code, dependencies, network, or filesystem calls remain blocked (`disabled_executable`).
7. **Unprovisioned Cloud Infrastructure Accounts:**
   - Live PostgreSQL (`DATABASE_URL`), Render Free Web Service, GitHub Actions remote secrets, Cloudflare Cron Worker deployment, and Backblaze B2 private bucket keys remain unprovisioned locally.
