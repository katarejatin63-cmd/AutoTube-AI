# WINDOWS_INSTALLER.md — Non-Portable NSIS Windows x64 Installer

## 1. Distribution Policy
- **Primary Deliverable:** Standard non-portable **NSIS Windows x64 setup wizard** (`release/AutoTube-AI-Setup-0.1.0-x64.exe`).
- **Strictly Prohibited:** Portable `.exe`, portable `.zip`, or unpacked folder distributions. `electron-builder.json` configures `win.target` strictly as `[{ "target": "nsis", "arch": ["x64"] }]`.
- **Excluded From Git:** `release/` is ignored in `.gitignore`.

## 2. Build Configuration (`apps/desktop/electron-builder.json`)
- **App ID:** `com.autotubeai.desktop`
- **Product Name:** `AutoTube AI`
- **Executable Name:** `AutoTubeAI.exe`
- **Version:** `0.1.0` (matches actual `package.json` version)
- **Publisher / Copyright:** `katarejatin63-cmd` (no fabricated corporate entity)
- **Install Mode:** Standard per-user wizard (`oneClick: false`, `perMachine: false`, `allowElevation: false`) — installs to `%LOCALAPPDATA%\Programs\AutoTube AI` by default **without requiring Administrator privileges**.
- **Included Files:** `dist/**/*`, `dist-electron/**/*`, `assets/branding/{logo.png,logo.svg,splash.png,icon.ico}`, `package.json` (zero `.map` files, zero `.env*`, zero test fixtures, zero `node_modules`).
- **Branding:** Custom `icon.ico` (7 sizes `16–256`), `installerHeader.bmp` (`150×57`), `installerSidebar.bmp` (`164×314`), matching uninstaller icon and `AutoTube AI` Add/Remove Programs entry.

## 3. Build Commands
```powershell
pnpm --filter @autotube/desktop build
pnpm --filter @autotube/desktop exec electron-builder --win nsis --x64 --config electron-builder.json
```
*(Or combined: `pnpm --filter @autotube/desktop dist:win`.)*

## 4. Installation, Upgrade & Uninstallation
- **Supported OS:** Windows 10 / Windows 11 (`x64`).
- **Install:** Run `AutoTube-AI-Setup-0.1.0-x64.exe`, review Welcome screen, optionally customize install directory, keep Start Menu and Desktop shortcut selections, click Install, optionally launch AutoTube AI on finish.
- **First-Launch Behavior (Phase 10.1):** Starts cleanly in **`CLOUD API NOT CONFIGURED`** state with Sign In disabled — zero `127.0.0.1:4000` connection attempts or `net::ERR_CONNECTION_REFUSED` errors. Enter your deployed HTTPS API URL (e.g., `https://api.example.com`) and verify `/api/health` without rebuilding the installer.
- **Upgrade:** Running a newer `AutoTube-AI-Setup-<ver>-x64.exe` over an existing installation updates binaries in `%LOCALAPPDATA%\Programs\AutoTube AI` while preserving `%APPDATA%\AutoTube AI\` settings and DPAPI-encrypted session metadata.
- **Uninstall:** Standard Windows **Installed Apps / Control Panel -> AutoTube AI -> Uninstall** (or `Uninstall AutoTubeAI.exe` inside the install folder, registered with `/currentuser`). Removes program binaries, Start Menu & Desktop shortcuts, and Uninstall registry entry cleanly; preserves `%APPDATA%\AutoTube AI\` and never deletes cloud-hosted data.
- **PE Metadata Note:** Installer VersionInfo reports `Product=AutoTube AI`, `Version=0.1.0`, `Desc=Autonomous YouTube Intelligence & Video Production`. Inner Electron binary `AutoTubeAI.exe` reports `Product=AutoTube AI`, `Version=0.1.0.0`, `Copyright=Copyright © 2026 katarejatin63-cmd`, and retains upstream Electron `CompanyName=GitHub, Inc.` unless patched during a future signed release pipeline.

## 5. Code Signing Status (INR 0 Budget)
- **Status:** **UNSIGNED** (`forceCodeSigning: false`). No EV/OV code-signing certificate was purchased under the ₹0 spending limit.
- Windows Defender / SmartScreen may display an *"Unknown publisher"* informational prompt on downloaded unsigned builds. Never disable SmartScreen or Defender. To sign future official releases, supply `WIN_CSC_LINK` / `WIN_CSC_KEY_PASSWORD` via a legitimate certificate authority in CI.
