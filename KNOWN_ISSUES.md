# KNOWN_ISSUES.md — Reproducible Blockers & Limitations

1. **Live Free-Tier AI Inference (`BLOCKED`):**
   - `NullFreeAiProvider` is intentionally the unconditional default (`availabilityState: 'BLOCKED'`).
   - `gemini_free_tier` and `openrouter_free` adapters remain modular but **disabled (`DISABLED_PENDING_COMPLIANCE`)** unless independently verified as eligible and compliant (`AI_EXTERNAL_PROVIDERS_VERIFIED=true`).
   - Zero live external LLM requests have been executed; Phase 4/4.1 workflows were verified only against `DeterministicFixtureAiProvider` (`DETERMINISTIC_FIXTURE`) and mocked `fetch` responses. No workarounds, credential sharing, borrowed accounts, or age-confirmation checkboxes are used.
2. **External Provider Data Retention & Training Risks:**
   - Google AI Studio Free Tier terms permit Google to use submitted prompts/outputs to improve products and models.
   - OpenRouter `:free` upstream hosts vary in retention/logging/training policies and may train on prompts unless opted out.
   - Secret redaction (`redactString`) reduces accidental leakage, but users must still never submit private user data, OAuth tokens, passwords, or credentials into prompts.
3. **Deterministic Claim Check Is NOT Independent Fact-Checking:**
   - `claimVerifier.ts` checks lexical, numeric, and negation overlap against retrieved source excerpts (`SOURCE_OVERLAP_FOUND`, `NUMERIC_CONFLICT_DETECTED`, `SOURCE_CONFLICT`, `INSUFFICIENT_EVIDENCE`). It cannot verify whether the underlying external web source itself is factually accurate; `INDEPENDENTLY_VERIFIED` is never assigned automatically and cannot be spoofed via manual PATCH.
4. **Live Google OAuth 2.0 Connection (`REQUIRES AUTHORIZATION`):**
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` remain unconfigured; external Google Testing mode expires refresh tokens after 7 days.
5. **Unconfigured Semantic Embeddings & Offline Research/Skill Fetch Tests:**
   - `SemanticEmbeddingAdapter` remains `NOT_CONFIGURED` (duplicate detection and claim overlap use deterministic lexical/numeric scoring).
   - Live GitHub API / live public HTML/RSS network calls were not executed in automated offline CI tests (note: `performPinnedRequest` socket pinning for real DNS/HTTP calls is code-reviewed and structurally wired, while mocked `fetchImpl` tests validate URL/DNS/redirect/size guard logic).
6. **Executable Third-Party Skills Disabled Under No-Docker Policy:**
   - Third-party GitHub skills with executable code, dependencies, network, or filesystem calls remain blocked (`disabled_executable`).
7. **Unprovisioned Cloud Infrastructure Accounts:**
   - Live PostgreSQL (`DATABASE_URL`), Render Free Web Service, GitHub Actions remote secrets, Cloudflare Cron Worker deployment, and Backblaze B2 private bucket keys remain unprovisioned locally.
8. **Desktop Bundle Label Strings:**
   - `apps/desktop/dist/assets/index-f2qbkqCi.js` contains zero secret values, only two UI reference labels (`GOOGLE_CLIENT_SECRET`, `OWNER_BOOTSTRAP_SECRET`) explaining backend-only configuration.
