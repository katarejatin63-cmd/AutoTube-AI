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
4. **Log & Error Redaction:**
   - `StructuredLogger` and `redactSensitiveData` strip passwords, bearer tokens, DB credentials, Google access tokens (`ya29.*`), Google refresh tokens (`1//*`), and authorization codes (`4/*`).
5. **Production Database Safety:**
   - SQLite (`node:sqlite`) is strictly prohibited outside explicit `NODE_ENV=development` or `NODE_ENV=test`.
