# SECURITY.md — Permission Model & Security Implementation

## Core Principles
1. **Least Privilege & Separated Credentials:**
   - **Owner Session Tokens:** Random 256-bit secrets (`crypto.randomBytes(32)`), persisted only as SHA-256 hashes in `sessions` with expiration (`expires_at`) and revocation (`revoked_at`).
   - **Worker Auth (`X-Worker-Token`):** Scoped solely to `/api/v1/workers/*`, verified via `crypto.timingSafeEqual`. Workers cannot modify channels, read OAuth tokens, or mutate tasks they do not lease (`LEASE_OWNERSHIP_MISMATCH`).
   - **Scheduler Auth (`X-Scheduler-Token`):** Dedicated secret (`SCHEDULER_SHARED_SECRET`, `>= 32` chars in production) isolated from owner and worker routes.
2. **Atomic One-Time Owner Bootstrap:**
   - `bootstrapOwnerIfEmpty` uses `pg_advisory_xact_lock` (PostgreSQL) or `BEGIN IMMEDIATE` write locking (SQLite) so simultaneous bootstrap requests cannot create multiple owners or bypass initialization checks.
3. **Production Database & Secret Safety:**
   - Production startup aborts if `STORAGE_DRIVER !== 'postgres'`, `DATABASE_URL` is invalid, `TOKEN_ENCRYPTION_KEY` is not 64 hex chars, `WORKER_SHARED_SECRET < 32` chars, `SCHEDULER_SHARED_SECRET < 32` chars, or `ALLOWED_ORIGINS` contains `*`.
   - OAuth refresh tokens (Phase 2+) are encrypted server-side via AES-256-GCM (`encryptSecret`/`decryptSecret`).
   - Structured logs (`StructuredLogger`) recursively redact passwords, tokens, bearer strings, API keys, and DB credentials (`redactSensitiveData`).
   - Verified zero server secret identifiers embedded in `apps/desktop/dist` production bundle.
4. **Electron Hardening:**
   - `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, blocked external `will-navigate`/`setWindowOpenHandler`, Windows DPAPI `safeStorage` token persistence, and explicit path-traversal checks on storage adapters.
5. **Untrusted Content Boundary:**
   - External websites, GitHub `SKILL.md` repos, research documents, and LLM outputs are untrusted data; skills run `declarative_only` until verified sandbox isolation exists.
