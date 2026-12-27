# DESKTOP_APPLICATION.md — AutoTube AI Windows Control Centre

## 1. Role & Architecture
- **Product:** AutoTube AI (`com.autotubeai.desktop`)
- **Tagline:** Autonomous YouTube Intelligence & Video Production
- **Runtime:** Electron `36.9.5` + Chromium + React `19` + Vite `6.4.6` (`win32 / x64`).
- **Cloud-Only Execution:** The desktop application is strictly a **control interface**. It never spawns a local production API backend, runs FFmpeg locally as a fallback, or executes AI inference directly.

## 2. Main Navigation (All Implemented Views Preserved)
1. Overview
2. Connected Channels
3. Channel Brain
4. AI Content Studio
5. Media Studio (`P5A`)
6. Video Studio (`P6`)
7. Video Library (`P6–7`)
8. Publishing Calendar (`P7`)
9. Automation Control
10. Analytics (`P8`)
11. Integrations & Credentials (`P8`)
12. AI Skills Manager
13. AutoTube Shield (`P9`)
14. Privacy & Terms (`P7.1`)
15. Settings, About & Updates (`P10`)

## 3. Window Lifecycle, Onboarding & User Data
- **Single-Instance Lock:** `app.requestSingleInstanceLock()` prevents duplicate application windows and focuses the existing window on repeat launch.
- **Window State Restoration:** Persists `width`, `height`, `x`, `y`, and `isMaximized` in `%APPDATA%\AutoTube AI\window-state.json` (clamped safely to visible displays).
- **Branded Splash Screen:** Displays `splash.png` (`640×360`) on startup and closes once the main window is ready to show (skipped in automated smoke mode).
- **First-Launch Onboarding & Startup Reliability (`AuthGate.tsx` — Phase 10.1):**
  - Production **never** defaults to `http://127.0.0.1:4000`. Configuration priority: (1) valid saved `desktop-state.json` `apiBaseUrl` (re-validated against production HTTPS policy), (2) valid `AUTOTUBE_API_URL` deployment env var, (3) blank unconfigured state (`CLOUD API NOT CONFIGURED`).
  - Displays 4 live connectivity indicators directly from `/api/health` (`CLOUD API`, `DATABASE`, `WORKER`, `SCHEDULER`), plus `API Version` and `Last Successful Verification`.
  - Requires explicit **Hostname Change Confirmation** before switching API hosts and clears old session tokens automatically.
  - Disables Sign In / Bootstrap whenever endpoint is missing, unverified, unhealthy, TLS-invalid, or pending edit; preserves email and clears password after any unsuccessful login attempt.
  - Never surfaces raw Electron IPC exceptions (`Error invoking remote method`); returns structured error codes (`API_NOT_CONFIGURED`, `INVALID_CLOUD_URL`, `API_UNAVAILABLE`, `API_TIMEOUT`, `TLS_VALIDATION_FAILED`, `DNS_RESOLUTION_FAILED`, `API_UNAUTHORIZED`, `API_FORBIDDEN`, `API_SERVER_ERROR`, `API_INVALID_RESPONSE`).
- **Persistent Data Separation (`%APPDATA%\AutoTube AI\`):**
  - `desktop-state.json` — Cloud API URL, DPAPI-encrypted session token (`safeStorage`), onboarding flag.
  - `window-state.json` — Window geometry and display placement.
  - Preserved across upgrades and **never** deleted during standard uninstallation (`deleteAppDataOnUninstall: false`). Cloud-hosted records are untouched by local uninstall.

## 4. Electron Security Hardening
- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
- `setWindowOpenHandler(() => ({ action: 'deny' }))` and strict `will-navigate`.
- External OAuth restricted to `https://accounts.google.com`.
- External documentation/policy links restricted to `ALLOWLISTED_OFFICIAL_HOSTS` (`https:` only, no userinfo).
- Binary preview IPC restricted to `/api/v1/media/assets/*/content` (`<= 25 MB` cap).
- Windows `AppUserModelId`: `com.autotubeai.desktop`.
