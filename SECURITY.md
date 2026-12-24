# SECURITY.md — Permission Model & Security Implementation

## Core Principles
1. **Least Privilege:** Every action requires explicit authenticated owner scope or explicitly authorized worker token scope.
2. **Secret Isolation:**
   - Passwords hashed with Node `crypto.scryptSync` + per-user 16-byte salt + `crypto.timingSafeEqual`.
   - Session tokens are random 256-bit secrets; only SHA-256 hashes are persisted in `sessions`.
   - OAuth refresh tokens (Phase 2+) encrypted with AES-256-GCM (`TOKEN_ENCRYPTION_KEY`) before DB write.
   - Structured logger automatically redacts `authorization`, `cookie`, `password`, `token`, `secret`, `refresh_token`, `api_key`.
3. **Untrusted Content Boundary:**
   - External websites, GitHub `SKILL.md` repos, research documents, and LLM outputs are untrusted data.
   - Skills run in `declarative_only` mode in V1 until verified sandbox isolation is available; no arbitrary third-party JS/Python execution inside the API process.
4. **Input Validation & Size Limits:**
   - Strict `zod` schemas on every API endpoint.
   - `100kb` JSON body cap on API endpoints; strict CORS allowlist; `helmet` security headers.
5. **Electron Hardening:**
   - `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` on renderer `BrowserWindow`, preload exposes only minimal typed IPC bridge (no raw Node/FS/env access in renderer).
