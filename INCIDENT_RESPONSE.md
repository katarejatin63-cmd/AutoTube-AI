# INCIDENT_RESPONSE.md — AutoTube Shield Incident Response & Recovery Runbook

## 1. Emergency Security Mode Activation

Use `AutoTube Shield -> Incident Response -> Activate Emergency Mode` or:
```
POST /api/v1/shield/emergency/activate
{ "reason": "<clear reason>", "inProgressPolicy": "checkpoint_and_pause" | "cancel_queued" }
```

**Verified Automated Effects:**
1. Persists `security_emergency_state.active = true` (fails closed with HTTP `503` if state cannot be read).
2. Pauses **every** channel's `automation_active = false` and `autopilot_policy_json.enabled = false` immediately.
3. Blocks with HTTP `423 EMERGENCY_MODE_ACTIVE`:
   - New uploads, approvals, and metadata/schedule mutations (`/api/v1/publishing`, `POST/PUT/PATCH`).
   - New Credential Vault writes, imports, and rotations (`/api/v1/integrations/vault*`, `POST/PUT/DELETE`).
   - New GitHub skill registration, activation, and execution (`/api/v1/skills`, `POST` except `/deactivate`).
   - New scheduler ticks (`POST /api/v1/scheduler/tick`), worker lease claims (`/lease`, `/media-jobs/lease`, `/render-jobs/lease`, `/upload-jobs/lease`), and upload processing (`/upload-jobs/:id/process`).
4. Leaves owner read/inspection endpoints (`GET /api/v1/shield/*`), session revocation (`POST /api/v1/shield/sessions/*`), and worker heartbeats/completions active so investigations proceed and in-progress renders do not corrupt.
5. Works independently of external AI provider availability.

## 2. Containment & Investigation Checklist

1. **Revoke Compromised Sessions:** `POST /api/v1/shield/sessions/revoke-others` (or per-session revoke in `AutoTube Shield -> Worker & Sessions`).
2. **Disconnect / Revoke External Credentials:** Disconnect OAuth channels (`POST /api/v1/youtube/channels/:id/disconnect`) or vault credentials (`POST /api/v1/integrations/vault/:id/disconnect`), and revoke directly inside Google Cloud Console / GitHub / OpenRouter.
3. **Rotate Master & Machine Secrets:**
   - Rotate `TOKEN_ENCRYPTION_KEY` via `POST /api/v1/integrations/vault/rotate-key` and **update the deployment secret manager env var before restarting the API**. Do **not** discard old decryption keys until every vault row reports the new key version cleanly.
   - Rotate `WORKER_SHARED_SECRET`, `SCHEDULER_SHARED_SECRET`, and `GITHUB_DISPATCH_TOKEN` in Render, GitHub Actions, and Cloudflare Worker secret stores.
4. **Inspect Redacted Audits:** Review `GET /api/v1/shield/alerts`, `GET /api/v1/shield/events`, and `GET /api/v1/shield/credentials` (`credential_access_audit` — zero secret values stored).

## 3. Authorized Recovery Procedure

Recovery requires owner authentication (`MANAGE_SECURITY`), explicit confirmation phrase `"RECOVER AUTOTUBE SHIELD"`, and a recovery verification note:
```
POST /api/v1/shield/emergency/recover
{ "confirmPhrase": "RECOVER AUTOTUBE SHIELD", "recoveryNote": "<verification summary>" }
```
- Clears `security_emergency_state.active = false` and logs `SECURITY_EMERGENCY_RECOVERED`.
- **Safe-by-Default:** Autopilot stays **paused** on all channels until the owner explicitly re-enables each channel individually.
- AI models and untrusted external content cannot call or disable Emergency Mode.
