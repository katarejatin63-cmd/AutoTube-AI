# SECURITY.md — Permission Model & Security Implementation

## Core Principles
1. **Controlled First-Owner Provisioning & Session Protection:**
   - `POST /api/v1/auth/bootstrap` requires `X-Bootstrap-Token` matching `OWNER_BOOTSTRAP_SECRET` (`>= 32` chars mandatory in production) verified via `crypto.timingSafeEqual`, plus atomic DB locking (`pg_advisory_xact_lock` / `BEGIN IMMEDIATE`).
   - Owner session tokens are 256-bit random values persisted only as SHA-256 hashes in `sessions`.
2. **Separated Machine Credentials:**
   - Worker routes (`/api/v1/workers/*`) require `X-Worker-Token` + lease ownership checks.
   - Scheduler routes (`/api/v1/scheduler/*`) require `X-Scheduler-Token`.
3. **Google OAuth 2.0 & Token Vault Security:**
   - Server-only OAuth credentials, single-use SHA-256 `oauth_states`, AES-256-GCM encrypted refresh/access token vault, Electron `shell.openExternal` restricted to `https://accounts.google.com`.
4. **GitHub AI Skill Security (Phase 3):**
   - Clean `https://github.com/<owner>/<repo>` allowlist, SSRF/redirect host validation, symlink/path-traversal rejection, commit pinning (`409` on silent update / cross-repo collision), static scanning, and `declarative_prompt_only` restriction (no Docker, no arbitrary script execution).
5. **AI Provider Gateway & Research Engine Security (Phase 4):**
   - Every AI call (including skills, research synthesis, topic planning, scriptwriting, section regeneration, and storyboards) routes through `AiProviderGateway`.
   - Zero-cost enforcement: rejects non-`:free` OpenRouter models (`AI_PROVIDER_MODEL_REJECTED`), rejects paid/unconfirmed Gemini configurations, enforces daily/monthly request caps + input/job token caps, stops retries on `401`/`402`/`403`/daily-quota, and persists HTTP `402` billing blocks (`AI_PROVIDER_BILLING_BLOCKED` security event) with no silent fallback to paid models.
   - Research fetcher (`assertSafePublicUrl` + `safePublicFetch`) blocks private RFC1918/loopback/link-local/IPv6 hosts, validates every redirect hop (`redirect: 'manual'`), enforces 512 KB cap & 10s timeout, uses XXE-safe XML/RSS regex parsing, flags `is_untrusted_data = TRUE`, and strips prompt-injection phrases before feeding excerpts into bounded `<<<UNTRUSTED_...>>>` delimiters.
   - `buildGovernedPrompt` includes ONLY `confirmed` Channel Brain memories and explicitly forbids untrusted data/skills from altering authorization, selecting models, exposing secrets, or triggering publishing.
6. **Log & Error Redaction:**
   - `StructuredLogger` and `redactSensitiveData` strip passwords, bearer tokens, DB credentials, OAuth tokens (`ya29.*`, `1//*`, `4/*`), `AIza...`, `ghp_`/`github_pat_`, and `sk-`/`sk-or-`/`gsk-` API keys.
7. **Production Database Safety:**
   - SQLite (`node:sqlite`) is strictly prohibited outside explicit `NODE_ENV=development` or `NODE_ENV=test`.
