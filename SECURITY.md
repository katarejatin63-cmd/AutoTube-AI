# SECURITY.md — Permission Model & Security Implementation

## Core Principles
1. **Controlled First-Owner Provisioning & Session Protection:** `OWNER_BOOTSTRAP_SECRET` (`crypto.timingSafeEqual`, atomic DB lock), 256-bit SHA-256 hashed bearer sessions.
2. **Separated Machine Credentials:** Worker routes (`/api/v1/workers/*`) require `X-Worker-Token` + lease ownership checks (`403 LEASE_OWNERSHIP_MISMATCH`); scheduler routes require `X-Scheduler-Token`.
3. **Google OAuth 2.0 & Token Vault Security:** Server-only OAuth credentials, single-use `oauth_states`, AES-256-GCM vault, Electron external OAuth restricted to `https://accounts.google.com`.
4. **GitHub AI Skill Security (Phase 3):** Clean GitHub URL allowlist, SSRF/redirect checks, commit pinning, static scan, declarative-only execution (no Docker, no arbitrary script execution, no media storage access).
5. **AI Gateway, Compliance & Research SSRF Security (Phases 4–4.1):** `NullFreeAiProvider` unconditional default; prompt secret redaction; DNS-pinned SSRF/metadata/IPv6-mapped defenses; anti-spoof claim guard (`400` on `INDEPENDENTLY_VERIFIED`).
6. **Media Asset Security (Phase 5A):** Binary magic-byte sniffing, extension cross-checks, strict SVG XSS/XXE sanitizer (`attachment` + sandbox CSP on download), UUID storage keys, `AI_GENERATED` upload block, metadata redaction, owner-only access (`404`).
7. **Cloud FFmpeg Rendering Security — AutoTube Shield (Phase 6):**
   - **Zero Shell / Command Injection:** `executeFfmpegArgs` and `executeFfprobeArgs` use `execFile` with `shell: false`, strict argument arrays, and null-byte rejection.
   - **Zero Filter Injection:** Clients cannot submit raw FFmpeg filter expressions, file paths, or URLs. `onScreenText` and channel watermarks are written to isolated temp text files and referenced via `textfile=...:expansion=none`.
   - **Isolated Workspace & Symlink Defense:** `createJobWorkspace` confines every job to `os.tmpdir()/autotube-render-<jobId>-*`, validates filenames against `^[a-zA-Z0-9._-]+$`, rejects `..` path traversal, verifies `lstat().isSymbolicLink() === false`, and cleans up in `finally`.
   - **Scoped Worker Asset Access:** `GET /api/v1/workers/render-jobs/:id/assets/:assetId` requires active lease ownership AND verifies `assetId` is declared inside `job.inputAssetIds` (`403 ASSET_NOT_IN_MANIFEST`); zero private storage credentials leave the API.
   - **Output Integrity & QA Gate:** `/upload-output` verifies SHA-256 checksum + MP4 `ftyp` / PNG magic bytes + `maxOutputBytes`; `/complete` refuses `READY` without `ffprobeReport.passed === true` and matching stored asset SHA-256 (`400 QA_VALIDATION_REQUIRED`).
   - **Electron Preview Boundary:** `desktop:api-request-binary` restricts binary fetches strictly to `GET /api/v1/media/assets/*/content` (`<= 25 MB` safe cap).
8. **Log & Error Redaction + Production DB Safety:** Recursive secret redaction across logs/history; SQLite strictly prohibited outside explicit `development`/`test`.
