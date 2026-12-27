# AUTOTUBE_SHIELD.md — Advanced Firewall, Access Control & Threat Protection

## 1. Honest 4-Layer Security Architecture

| Layer | Status | Scope & Controls | Honest Limitations |
|---|---|---|---|
| **1. Cloud Network Layer** | **`UNVERIFIED`** | Render / Cloud Host L3/L4 perimeter | Not deployed in local workspace; Express middleware **cannot** mitigate volumetric DDoS attacks. |
| **2. Reverse Proxy / Free-Tier WAF** | **`UNVERIFIED`** | Cloudflare Free / Render TLS adapter (`trust proxy`) | No Cloudflare WAF rules or paid WAF active; configure only genuine free-tier rules after deploy. |
| **3. Express API Firewall** | **`FUNCTIONALLY_VERIFIED` (Local)** | `Helmet` CSP, strict CORS allowlist + suspicious origin counter, `NetworkProtectionService` IP blocklist/allowlist, blocked HTTP methods (`TRACE`/`TRACK`/`CONNECT`), `100 KB` global + route-scoped size caps, high-risk endpoint rate limiters (`oauth`, `vault`, `skills`, `media_upload`, `publishing`, `data_deletion`, `security`), request timeout (`30s` default), correlation IDs | Single-process in-memory rate limits reset on API restart. |
| **4. Application Authorization & Isolation** | **`FUNCTIONALLY_VERIFIED` (Local)** | 12-permission centralized matrix (`ROLE_PERMISSION_MATRIX`), SHA-256 expiring bearer sessions + owner session revocation, scoped Credential Vault caller allowlist (`ALLOWED_CREDENTIAL_CALLERS`) + `credential_access_audit`, declarative-only GitHub skills, deterministic `detectPromptInjectionSignals()`, DNS-pinned SSRF, FFmpeg `shell: false`, manifest-scoped worker leases, and atomic Emergency Mode | Single-owner V1 model; no OS-container/Docker sandbox for executable third-party skills (remain disabled). |

## 2. Centralized Permissions (V1 Single-Owner + Machine Scopes)
`READ_CHANNEL`, `MODIFY_CHANNEL`, `READ_ANALYTICS`, `MANAGE_CREDENTIALS`, `EXECUTE_AI_SKILL`, `CREATE_MEDIA_JOB`, `ACCESS_RENDER_ASSET`, `APPROVE_UPLOAD`, `EXECUTE_UPLOAD`, `MANAGE_AUTOPILOT`, `MANAGE_SECURITY`, `DELETE_USER_DATA`.
- `owner`: all 12 permissions.
- `cloud_worker`: `ACCESS_RENDER_ASSET`, `EXECUTE_UPLOAD` (strictly scoped to leased job).
- `scheduler`: none.

## 3. Deterministic Threat Monitoring & Emergency Mode
- **Rules (`packages/api/src/security/threatMonitor.ts`):** 10 deterministic rules detecting repeated failed auth, unauthorized API access, invalid OAuth state, suspicious skill activity, prompt-injection signals, worker lease manipulation, denied vault access, rate-limit/volume spikes, emergency/deletion events, and repeated upload failures. Explicitly **NOT AI/ML anomaly detection**.
- **Severities:** `INFORMATIONAL`, `LOW`, `MEDIUM`, `HIGH`, `CRITICAL`.
- **Emergency Mode:** See [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md).
- **Zero-Cost Guarantee:** INR 0 additional spending — no paid WAF, SIEM, firewall subscription, or Docker.

## 4. What Is Explicitly NOT Verified
- Live cloud L3/L4 firewall rules, Cloudflare Free WAF rules, live remote HTTPS TLS termination, live PostgreSQL backup/restore drills, and external penetration testing have **not** been executed.
