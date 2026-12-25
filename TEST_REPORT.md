# TEST_REPORT.md — Executable Acceptance & Phase 4 Verification Log

Tests are recorded **only after execution** with exact environment, command, expected outcome, observed output, and limitations.

## Execution Environment (2026-12-25, Phase 4 Post-Edit)
- **Host OS:** Microsoft Windows 10 (`x64`)
- **Toolchain:** Node.js `v24.21.0`, pnpm `12.14.0`, FFmpeg `9.1`, Electron `36.9.5`
- **Commands Executed After Final Code Edit:**
  - `pnpm typecheck` — passed (exit `0`) across `@autotube/shared`, `@autotube/api`, `@autotube/worker`, and `@autotube/desktop` (React + Electron `tsconfig`).
  - `pnpm build` — passed (exit `0`) across all 4 packages (`dist/assets/index-DnMPu3jB.js` `343.88 kB`, `build:electron` succeeded).
  - `pnpm test` — passed (**28/28 tests**, exit `0`):
    - `@autotube/shared` (`src/shared.test.ts`): **3/3 passed**.
    - `@autotube/api`: **22/22 passed** (`phase4ContentEngine.test.ts` 4/4 + `phase3BrainSkills.test.ts` 6/6 + `api.test.ts` 7/7 + `youtubeOAuth.test.ts` 5/5).
    - `@autotube/worker` (`src/worker.test.ts`): **3/3 passed**.
  - Live Electron & Worker E2E Smoke (`node ".../scratch/e2e-smoke.cjs"`): Cloud API (`127.0.0.1:4567`, `sqlite-dev`) `200 ok`, `packages/worker/dist/index.js --once` `WORKER_EXIT: 0`, Windows Electron `36.9.5` `ELECTRON_EXIT: 0` (`hasBridge: true`, `rootLength: 35`).
  - Desktop Bundle Secret Scan (`apps/desktop/dist/assets/index-DnMPu3jB.js`): `0` real secret values (`AIza`, `ghp_`, `github_pat_`, `sk-or-`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, etc. absent); only UI label strings (`GOOGLE_CLIENT_SECRET`, `OWNER_BOOTSTRAP_SECRET`).

## Phase 4 Test Matrix (Mocked/Fixture vs Live Inference)

| Test / Requirement | Mode | Status | Observed Evidence & Limitations |
|---|---|---|---|
| Free-tier eligibility, OpenRouter `:free` allowlist, paid-model rejection & missing credentials | Unit + Local API | PASSED | Rejected `openai/gpt-4o`, `anthropic/claude-sonnet-4.5`, `gemini-4-carbon`, `gemini-2.5-pro`, empty `GEMINI_MODEL`, and unconfirmed `GEMINI_FREE_TIER_CONFIRMED=false`; unconfigured gateway returned `503 AI_PROVIDER_NOT_CONFIGURED`. |
| HTTP `402` persistent billing block, `429` bounded retry, daily quota cap, timeout, token budget & secret redaction | Mocked `aiFetchImpl` | PASSED (Mocked) | Transient `429` retried once and succeeded; daily quota `429` returned `AI_PROVIDER_QUOTA_EXHAUSTED` without retry; `AbortError` returned `503 AI_PROVIDER_TIMEOUT`; local `AI_DAILY_REQUEST_LIMIT=3` blocked before fetch; `AI_MAX_JOB_TOKENS=200` rejected oversized prompt; HTTP `402` persisted `AI_PROVIDER_BILLING_BLOCKED`, logged Shield critical event, blocked subsequent call without network hit, cleared cleanly via owner endpoint, and never leaked `sk-or-v1-...` key. |
| Research Engine: SSRF block, HTML/RSS parsing, prompt-injection sanitization & deterministic claim verification | Mocked `researchFetchImpl` | PASSED (Mocked) | Blocked `127.0.0.1`, `169.254.169.254`, `file:///etc/passwd`; recorded HTTP `403` as `blocked`; parsed HTML title/date/excerpt + SHA-256 + `[REDACTED_INJECTION_PHRASE]`; parsed RSS 2.0 item (`ISRO Aditya-L1 Update`); claim verifier returned `supported` (`4.3 microns`), `conflicting` (`9.8 microns` vs `4.3` even with matching `2025`), and `missing_evidence`. |
| End-to-end fixture workflow: confirmed-only memory, duplicate guard, immutable scripts, section regen, storyboard, malformed JSON & DB restart persistence | Local SQLite File + `DeterministicFixtureAiProvider` | PASSED (Fixture) | Verified prompt contained `CONFIRMED_RULE_ALPHA` and excluded `UNVERIFIED_RULE_BETA`; approved candidate created project; duplicate approval blocked (`409`); script v1 generated/approved with `supported` claim; section regen created draft v2 without overwriting approved v1; claim updated to `qualified`; storyboard generated (`2` scenes, `120s`, `0%` variance); malformed non-JSON returned `502 AI_PROVIDER_INVALID_RESPONSE`; full persistence verified after DB close & reopen. |
| Live External Free AI Inference (`GeminiFreeAiProvider` / `OpenRouterFreeAiProvider`) | Live External API | `BLOCKED` / `REQUIRES AUTHORIZATION` | Neither `GEMINI_API_KEY` nor `OPENROUTER_API_KEY` is set in the workspace environment; zero live LLM requests were sent and zero fabricated outputs were claimed. |
| Live PostgreSQL Migration `005` Execution | Live PostgreSQL | `REQUIRES AUTHORIZATION` | Migration SQL authored and mirrored in SQLite dev/test; live `DATABASE_URL` is unset locally. |
| Regression Suite (Phases 0–3) | Real local runtime + FFmpeg 9.1 + Mocks | PASSED (24/24 prior tests) | All 3 shared, 7 Phase 1/1.1, 5 OAuth, 6 Phase 3, and 3 worker/FFmpeg tests pass cleanly. |
