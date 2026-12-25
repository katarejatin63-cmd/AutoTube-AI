# AI_PROVIDERS.md — Zero-Cost AI Provider Gateway Policy & Verification

**Status (Phase 4.1):** Gateway Implemented, Compliance-Hardened, and Offline/Mock-Verified. Live external inference is **`BLOCKED`**. `NullFreeAiProvider` is the unconditional default (`createDefaultAiProvider()` never auto-activates external credentials). External adapters remain modular in code but **disabled (`DISABLED_PENDING_COMPLIANCE`)** unless independently verified as eligible and compliant (`AI_EXTERNAL_PROVIDERS_VERIFIED=true`).

> [!IMPORTANT]
> **Compliance Rule (Phase 4.1):** Do not request, configure, or activate Gemini API or OpenRouter credentials for the current development owner. Account sharing, borrowed credentials, eligibility workarounds, and age-confirmation checkboxes are strictly prohibited.

## 1. Hard Zero-Cost Policy (INR 0)
- No paid models, no credit purchases, no automatic billing, no silent fallback to paid providers.
- All model invocations across skills, research synthesis, topic planning, scriptwriting, section regeneration, and storyboards route through `AiProviderGateway` (`packages/api/src/ai/aiGateway.ts`).
- HTTP `402` or billing/credit error messages permanently set `ai_provider_state.blocked = TRUE`, emit a critical `AI_PROVIDER_BILLING_BLOCKED` security event, and stop all further calls to that provider until explicitly cleared by the owner (`POST /api/v1/ai/providers/:providerId/clear-block`).

## 2. Supported Adapters & Compliance Status (Checked Dec 2026)

| Provider ID | Pricing / Eligibility | Model Policy | Rate Limits & Quotas | Data Privacy, Retention & Training Risk | Local Status |
|---|---|---|---|---|---|
| `unconfigured_zero_cost` (`NullFreeAiProvider`) | ₹0 (no outbound requests) | `null` | N/A | Zero external data transmission | **ACTIVE DEFAULT (`BLOCKED`)** |
| `gemini_free_tier` (`GeminiFreeAiProvider`) | Google AI Studio Free Tier (`$0`, unbilled project only) | `GEMINI_MODEL` required from config (no hardcoded deprecated default). Rejects paid-only/non-text identifiers (`pro`, `ultra`, `carbon`, `neon`, `imagen`, `veo`, `deep-research`, `antigravity`, `tts`, `embedding`). Requires `GEMINI_FREE_TIER_CONFIRMED=true` AND `AI_EXTERNAL_PROVIDERS_VERIFIED=true`. | Project-level RPM/TPM/RPD (resets midnight PT). Grounding, Batch API, and Context Caching stay disabled. | **High retention/training risk:** Google's free-tier terms allow prompts, inputs, and generated outputs to be logged, reviewed, and used to improve Google products and models. Never transmit OAuth tokens, passwords, API keys, private user data, or PII. | **`DISABLED_PENDING_COMPLIANCE` / `BLOCKED`** |
| `openrouter_free` (`OpenRouterFreeAiProvider`) | `$0` model pricing, no credit card required | Strictly permits only `openrouter/free` or IDs ending in `:free`. Every other model ID fails pre-flight with `AI_PROVIDER_MODEL_REJECTED`. Requires `AI_EXTERNAL_PROVIDERS_VERIFIED=true`. | Unfunded accounts: **20 RPM**, **50 RPD** (failed requests count toward daily cap). | **Third-party host retention/training risk:** Free routes forward prompts to upstream model hosts whose retention, logging, and training policies vary by model/provider and may store or train on prompts unless opted out. Never transmit secrets, tokens, or personal data. | **`DISABLED_PENDING_COMPLIANCE` / `BLOCKED`** |
| `deterministic_test_fixture` (`DeterministicFixtureAiProvider`) | Local automated test harness only | `fixture-local-v1` | Automated tests only | Zero network calls; always labeled `isFixture: true` and `outputOrigin: 'DETERMINISTIC_FIXTURE'`. | **`MOCK_TEST_ONLY`** |

## 3. Honest Output Origin Statuses (Phase 4.1)
Every generation response, stored record (`research_sessions`, `content_candidates`, `script_versions`, `storyboards`, `generation_history`), and Content Studio badge reports one of six exact statuses:
- `REAL_AI_GENERATED` — output returned by an enabled non-fixture provider (verified offline only via mocked transport; live external inference remains `BLOCKED`).
- `DETERMINISTIC_FIXTURE` — output produced by `DeterministicFixtureAiProvider` in automated tests (never presented as real AI).
- `MANUALLY_EDITED` — human owner-authored script revision (`provider_id: 'owner_manual_edit'`, `generation_history.status: 'manual_edit'`).
- `RESEARCH_ONLY` — collected source excerpts/metadata without AI synthesis.
- `AI_PROVIDER_NOT_CONFIGURED` — default null/disabled provider state (never recorded as `completed`).
- `AI_PROVIDER_UNAVAILABLE` — runtime provider failure, timeout, quota exhaustion, or billing block (never recorded as `completed`).

## 4. Provider Privacy & Secret Redaction Boundary
- Both `buildGovernedPrompt` (`aiGateway.ts`) and `buildSafeSkillPrompt` (`providerAdapter.ts`) apply `redactString` before constructing outbound requests, stripping Google OAuth tokens (`ya29.*`, `1//*`, `4/*`), bearer headers, `AIza...`, `sk-or-v1-...`, `ghp_`/`github_pat_`, and database connection passwords (`postgres://user:pass@...`).
- Only `confirmed` Channel Brain memories enter prompts; provider credentials remain completely isolated from GitHub AI skills.

## 5. Resource Governance Guardrails (Defaults in `packages/api/src/config.ts`)
- `AI_EXTERNAL_PROVIDERS_VERIFIED=false` (hard compliance gate keeping external adapters disabled)
- `AI_DAILY_REQUEST_LIMIT=40` (conservatively below OpenRouter's 50 RPD unfunded cap)
- `AI_MONTHLY_REQUEST_LIMIT=600`
- `AI_MAX_INPUT_CHARS=24000`
- `AI_MAX_OUTPUT_TOKENS=2048`
- `AI_MAX_JOB_TOKENS=8192`
- `AI_REQUEST_TIMEOUT_MS=30000`
- `AI_MAX_RETRIES=2` (transient HTTP `429` / `5xx` only; zero retries on `401`/`402`/`403` or daily quota exhaustion)

## 6. Exact Error Classification
- `AI_PROVIDER_NOT_CONFIGURED` (`503`)
- `AI_PROVIDER_QUOTA_EXHAUSTED` (`429`)
- `AI_PROVIDER_RATE_LIMITED` (`429`)
- `AI_PROVIDER_TOKEN_BUDGET_EXCEEDED` (`429`)
- `AI_PROVIDER_BILLING_BLOCKED` (`403`)
- `AI_PROVIDER_MODEL_REJECTED` (`403`)
- `AI_PROVIDER_UNAUTHORIZED` (`403`)
- `AI_PROVIDER_INVALID_RESPONSE` (`502`)
- `AI_PROVIDER_TIMEOUT` (`503`)
- `AI_PROVIDER_UNAVAILABLE` (`503`)
