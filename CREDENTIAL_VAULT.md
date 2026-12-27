# CREDENTIAL_VAULT.md — Key-Versioned AES-256-GCM Vault

## 1. Encryption Format & Key Versioning

Implemented in `packages/api/src/security/crypto.ts` and `packages/api/src/integrations/credentialVault.ts`:
- **Backward Compatibility:** `decryptSecret()` transparently reads legacy Phase 2 `v1:<iv>:<tag>:<ciphertext>` payloads as well as Phase 8 `v2:<keyVersion>:<iv>:<tag>:<ciphertext>` payloads.
- **Authenticated Encryption:** AES-256-GCM with fresh 12-byte random IV per write and 16-byte authentication tag.
- **Master Key Separation:** `TOKEN_ENCRYPTION_KEY` (64 hex chars / 256-bit) resides strictly in the cloud deployment environment (`deployment_secret_manager`), never inside PostgreSQL/SQLite or React state.

## 2. Zero Plaintext Guarantee

- `GET /api/v1/integrations/vault` returns `StoredCredentialSummary` only (`maskedIdentifier`, `lastFour`, `keyVersion`, `versionNumber`, health/quota state, timestamps).
- `getDecryptedCredentialInternal()` is strictly allowlisted to `ALLOWED_CREDENTIAL_CALLERS` (`google_oauth_client`, `github_health_probe`, `openrouter_health_probe`, `gemini_adapter`, `backup_recovery`). Any unauthorized caller (`ai_skill`, `research_engine`, `react_renderer`, `ffmpeg_worker`, etc.) fails with `403 CREDENTIAL_ACCESS_DENIED` and writes a `deny` entry to `credential_access_audit` (recording credential ID, requesting service, purpose, decision, result, and correlation ID — **zero secret values**).
- Never destroy old decryption keys until every vault row reports successful re-encryption and verification under the new key version. See [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md).
- React password inputs and rotation key fields are cleared from component state immediately upon submission; file inputs reset `e.target.value = ''`.
- Structured redaction (`packages/shared/src/security.ts`) strips `GOCSPX-`, `AIzaSy`, `sk-or-v1-`, `ghp_`, `sb_secret_*`, `sb_publishable_*`, `sbp_*`, and Backblaze `K00*` patterns from logs and error messages.

## 3. Lifecycle, Concurrency & Key Rotation

- **Optimistic Concurrency:** Updates check `expectedVersionNumber`; stale overwrites fail safely with `409 CONCURRENT_MODIFICATION`.
- **Expiration Detection:** Expired credentials (`expiresAt <= now`) transition to `EXPIRED` prior to making outbound provider probes.
- **Master Key Rotation:** `POST /api/v1/integrations/vault/rotate-key` re-encrypts all vault rows using a fresh IV and new key version (`k2`, etc.), retains previous keys in memory only for recovery during the active process, emits `CREDENTIAL_VAULT_KEY_ROTATED` to `security_events`, and records `key_rotated` entries in `integration_credential_history`.
- **Production Note:** After rotating via API, update `TOKEN_ENCRYPTION_KEY` in the cloud deployment secret manager before restarting the server.

## 4. Non-Destructive Health Probes

- **GitHub (`github_skills_token`):** `GET https://api.github.com/rate_limit` -> maps `200` to `CONNECTED`, `401`/`403` to `INVALID_CREDENTIAL` or `QUOTA_EXHAUSTED` (`x-ratelimit-remaining: 0`).
- **OpenRouter (`openrouter_free`):** Guarded by `AI_EXTERNAL_PROVIDERS_VERIFIED` (`BLOCKED_BY_POLICY` when `false`). When enabled, `GET https://openrouter.ai/api/v1/auth/key` maps `200`/`401`/`403`/`402`/`429`.
- **Google OAuth Client (`google_youtube_oauth`):** Never fakes `CONNECTED` from stored client credentials alone; reports `REQUIRES_AUTHORIZATION` until owner OAuth consent completes.
