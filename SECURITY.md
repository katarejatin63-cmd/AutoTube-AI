# SECURITY.md — Permission Model & Security Implementation

## Core Principles
1. **Controlled First-Owner Provisioning & Session Protection:**
   - `POST /api/v1/auth/bootstrap` requires `X-Bootstrap-Token` matching `OWNER_BOOTSTRAP_SECRET` (`>= 32` chars mandatory in production) verified via `crypto.timingSafeEqual`, plus atomic DB locking (`pg_advisory_xact_lock` / `BEGIN IMMEDIATE`).
   - Owner session tokens are 256-bit random values persisted only as SHA-256 hashes in `sessions`.
2. **Separated Machine Credentials:**
   - Worker routes (`/api/v1/workers/*`, including `/media-jobs/*`) require `X-Worker-Token` + lease ownership checks (`403 LEASE_OWNERSHIP_MISMATCH` on mismatch, logged to Shield).
   - Scheduler routes (`/api/v1/scheduler/*`) require `X-Scheduler-Token`.
3. **Google OAuth 2.0 & Token Vault Security:**
   - Server-only OAuth credentials, single-use SHA-256 `oauth_states`, AES-256-GCM encrypted refresh/access token vault, Electron `shell.openExternal` restricted to `https://accounts.google.com`.
4. **GitHub AI Skill Security (Phase 3):**
   - Clean `https://github.com/<owner>/<repo>` allowlist, SSRF/redirect host validation, symlink/path-traversal rejection, commit pinning (`409` on silent update / cross-repo collision), static scanning, and `declarative_prompt_only` restriction (no Docker, no arbitrary script execution, no unrestricted access to media storage).
5. **AI Provider Gateway, Compliance & Privacy Security (Phases 4–4.1):**
   - `NullFreeAiProvider` is the unconditional default; external adapters stay `DISABLED_PENDING_COMPLIANCE` unless `AI_EXTERNAL_PROVIDERS_VERIFIED=true`.
   - Zero-cost enforcement, HTTP `402` persistent billing blocks, prompt secret redaction (`buildGovernedPrompt`, `buildSafeSkillPrompt`), confirmed-only memories, honest `outputOrigin`, and anti-spoof claim guard (`400` on `INDEPENDENTLY_VERIFIED`).
6. **Research Fetch SSRF & DNS Rebinding Hardening (Phase 4.1):**
   - Blocks loopback, RFC1918, CGNAT/`100.100.100.200`, link-local/cloud metadata, IPv6 ULA/link-local/`fd00:ec2::254`, dotted/hex IPv4-mapped `::ffff:*`, obfuscated integer/hex/octal IPs, userinfo, `\`, `\0`, encoded bypasses, and non-80/443 ports. Validates all DNS records and pins socket lookup (`performPinnedRequest`). Manual redirects (`max 3`, no HTTPS→HTTP downgrade), `512 KB` streaming cap, and `10s` timeout.
7. **Media Asset Security — AutoTube Shield (Phase 5A):**
   - **Never trusts client-declared MIME type:** `detectActualMimeType` validates binary magic bytes and cross-checks declared extension + `mediaType` (`MIME_SPOOF_DETECTED`).
   - **Strict SVG XSS/XXE Sanitizer:** Rejects `<!DOCTYPE`/`<!ENTITY`, `<script>`, `<foreignObject>`, `<iframe>`/`<object>`/`<embed>`/`<link>`/`<meta>`, `on*=` handlers, `javascript:`/`vbscript:`/`data:text/html`, CSS `expression()`, and non-fragment `href`/`url()`. Downloads set `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`, `Content-Disposition: attachment`, and `Content-Security-Policy: default-src 'none'; sandbox`.
   - **Path Traversal & Collision Defense:** Rejects `..`, `/`, `\`, `\0`; stores artifacts strictly under UUID keys (`media/<userId>/<projectId>/<mediaType>/<uuid>.<ext>`).
   - **Size & Quota Guards:** Global JSON parser remains `100 KB`; route-scoped `7 MB` limit applies solely to `/api/v1/media/assets/upload` (`<= 4 MB` audio/visual, `<= 512 KB` subtitle, `<= 8192px` image dimensions). Quota exhaustion pauses jobs (`429 STORAGE_QUOTA_EXCEEDED`).
   - **Origin, Provenance & Secret Protection:** Rejects `AI_GENERATED` on manual upload; requires SSRF-safe `sourceUrl` on `EXTERNAL_LICENSED`; redacts stored metadata (`redactMediaMetadata`); enforces owner-only asset reads/downloads/deletes (`404` + `UNAUTHORIZED_ASSET_ACCESS` Shield event).
   - **Electron Binary Preview Boundary:** `desktop:api-request-binary` accepts only `GET /api/v1/media/assets/*/content` (`<= 6 MB`) against the configured API base URL; private storage credentials never enter the renderer.
8. **Log & Error Redaction:**
   - `StructuredLogger` and `redactSensitiveData` strip passwords, bearer tokens, DB credentials, OAuth tokens, `AIza...`, `ghp_`/`github_pat_`, and `sk-`/`sk-or-`/`gsk-` API keys.
9. **Production Database Safety:**
   - SQLite (`node:sqlite`) is strictly prohibited outside explicit `NODE_ENV=development` or `NODE_ENV=test`.
