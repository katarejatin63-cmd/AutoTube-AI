# CREDENTIAL_CENTER.md — AutoTube Credential Center (`INTEGRATIONS & CREDENTIALS`)

## 1. Purpose

The **AutoTube Credential Center** (`apps/desktop/src/components/IntegrationsCenterView.tsx`, `/api/v1/integrations/*`) provides a single owner-controlled dashboard for inspecting, configuring, verifying, rotating, and disconnecting external integrations without editing source files or searching documentation.

## 2. Allowlisted Integration Catalogue

- Source of truth: `INTEGRATION_CATALOGUE` in `packages/shared/src/integrations.ts` (14 entries across 10 categories: `youtube_google`, `ai_inference`, `voice_generation`, `image_generation`, `speech_recognition`, `research`, `github`, `cloud_storage`, `database`, `cloud_workers`).
- **Official Link Allowlist:** Every `website`, `developerPortal`, `documentation`, `getCredentials`, `pricing`, and `termsAndPrivacy` URL is validated by `validateIntegrationCatalogue()` against `ALLOWLISTED_OFFICIAL_HOSTS` (`https:` only, no embedded userinfo).
- **No AI-Generated URLs:** Credential console links are static and version-controlled.
- **Electron IPC Hardening:** `desktop:open-policy-url` in `apps/desktop/electron/main.ts` restricts `shell.openExternal()` strictly to those verified HTTPS hosts.

## 3. Infrastructure Secret Separation

Infrastructure secrets are **never** stored inside the Credential Vault or editable from the Desktop UI. Sending any of the following returns `403 INFRASTRUCTURE_SECRET_PROTECTED`:
- `DATABASE_URL` (`postgres_database`)
- `TOKEN_ENCRYPTION_KEY`
- `WORKER_SHARED_SECRET` (`cloud_workers_dispatch`)
- `SCHEDULER_SHARED_SECRET`
- `OWNER_BOOTSTRAP_SECRET`
- `GITHUB_DISPATCH_TOKEN`
- `SUPABASE_SERVICE_KEY` (`supabase_storage`)
- `B2_APP_KEY` (`backblaze_b2`)

They remain read-only (`deployment_secret_manager`) status rows in the Credential Vault view.

## 4. Credential File Upload Rules

Supported via `POST /api/v1/integrations/vault/:integrationId/upload` (raw uploaded bytes are parsed in memory and **never retained on disk**):
- `google_oauth_client_json` (<= 32 KB, `.json`): requires `installed` or `web` object with `*.apps.googleusercontent.com` `client_id` and `client_secret`; rejects raw `refresh_token`.
- `service_api_key_json` (<= 8 KB, `.json`): permits only `apiKey` and optional `label`.
- Strictly rejected extensions/content: `.zip`, `.tar`, `.gz`, `.env`, `.sh`, `.ps1`, `.bat`, `.exe`, `.dll`, `.js`, `.ts`, binary null bytes, ZIP magic bytes (`PK\x03\x04`), malformed JSON, and oversized payloads.

## 5. Desktop Sub-Tabs

1. **Integration Catalogue** — category filters, official links, masked input, JSON import.
2. **Credential Vault** — masked stored metadata, Verify / Disconnect / Delete, read-only Infrastructure Secrets, Vault Master Key Rotation.
3. **Connection Health** — 12-state health summary across features.
4. **Automatic Failover** — policy editor, manual evaluation trace, switch audit log.
5. **Credential History** — lifecycle audit (`created`, `replaced`, `key_rotated`, `disconnected`, `deleted`, health checks).
6. **Feature Dependencies** — live mapping across 9 core features.
7. **Security Audit** — integration-filtered AutoTube Shield `security_events`.
8. **Pricing & Quotas** — INR 0 governance table with `lastPricingVerifiedDate`.

> **Phase 9 Hardening:** Vault mutations (`POST`/`PUT`/`DELETE` on `/api/v1/integrations/vault*`) are protected by dedicated rate limiting (`vaultPerWindow`) and halted immediately (`423 EMERGENCY_MODE_ACTIVE`) whenever AutoTube Shield Emergency Mode is active. See [AUTOTUBE_SHIELD.md](AUTOTUBE_SHIELD.md) and [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md).
