# KNOWN_ISSUES.md — Reproducible Blockers & Limitations

1. **Live Remote Cloud Infrastructure Unprovisioned (`BLOCKED` / `UNVERIFIED` — Phase 6.1):**
   - No Git remote (`git remote -v` empty), `.env`, `DATABASE_URL`, `AUTOTUBE_API_URL`, `WORKER_SHARED_SECRET`, `SCHEDULER_SHARED_SECRET`, `GITHUB_DISPATCH_TOKEN`, `SUPABASE_*`, or `B2_*` secrets are provisioned in this workspace, and `gh` / `wrangler` CLIs are not installed.
   - Consequently, **remote GitHub Actions `ubuntu-latest` FFmpeg execution**, **live PostgreSQL (`001`–`007`)**, **live Cloudflare Cron dispatch**, and **live Supabase Storage / Backblaze B2 object transfers** remain **`UNVERIFIED / BLOCKED`** until external free accounts are provisioned by the owner.
2. **Untracked `package-lock.json` (`299` bytes, `2026-12-25 16:10:12`):**
   - Minimal `"lockfileVersion": 3` stub with empty `"packages": {"": ...}` generated outside this repository's `pnpm` (`pnpm-lock.yaml`, `node-linker=hoisted`) workflow. Kept untracked and excluded from git commits to preserve user-space safety; can be safely deleted by the owner.
3. **Live AI TTS, Image Generation, ASR & LLM Inference (`BLOCKED`):**
   - `NullFreeAiProvider`, `NullVoiceProvider`, `NullVisualProvider`, and `NullSubtitleProvider` (ASR) remain safe `BLOCKED` defaults under the INR 0 compliance policy. All renders used `ORIGINAL_FIXTURE` synthetic media, NOT AI-generated speech or imagery.
4. **STANDARD 1080p Storage & Render Free RAM Limits:**
   - Supabase Free caps single files at `50 MB` (`eco` `<= 45 MB` fits; `standard` `> 50 MB` requires Backblaze B2 private buckets or Phase 7 direct upload).
   - Base64 JSON `/upload-output` (`65 MB` route cap) works for `eco` (`<= 45 MB`), while large `1080p` (`> 65–100 MB`) renders should migrate to direct presigned B2/streaming uploads before heavy production use on Render Free (`512 MB` RAM).
5. **Local Electron Preview Size Cap (`25 MB`):**
   - `desktop:api-request-binary` caps in-app preview buffering at `25 MB` to protect Electron memory.
6. **Live Google OAuth 2.0, Live YouTube Uploading, Semantic Embeddings & Executable Skills:**
   - `GOOGLE_CLIENT_ID`/`SECRET`/`REDIRECT_URI` remain unconfigured (`REQUIRES AUTHORIZATION`) and `YOUTUBE_LIVE_PUBLISHING_ENABLED=false` by default, keeping live YouTube uploading and publication scheduling disabled until credentials + persistent consent + Google OAuth verification are configured. Apps in Google Testing mode expire refresh tokens after 7 days (`REAUTHORIZATION_REQUIRED`, automatically pausing Autopilot/automation).
   - Direct `playlistItems.insert` assignment is safely deferred (stored as `playlistDeferredNote`) because `youtube.upload` scope excludes playlist write permissions.
   - Deleting local records or revoking OAuth in AutoTube AI does not delete videos already uploaded/published inside Google LLC / YouTube systems; those must be removed directly in YouTube Studio.
   - **V1 Single-Owner Restriction:** Multi-user/SaaS YouTube uploading cannot reuse V1's single-owner personal OAuth authorization model without separate legal entity review & Google OAuth verification.
   - `SemanticEmbeddingAdapter` remains `NOT_CONFIGURED`; executable third-party GitHub skills remain blocked (`disabled_executable`).
7. **YouTube Analytics Impressions / CTR & Live Credential Probes (`BLOCKED` / `REQUIRES AUTHORIZATION` — Phase 8):**
   - Targeted YouTube Analytics API v2 `reports.query` requests do not reliably return `impressions` or `impressionCtr`; those require separate **YouTube Reporting API** bulk reach jobs (not yet provisioned). AutoTube AI stores and displays them honestly as `null` (`Unavailable (API)`).
   - Because live Google OAuth (`yt-analytics.readonly`), GitHub PAT, OpenRouter, and Gemini API keys are unconfigured/gated (`AI_EXTERNAL_PROVIDERS_VERIFIED=false`), Phase 8 analytics sync and provider health probes are verified against mocked transports only.
   - `rotateAllVaultKeys` keeps the old key in the in-memory `fallbackKeyring` only for the running process; operators must update `TOKEN_ENCRYPTION_KEY` in their cloud deployment secret manager before restarting the API.
8. **Cloud Network Firewall, Edge WAF, Penetration Testing & Single-Process Rate Limits (Phase 9):**
   - Cloud L3/L4 firewalls, Render/Cloudflare Edge WAF rules, live HTTPS TLS termination, and database backup/recovery drills remain **`UNVERIFIED`** because no remote cloud deployment exists yet.
   - Express in-memory rate limiters and runtime block counters reset on API restart; multi-instance deployments require shared edge/Redis rate-limit storage.
   - Threat monitoring and prompt-injection detection use **deterministic rules only** (NOT AI/ML anomaly detection); novel obfuscated injections or volumetric DDoS require external cloud-edge protection and independent backend policy enforcement.
   - Automated tests verify implemented controls but do **not** constitute third-party penetration testing or formal security certification.
9. **Unsigned Windows Installer & Unprovisioned Live Cloud E2E (Phase 10):**
   - `AutoTube-AI-Setup-0.1.0-x64.exe` is **unsigned** (INR 0 budget — no EV/OV code-signing certificate purchased). Windows SmartScreen / Defender may display an unknown-publisher notice on downloaded copies.
   - `publish: null` disables unverified automatic self-updates; upgrades use manual verified GitHub Releases installers with SHA-256 verification.
   - Actual project version is `0.1.0` (not `1.0.0`), so the installer filename accurately reflects `AutoTube-AI-Setup-0.1.0-x64.exe`.
   - Live remote cloud E2E (PostgreSQL, Render, GitHub Actions, Cloudflare Cron, Supabase/B2) remains **`BLOCKED` / `UNVERIFIED`** because no remote accounts or secrets exist in this workspace.
10. **Phase 10.1 Startup Fix Root Cause & Remaining Live Sign-In Dependency:**
   - **Original Failure:** Installed `AutoTubeAI.exe` defaulted to `http://127.0.0.1:4000` (hardcoded in `electron/main.ts`, `apiClient.ts`, `App.tsx`, and `AuthGate.tsx` placeholder) and surfaced raw `Error invoking remote method 'desktop:api-request'` / `net::ERR_CONNECTION_REFUSED`. **Fixed in Phase 10.1.**
   - **Remaining Dependency:** Live owner sign-in in the installed Windows app remains **`BLOCKED`** until an actual HTTPS AutoTube Cloud API is deployed and configured in First-Launch Cloud Setup.
11. **Phase 10.2 Cloudflare Workers Deployment & Runtime Caveats (`BLOCKED` / `UNVERIFIED`):**
   - **Unprovisioned External Infrastructure:** No Cloudflare login/API token, `HYPERDRIVE` UUID, remote PostgreSQL `DATABASE_URL` (`001`–`011`), or `wrangler secret put` values exist in this workspace. Zero Workers have been deployed and no live `workers.dev` URL exists yet.
   - **Cloudflare R2 Disabled:** Official Cloudflare pricing requires payment-method / subscription checkout for R2 usage-based overages; R2 remains disabled under the INR 0 budget.
   - **Node.js Socket Imports in `researchEngine.ts`:** The bundled API Worker contains `node:dns/promises`, `node:http`, `node:https`, and `node:net` imported by `research/researchEngine.ts` for DNS-pinned SSRF protection. While `wrangler@4.177.0` bundles cleanly with `nodejs_compat`, live `workerd` runtime behavior of DNS-pinned outbound research fetches remains **`UNVERIFIED`** until tested on a deployed Worker.
   - **Isolate-Local Rate Limiters & `10 ms` CPU Budget:** Express in-memory rate limiters persist only inside a warm isolate and reset on cold starts/evictions. Real production request latency and `10 ms` active CPU headroom must be measured against live Cloudflare telemetry after deployment.
   - **`workers/cloudflare-api` Outside `pnpm-workspace.yaml`:** Wrangler is run via `pnpm dlx wrangler@4.177.0 deploy --dry-run --env=""` inside `workers/cloudflare-api/`; bare npm dependencies are cleanly encapsulated inside `packages/api/src/cloudflareAdapter.ts`.
