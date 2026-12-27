# TEST_REPORT.md — Executable Acceptance & Verification Log

Tests are recorded **only after execution** with exact environment, command, expected outcome, observed output, and limitations.

## 1. Execution Environment (2026-12-27, Phase 10.1 Post-Edit)
- **Host OS:** Microsoft Windows 10 (`x64`)
- **Toolchain:** Node.js `v24.21.0`, pnpm `12.14.0`, FFmpeg `9.1-essentials_build-www.gyan.dev`, FFprobe `9.1`, Electron `36.9.5`, `electron-builder 26.18.0`, Python `3.13.15` (`Pillow 13.0.0`), Hindi font `Nirmala UI` (`C:\Windows\Fonts\Nirmala.ttf`)
- **Local vs Remote Classification:** All startup policy, IPC error handling, installer, render recovery, and API tests executed locally on Windows 10 x64. **No live remote HTTPS Cloud API is deployed yet, so live owner sign-in, remote rendering, cloud firewall/WAF, code signing, and live YouTube/AI calls remain unexecuted (`BLOCKED` / `UNVERIFIED` / `REQUIRES AUTHORIZATION`).**

## 2. Post-Edit Command & Test Matrix
| Check | Scope / Environment | Outcome | Observed Evidence |
|---|---|---|---|
| `pnpm typecheck` | All 4 packages (`shared`, `api`, `worker`, `desktop` React + Electron) | **PASSED (exit 0)** | Zero TypeScript diagnostics (`task-2707`). |
| `pnpm build` | Production JS/TS/Vite/Electron build | **PASSED (exit 0)** | `dist/assets/index-NhFWCxRI.js` (`606.97 kB` / `606,971 B`, `gzip: 156.94 kB`), `index-DBrQtC83.css` (`5.52 kB`), `dist-electron` CommonJS manifest. |
| `pnpm test` (`@autotube/shared` / `api` / `worker`) | `16` test files (incl. new **`cloudConfig.test.ts`**) | **PASSED (`76/76`)** | `shared` `9/9` (`3.28s`), `api` `57/57` (`61.38s`), `worker` `10/10` (`42.48s`). |
| Bundle Secret & Localhost Scan | `apps/desktop/dist/assets/index-NhFWCxRI.js` | **PASSED (exit 0)** | `0` matches across 11 secret patterns AND **`0` occurrences of `http://127.0.0.1:4000`**. |
| Rebuilt NSIS Installer (`electron-builder`) | `release/AutoTube-AI-Setup-0.1.0-x64.exe` | **PASSED (exit 0)** | `92,919,211 B` (`88.61 MB`), `MZ` PE, `SHA-256: C011353A13252CA70C16ADAEE5739166E5F808B4197A65E57CE0E0B052C3DCCD`, `NotSigned`. |
| Packaged `AutoTubeAI.exe` Phase 10.1 Startup Test (`task-2729`) | Isolated `%TEMP%\AutoTubeAI-P101Test` + empty & stale-localhost `%TEMP%\AutoTubeAI-P101UserData` | **PASSED (exit 0)** | Install `exit 0`; empty first launch -> `exit 0`, `packaged: "true"`, `allowInsecureLocalhost: "false"`, `apiBaseUrl: ""`, `cloudApiState: "NOT_CONFIGURED"`, `errorCode: "API_NOT_CONFIGURED"`; rejected `http://127.0.0.1:4000`, `https://169.254.169.254`, `http://api.example.com` cleanly (`INVALID_CLOUD_URL`); stale saved `http://127.0.0.1:4000` + `encryptedToken` automatically reset to blank; `Uninstall AutoTubeAI.exe /S` `exit 0` (`APP_REMAINING: False`). |
| Live Remote Cloud Sign-In / Remote Rendering / Code Signing | External providers / CA cert | **`BLOCKED` / `REQUIRES AUTHORIZATION` / Unsigned** | Zero paid services or signing certs purchased. |

## 3. Verified Local FFmpeg Fixture Artifacts (Phase 6)
- **Landscape `verify-l` (`win32-x64-local`, `ORIGINAL_FIXTURE`):** `1280×720` (`eco`), `94,970` B, SHA-256 `58af441c5b23f55a93da08d5d34dfbec30c9b335d018389c0ae19b2d6bbd0680`, `h264`/`aac`/`30 fps`, `4.60s` (`0.00s` A/V drift), **12/12 FFprobe checks**, visually inspected `landscape-poster.png`.
- **Vertical `verify-v` (`win32-x64-local`, `ORIGINAL_FIXTURE`):** `720×1280` (`eco`), `57,767` B, SHA-256 `643045b427d10d69d8abbd99a181573c653403003f1718b2b029aca5eb89b01f`, `h264`/`aac`/`30 fps`, `2.50s` (`0.00s` A/V drift), **12/12 FFprobe checks**, visually inspected `vertical-poster.png`.
- **Compiled HTTP E2E Render (`p6_1_verify.cjs`, `win32-x64-local`, `ORIGINAL_FIXTURE`):** `1280×720` (`eco`), `73,581` B, SHA-256 `058a140da3c0c116e843f0a1307eb9f78cca1bc03f552a721bc307ec7506acd5`, **12/12 FFprobe checks**.
