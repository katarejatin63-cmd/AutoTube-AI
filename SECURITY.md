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
5. **AI Provider Gateway, Compliance & Privacy Security (Phases 4–4.1):**
   - `NullFreeAiProvider` is the unconditional default; external adapters (`GeminiFreeAiProvider`, `OpenRouterFreeAiProvider`) stay disabled (`DISABLED_PENDING_COMPLIANCE`) unless `AI_EXTERNAL_PROVIDERS_VERIFIED=true`.
   - Zero-cost enforcement: rejects non-`:free` OpenRouter models (`AI_PROVIDER_MODEL_REJECTED`), rejects paid/unconfirmed Gemini configurations, enforces daily/monthly request caps + input/job token caps, stops retries on `401`/`402`/`403`/daily-quota, and persists HTTP `402` billing blocks (`AI_PROVIDER_BILLING_BLOCKED` security event) with no silent fallback to paid models.
   - Provider privacy redaction: `buildGovernedPrompt` and `buildSafeSkillPrompt` redact OAuth tokens (`ya29.*`, `1//*`, `4/*`), bearer headers, `AIza...`, `sk-or-v1-...`, `ghp_`/`github_pat_`, and DB passwords before constructing prompts. Only `confirmed` Channel Brain memories enter prompts; provider credentials remain isolated from skills.
   - Untrusted-data prompt boundaries forbid external excerpts or skills from altering policy, selecting models, exposing secrets, or triggering publishing.
   - Honest origin & claim trust: failed inference never records `generation_history.status = 'completed'`; `PATCH /claims/:claimId` rejects spoofing `INDEPENDENTLY_VERIFIED` (`400 VALIDATION_ERROR`).
6. **Research Fetch SSRF & DNS Rebinding Hardening (Phase 4.1):**
   - `assertSafePublicUrl` rejects `\`, `\0`, encoded traversal/delimiter tokens (`%00`/`%2f`/`%5c`/`%40`/`%2e`), userinfo, non-80/443 ports, metadata/local hostnames (`metadata.google.internal`, `metadata.azure.com`, `.internal`, `.local`, `.localhost`), and obfuscated integer/hex/octal IPv4 hosts.
   - `isBlockedIpAddress` blocks RFC1918, loopback, CGNAT (`100.64/10` incl. `100.100.100.200`), link-local/cloud metadata (`169.254.169.254`, `169.254.170.2`), IPv6 ULA/link-local/multicast (incl. `fd00:ec2::254`), and dotted/hex IPv4-mapped IPv6 addresses.
   - `validateAndResolvePublicHost` checks **all** DNS records prior to connecting; `performPinnedRequest` pins socket resolution to the validated IP (preserving SNI & `Host`, stripping IPv6 brackets) to defeat TOCTOU DNS rebinding.
   - Manual redirect policy (`max 3 hops`) re-validates every hop and blocks `https: -> http:` downgrades; streaming `512 KB` response cap and `10s` timeout enforced.
   - `sanitizeUntrustedExcerpt` neutralizes injection phrases (`[REDACTED_INJECTION_PHRASE]`) and redacts embedded credentials.
7. **Log & Error Redaction:**
   - `StructuredLogger` and `redactSensitiveData` strip passwords, bearer tokens, DB credentials, OAuth tokens (`ya29.*`, `1//*`, `4/*`), `AIza...`, `ghp_`/`github_pat_`, and `sk-`/`sk-or-`/`gsk-` API keys.
8. **Production Database Safety:**
   - SQLite (`node:sqlite`) is strictly prohibited outside explicit `NODE_ENV=development` or `NODE_ENV=test`.
