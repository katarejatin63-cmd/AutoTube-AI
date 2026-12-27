# TEST_REPORT.md — Executable Acceptance & Verification Log

Tests are recorded **only after execution** with exact environment, command, expected outcome, observed output, and limitations.

## 1. Execution Environment (2026-12-27, Phase 9 Post-Edit)
- **Host OS:** Microsoft Windows 10 (`x64`)
- **Toolchain:** Node.js `v24.21.0`, pnpm `12.14.0`, FFmpeg `9.1-essentials_build-www.gyan.dev`, FFprobe `9.1`, Electron `36.9.5`, Hindi font `Nirmala UI` (`C:\Windows\Fonts\Nirmala.ttf`)
- **Mocked / Local vs Remote Classification:** All Phase 7–9 runs used local storage (`SQLite`, `LocalTempArtifactStorage`) and mocked external HTTP transports. **Zero cloud firewall/WAF rules were configured externally, zero penetration tests were performed, and zero real videos were uploaded.**

## 2. Post-Edit Command & Test Matrix
| Check | Scope / Environment | Outcome | Observed Evidence |
|---|---|---|---|
| `pnpm typecheck` | All 4 packages (`shared`, `api`, `worker`, `desktop` React + Electron) | **PASSED (exit 0)** | Zero TypeScript diagnostics after final edit (`task-2524`). |
| `pnpm build` | Production JS/TS/Vite/Electron build | **PASSED (exit 0)** | `dist/assets/index-CBt8Vovj.js` (`585.94 kB` / `585,936 B`, `gzip: 152.01 kB`), `index-DBrQtC83.css` (`5.52 kB`), `dist-electron` CommonJS manifest. |
| `pnpm test` (`@autotube/shared`) | `src/shared.test.ts` | **PASSED (`3/3`, `1.76s`)** | State machine & redaction unit assertions passed. |
| `pnpm test` (`@autotube/api`) | 12 files (`api.test.ts`, `youtubeOAuth.test.ts`, `phase3BrainSkills.test.ts`, `phase4ContentEngine.test.ts`, `phase4_1Hardening.test.ts`, `phase5AMedia.test.ts`, `phase6RendersApi.test.ts`, `phase6_1CloudReadiness.test.ts`, `phase7YoutubePublishing.test.ts`, `phase7_1CompliancePrivacy.test.ts`, `phase8AnalyticsAndCredentials.test.ts`, **`phase9ShieldSecurity.test.ts`**) | **PASSED (`57/57`, `25.87s`)** | Includes 6 new Phase 9 security suites: centralized permission matrix boundaries, bootstrap takeover block + session revocation + repeated-login threat alert evaluation, scoped Credential Vault caller isolation (`403 CREDENTIAL_ACCESS_DENIED` + `credential_access_audit`) + AES-256-GCM ciphertext tampering check, `NetworkProtection` `TRACE` block (`405`) + CORS origin tracking + IP blocklist (`403`) + honest `UNVERIFIED` cloud layers, deterministic prompt-injection scanning on research inputs, and atomic Emergency Mode (`423` locks across uploads/credentials/skills/worker leases/scheduler + Autopilot pause + exact recovery phrase + forged worker `403`). |
| `pnpm test` (`@autotube/worker`) | 2 files (`worker.test.ts`, `phase6Rendering.test.ts`) | **PASSED (`10/10`, `18.16s`)** | Includes Landscape `16:9` & Vertical `9:16` Hindi renders, checksum/upload-interruption recovery, and `runWorkerCycle` upload-lease claim + `/process` (**70/70 total Vitest tests passed** across `15` files). |
| Electron & Worker Smoke (`e2e-smoke.cjs`) | Live API + `worker --once` + Electron `36.9.5` | **PASSED (exit 0)** | `API_HEALTH: ok (sqlite-dev)`, `WORKER_EXIT: 0`, `ELECTRON_EXIT: 0` (`hasBridge: true`, `rootLength: 35`, `health.ok: true`). |
| Desktop Bundle Secret Scan | `apps/desktop/dist/assets/index-CBt8Vovj.js` | **PASSED (exit 0)** | `0` matches across all 11 patterns: `GOCSPX-`, `AIzaSy`, `sk-or-v1-`, `sb_secret_`, `K00`, `refresh_token`, `resumableSessionUri`, `SESSION_ENCRYPTION_KEY`, `approvalTokenHash`, `encryptedPayload`, `tokenHash`. |
| Cloud Network Firewall / Edge WAF / Live Pen-Test / Live OAuth | External cloud / live third parties | **`UNVERIFIED` / `REQUIRES AUTHORIZATION`** | Not executed locally; no cloud deployment or paid WAF provisioned. |

## 3. Verified Local FFmpeg Fixture Artifacts (Phase 6)
- **Landscape `verify-l` (`win32-x64-local`, `ORIGINAL_FIXTURE`):** `1280×720` (`eco`), `94,970` B, SHA-256 `58af441c5b23f55a93da08d5d34dfbec30c9b335d018389c0ae19b2d6bbd0680`, `h264`/`aac`/`30 fps`, `4.60s` (`0.00s` A/V drift), **12/12 FFprobe checks**, visually inspected `landscape-poster.png`.
- **Vertical `verify-v` (`win32-x64-local`, `ORIGINAL_FIXTURE`):** `720×1280` (`eco`), `57,767` B, SHA-256 `643045b427d10d69d8abbd99a181573c653403003f1718b2b029aca5eb89b01f`, `h264`/`aac`/`30 fps`, `2.50s` (`0.00s` A/V drift), **12/12 FFprobe checks**, visually inspected `vertical-poster.png`.
- **Compiled HTTP E2E Render (`p6_1_verify.cjs`, `win32-x64-local`, `ORIGINAL_FIXTURE`):** `1280×720` (`eco`), `73,581` B, SHA-256 `058a140da3c0c116e843f0a1307eb9f78cca1bc03f552a721bc307ec7506acd5`, **12/12 FFprobe checks**.
