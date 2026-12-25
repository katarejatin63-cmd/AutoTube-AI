# SECURITY.md — Permission Model & Security Implementation

## Core Principles
1. **Controlled First-Owner Provisioning & Session Protection:**
   - `POST /api/v1/auth/bootstrap` requires `X-Bootstrap-Token` matching `OWNER_BOOTSTRAP_SECRET` (`>= 32` chars mandatory in production) verified via `crypto.timingSafeEqual`, plus atomic DB locking (`pg_advisory_xact_lock` / `BEGIN IMMEDIATE`). Once the single V1 owner exists, bootstrap is permanently locked (`409 OWNER_ALREADY_EXISTS`).
   - Owner session tokens are 256-bit random values persisted only as SHA-256 hashes in `sessions` with expiration (`expires_at`) and revocation (`revoked_at`). Owner identity is always derived server-side from the validated session, never from request parameters.
2. **Separated Machine Credentials:**
   - Worker routes (`/api/v1/workers/*`) require `X-Worker-Token` (`WORKER_SHARED_SECRET`) and enforce task lease ownership (`403 LEASE_OWNERSHIP_MISMATCH`).
   - Scheduler routes (`/api/v1/scheduler/*`) require `X-Scheduler-Token` (`SCHEDULER_SHARED_SECRET`).
3. **Google OAuth 2.0 & Token Vault Security:**
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` reside exclusively in Cloud API environment variables—never in Electron or React.
   - OAuth `state` is 256-bit cryptographically random, stored as SHA-256 hash in `oauth_states` with 10-minute expiration, and atomically marked `consumed_at` on first callback to prevent replay attacks.
   - Refresh and access tokens are encrypted via AES-256-GCM (`TOKEN_ENCRYPTION_KEY`) inside `youtube_channels.oauth_tokens_encrypted` and are never returned to the desktop UI.
   - Electron `shell.openExternal` (`desktop:open-external-oauth`) restricts URLs strictly to `https://accounts.google.com`.
4. **Phase 3 Channel Brain & GitHub AI Skill Security:**
   - All `/api/v1/brain/*` and `/api/v1/skills/*` endpoints require owner authentication and verify channel ownership (`req.authUser!.id`).
   - External skill repositories are treated as untrusted data: only `https://github.com/<owner>/<repo>` URLs are permitted, SSRF/redirects are validated per hop against an `api.github.com` / `raw.githubusercontent.com` allowlist (`redirect: 'manual'`), symlinks and path traversals are rejected, and byte/file caps prevent archive bombs.
   - Arbitrary repository scripts NEVER execute inside the API or worker process (`Docker` is banned; non-declarative or unlicensed or malicious repos are permanently restricted to `disabled_executable` and blocked from activation with `403 SKILL_ACTIVATION_BLOCKED` + security audit events).
   - Pinning & collision controls prevent silent commit replacement (`409 PINNED_COMMIT_CONFLICT`) and cross-repository `skillName` hijacking (`409 SKILL_NAME_CONFLICT`).
   - Declarative execution passes only channel preferences and `confirmed` channel memory—never OAuth tokens, DB credentials, or `process.env`.
5. **Log & Error Redaction:**
   - `StructuredLogger` and `redactSensitiveData` strip passwords, bearer tokens, DB credentials, Google access/refresh/code tokens, `AIza...` keys, `ghp_`/`github_pat_` tokens, and `gsk-`/`sk-` API keys.
6. **Production Database Safety:**
   - SQLite (`node:sqlite`) is strictly prohibited outside explicit `NODE_ENV=development` or `NODE_ENV=test`.
