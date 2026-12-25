# TEST_REPORT.md — Executable Acceptance & Phase 4.1 Verification Log

Tests are recorded **only after execution** with exact environment, command, expected outcome, observed output, and limitations.

## Execution Environment (2026-12-25, Phase 4.1 Post-Edit)
- **Host OS:** Microsoft Windows 10 (`x64`)
- **Toolchain:** Node.js `v24.21.0`, pnpm `12.14.0`, FFmpeg `9.1`, Electron `36.9.5`
- **Commands Executed After Final Source Edit:**
  - `pnpm typecheck` — passed (exit `0`) across `@autotube/shared`, `@autotube/api`, `@autotube/worker`, and `@autotube/desktop` (React + Electron `tsconfig`).
  - `pnpm build` — passed (exit `0`) across all 4 packages (`dist/assets/index-f2qbkqCi.js` `345.72 kB` / `345722` bytes, `build:electron` succeeded).
  - `pnpm test` — passed (**33/33 tests** across `7` files, exit `0`):
    - `@autotube/shared` (`src/shared.test.ts`): **3/3 passed** (`7.35s`).
    - `@autotube/api`: **27/27 passed** (`5` files, `17.38s`): `api.test.ts` (`7/7`), `youtubeOAuth.test.ts` (`5/5`), `phase3BrainSkills.test.ts` (`6/6`), `phase4ContentEngine.test.ts` (`4/4`), `phase4_1Hardening.test.ts` (`5/5`).
    - `@autotube/worker` (`src/worker.test.ts`): **3/3 passed** (`10.83s`).
  - Live Electron & Worker E2E Smoke (`node ".../scratch/e2e-smoke.cjs"`): Cloud API (`sqlite-dev`) `200 ok`, `packages/worker/dist/index.js --once` `WORKER_EXIT: 0`, Windows Electron `36.9.5` `ELECTRON_EXIT: 0` (`hasBridge: true`, `rootLength: 35`, `health.ok: true`).
  - Desktop Bundle Secret Scan (`apps/desktop/dist/assets/index-f2qbkqCi.js`): `0` real secret values (`AIza...`, `sk-or-v1-...`, `ghp_...`, `github_pat_`, `ya29...`, `1//...`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `WORKER_SHARED_SECRET`, `SCHEDULER_SHARED_SECRET`, `TOKEN_ENCRYPTION_KEY` absent); only UI label strings (`GOOGLE_CLIENT_SECRET`, `OWNER_BOOTSTRAP_SECRET`).

## Phase 4.1 Hardening Test Matrix

| Test / Requirement | Mode | Status | Observed Evidence & Limitations |
|---|---|---|---|
| Unconditional `NullFreeAiProvider` default & disabled external adapters | Unit + Local API | PASSED | `createDefaultAiProvider(envWithKeys)` returned `unconfigured_zero_cost` (`availabilityState: 'BLOCKED'`). Without `AI_EXTERNAL_PROVIDERS_VERIFIED=true`, `gemini_free_tier` and `openrouter_free` reported `configured: false` and `DISABLED_PENDING_COMPLIANCE` even when API keys and confirmation flags were supplied. Generation returned `503 AI_PROVIDER_NOT_CONFIGURED` with `outputOrigin: 'AI_PROVIDER_NOT_CONFIGURED'` and zero `completed` history rows. |
| Exact `outputOrigin` status matrix & failed-inference history honesty | Unit + Local API (Offline Mocks/Fixtures) | PASSED (Mocked/Fixture) | Verified `RESEARCH_ONLY`, `AI_PROVIDER_NOT_CONFIGURED` (`status: 'not_configured'`), `AI_PROVIDER_UNAVAILABLE` (`status: 'failed'`, never `completed`), `DETERMINISTIC_FIXTURE`, `MANUALLY_EDITED` (`status: 'manual_edit'`), and mocked-transport `REAL_AI_GENERATED` (`AI_EXTERNAL_PROVIDERS_VERIFIED='true'`, strictly offline mock — NOT live inference). |
| Exact claim verification statuses & anti-spoof guard | Unit + Local API | PASSED | Verified `INSUFFICIENT_EVIDENCE` (incl. empty source list), `SOURCE_OVERLAP_FOUND` (explicitly containing `NOT independent`), `NUMERIC_CONFLICT_DETECTED` (`7.9` vs `4.3`), `SOURCE_CONFLICT` (`never detected` vs `detected`), and `MANUALLY_CONFIRMED`. `PATCH /claims/:claimId` attempting `INDEPENDENTLY_VERIFIED` returned `400 VALIDATION_ERROR`. |
| Adversarial SSRF, obfuscated IPs, IPv6-mapped, DNS-to-private, redirects & byte caps | Unit + Mocked DNS/Fetch + Local API | PASSED (Offline) | Blocked all `34` adversarial URLs (loopback, `127.1`, decimal/hex/octal IPs, RFC1918, CGNAT, AWS/GCP/Azure/Alibaba metadata, `.localhost`/`.local`/`.internal`, IPv6 `::1`/`fc00`/`fd00:ec2::254`/`fe80`/`::ffff:127.0.0.1`/`::ffff:7f00:1`/`::ffff:a9fe:a9fe`, userinfo, `%2e`/`%2f`/`%5c`/`%40`/`%00`/`\`, `:6379`/`:4000`). Allowed public IPv4/IPv6. Rejected mixed DNS containing `169.254.169.254`, redirect to metadata, HTTPS→HTTP downgrade, `>3` redirect hops, and `>512 KB` header/body caps. Route-level DNS-to-private test skipped `fetchImpl` and recorded `invalid_url` (`SSRF_BLOCKED`). |
| Prompt & excerpt secret redaction | Unit | PASSED | `sanitizeUntrustedExcerpt`, `buildGovernedPrompt`, and `buildSafeSkillPrompt` stripped `ya29.*`, `1//*`, `AIza...`, `sk-or-v1-...`, `Bearer ...`, `postgres://user:pass@...`, and neutralized injection phrases (`[REDACTED_INJECTION_PHRASE]`). |
| Live External Free AI Inference (`gemini_free_tier` / `openrouter_free`) | Live External API | **`BLOCKED`** | External adapters stay disabled pending independent eligibility and compliance verification; zero live LLM requests sent and zero fabricated outputs claimed. |
| Live PostgreSQL Migration `005` Execution | Live PostgreSQL | `REQUIRES AUTHORIZATION` | Migration SQL authored and mirrored in SQLite dev/test; live `DATABASE_URL` is unset locally. |
| Regression Suite (Phases 0–4) | Local Runtime + FFmpeg 9.1 + Mocks/Fixtures | PASSED (`28/28` prior tests updated to Phase 4.1 statuses) | `shared` (`3/3`), `api.test.ts` (`7/7`), `youtubeOAuth.test.ts` (`5/5`), `phase3BrainSkills.test.ts` (`6/6`), `phase4ContentEngine.test.ts` (`4/4` with `15s` timeout on full restart fixture), `worker` (`3/3`). |
