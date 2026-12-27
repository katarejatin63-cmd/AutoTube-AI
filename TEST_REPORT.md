# TEST_REPORT.md — Executable Acceptance & Verification Log

Tests are recorded **only after execution** with exact environment, command, expected outcome, observed output, and limitations.

## 1. Execution Environment (2026-12-27, Phase 10 Post-Edit)
- **Host OS:** Microsoft Windows 10 (`x64`)
- **Toolchain:** Node.js `v24.21.0`, pnpm `12.14.0`, FFmpeg `9.1-essentials_build-www.gyan.dev`, FFprobe `9.1`, Electron `36.9.5`, `electron-builder 26.18.0`, Python `3.13.15` (`Pillow 13.0.0`), Hindi font `Nirmala UI` (`C:\Windows\Fonts\Nirmala.ttf`)
- **Local vs Remote Classification:** All installer, branding, lifecycle, render recovery, and API tests executed locally on Windows 10 x64. **Live remote cloud deployment, cloud firewall/WAF, code signing, and live YouTube/AI calls remain unexecuted (`UNVERIFIED` / `BLOCKED` / `REQUIRES AUTHORIZATION`).**

## 2. Post-Edit Command & Test Matrix
| Check | Scope / Environment | Outcome | Observed Evidence |
|---|---|---|---|
| `pnpm typecheck` | All 4 packages (`shared`, `api`, `worker`, `desktop` React + Electron) | **PASSED (exit 0)** | Zero TypeScript diagnostics (`task-2610`). |
| `pnpm build` | Production JS/TS/Vite/Electron build | **PASSED (exit 0)** | `dist/assets/index-1AB8PFh7.js` (`592.78 kB` / `592,775 B`, `gzip: 153.91 kB`), `index-DBrQtC83.css` (`5.52 kB`), `dist-electron` CommonJS manifest. |
| `pnpm test` (`@autotube/shared` / `api` / `worker`) | `15` test files (incl. render recovery, lease expiry, upload interruption, Phase 9 Shield) | **PASSED (`70/70`)** | `shared` `3/3` (`3.33s`), `api` `57/57` (`35.16s`), `worker` `10/10` (`22.45s`). |
| Brand Assets & Visual Inspection | `apps/desktop/assets/branding/*` | **PASSED** | Visually inspected `logo.png` (`512×512`), `splash.png` (`640×360`), `installerHeader.bmp` (`150×57`), `installerSidebar.bmp` (`164×314`); verified 7-frame RGBA `icon.ico` (`16, 24, 32, 48, 64, 128, 256`, `116,077 B`). |
| Desktop Bundle Secret Scan | `apps/desktop/dist/assets/index-1AB8PFh7.js` | **PASSED (exit 0)** | `0` matches across 11 patterns (`GOCSPX-`, `AIzaSy`, `sk-or-v1-`, `sb_secret_`, `K00`, `refresh_token`, `resumableSessionUri`, `SESSION_ENCRYPTION_KEY`, `approvalTokenHash`, `encryptedPayload`, `tokenHash`). |
| NSIS Installer Build (`electron-builder`) | `release/AutoTube-AI-Setup-0.1.0-x64.exe` | **PASSED (exit 0)** | `92,913,065 B` (`88.61 MB`), `MZ` PE, `SHA-256: EC6932B1CE54F23EB201D8C3B79C765C7A966ACF4CDD15E5E190E9C4BC07E979`, `NotSigned`, `app.asar` `1,158,327 B` (`HAS_ENV: False`, `HAS_MAP: False`). |
| Isolated Windows Install -> Launch -> Upgrade -> Uninstall | Temp dir `%TEMP%\AutoTubeAI-P10Test` + `%TEMP%\AutoTubeAI-P10UserData` + temp Cloud API `:4099` | **PASSED (exit 0)** | Install `exit 0`; Start Menu & Desktop shortcuts `True`; Uninstall registry `0.1.0` `True`; launched `AutoTubeAI.exe` (`exit 0`, `packaged: "true"`, `hasBridge: true`, `appId: "com.autotubeai.desktop"`, `signingStatus: "unsigned"`, `health.ok: true`); in-place upgrade reinstall `exit 0` with settings preserved; `Uninstall AutoTubeAI.exe /S` `exit 0` removed app exe, shortcuts & registry while preserving `desktop-state.json`. |
| Cloud Deployment / Live OAuth / Code Signing | External providers / CA cert | **`BLOCKED` / `REQUIRES AUTHORIZATION` / Unsigned** | Zero paid services or signing certs purchased. |

## 3. Verified Local FFmpeg Fixture Artifacts (Phase 6)
- **Landscape `verify-l` (`win32-x64-local`, `ORIGINAL_FIXTURE`):** `1280×720` (`eco`), `94,970` B, SHA-256 `58af441c5b23f55a93da08d5d34dfbec30c9b335d018389c0ae19b2d6bbd0680`, `h264`/`aac`/`30 fps`, `4.60s` (`0.00s` A/V drift), **12/12 FFprobe checks**, visually inspected `landscape-poster.png`.
- **Vertical `verify-v` (`win32-x64-local`, `ORIGINAL_FIXTURE`):** `720×1280` (`eco`), `57,767` B, SHA-256 `643045b427d10d69d8abbd99a181573c653403003f1718b2b029aca5eb89b01f`, `h264`/`aac`/`30 fps`, `2.50s` (`0.00s` A/V drift), **12/12 FFprobe checks**, visually inspected `vertical-poster.png`.
- **Compiled HTTP E2E Render (`p6_1_verify.cjs`, `win32-x64-local`, `ORIGINAL_FIXTURE`):** `1280×720` (`eco`), `73,581` B, SHA-256 `058a140da3c0c116e843f0a1307eb9f78cca1bc03f552a721bc307ec7506acd5`, **12/12 FFprobe checks**.
