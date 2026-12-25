# AI_PROVIDERS.md — Zero-Cost AI Provider Gateway Policy & Verification

**Status:** Phase 4 Gateway Implemented & Mock-Verified. Live external inference in this workspace is **`BLOCKED` / `REQUIRES AUTHORIZATION`** because neither `GEMINI_API_KEY` nor `OPENROUTER_API_KEY` is provisioned (`NullFreeAiProvider` is the active default).

## 1. Hard Zero-Cost Policy (INR 0)
- No paid models, no credit purchases, no automatic billing, no silent fallback to paid providers.
- All model invocations across skills, research synthesis, topic planning, scriptwriting, section regeneration, and storyboards route through `AiProviderGateway` (`packages/api/src/ai/aiGateway.ts`).
- HTTP `402` or billing/credit error messages permanently set `ai_provider_state.blocked = TRUE`, emit a critical `AI_PROVIDER_BILLING_BLOCKED` security event, and stop all further calls to that provider until explicitly cleared by the owner (`POST /api/v1/ai/providers/:providerId/clear-block`).

## 2. Supported Adapters & Verified Free-Tier Policies (Checked Dec 2026)

| Provider ID | Pricing / Eligibility | Model Policy | Rate Limits & Quotas | Data Privacy Trade-Off | Local Status |
|---|---|---|---|---|---|
| `unconfigured_zero_cost` (`NullFreeAiProvider`) | ₹0 (no outbound requests) | `null` | N/A | Zero external transmission | **ACTIVE DEFAULT** |
| `gemini_free_tier` (`GeminiFreeAiProvider`) | Official Google AI Studio Free Tier (`$0`, no billing account required) | `GEMINI_MODEL` required from config (no hardcoded deprecated default). Rejects paid-only/non-text identifiers (`pro`, `ultra`, `carbon`, `neon`, `imagen`, `veo`, `deep-research`, `antigravity`, `tts`, `embedding`). Requires `GEMINI_FREE_TIER_CONFIRMED=true` confirming no billing account is attached. | Project-level RPM/TPM/RPD (resets midnight PT); check active caps in Google AI Studio. Google Search grounding, Batch API, and Context Caching stay disabled. | **Google may use free-tier prompts/outputs to improve products.** Never send secrets, tokens, or private credentials. | `REQUIRES AUTHORIZATION` (`GEMINI_API_KEY=UNSET`) |
| `openrouter_free` (`OpenRouterFreeAiProvider`) | `$0` model pricing, no credit card required | Strictly permits only `openrouter/free` or IDs ending in `:free`. Every other model ID fails pre-flight with `AI_PROVIDER_MODEL_REJECTED`. | Unfunded accounts: **20 RPM**, **50 RPD** (failed requests count toward daily cap). | Underlying `:free` model hosts may retain or train on prompts unless account privacy settings opt out. Never send secrets/tokens. | `REQUIRES AUTHORIZATION` (`OPENROUTER_API_KEY=UNSET`) |
| `deterministic_test_fixture` (`DeterministicFixtureAiProvider`) | Local test harness only | `fixture-local-v1` | Automated tests only | No network calls; every response explicitly marked `isFixture: true` (`[FIXTURE OUTPUT - NOT LIVE AI]`). | Test Harness Only |

## 3. Resource Governance Guardrails (Defaults in `packages/api/src/config.ts`)
- `AI_DAILY_REQUEST_LIMIT=40` (conservatively below OpenRouter's 50 RPD unfunded cap)
- `AI_MONTHLY_REQUEST_LIMIT=600`
- `AI_MAX_INPUT_CHARS=24000`
- `AI_MAX_OUTPUT_TOKENS=2048`
- `AI_MAX_JOB_TOKENS=8192`
- `AI_REQUEST_TIMEOUT_MS=30000`
- `AI_MAX_RETRIES=2` (transient HTTP `429` / `5xx` only; zero retries on `401`/`402`/`403` or daily quota exhaustion)

## 4. Exact Error Classification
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
