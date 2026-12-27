# TEST_REPORT.md — Executable Acceptance & Verification Log

Tests are recorded **only after execution** with exact environment, command, expected outcome, observed output, and limitations.

## 1. Execution Environment (2026-12-27, Phase 8 Post-Edit)
- **Host OS:** Microsoft Windows 10 (`x64`)
- **Toolchain:** Node.js `v24.21.0`, pnpm `12.14.0`, FFmpeg `9.1-essentials_build-www.gyan.dev`, FFprobe `9.1`, Electron `36.9.5`, Hindi font `Nirmala UI` (`C:\Windows\Fonts\Nirmala.ttf`)
- **Mocked / Local vs Remote Classification:** All Phase 7–8 runs used local storage (`SQLite`, `LocalTempArtifactStorage`) and mocked Google OAuth / YouTube Data API v3 / YouTube Analytics API v2 / GitHub / OpenRouter HTTP transports (`phase8AnalyticsAndCredentials.test.ts`, `phase7_1CompliancePrivacy.test.ts`, `phase7YoutubePublishing.test.ts`, `youtubeOAuth.test.ts`, `worker.test.ts`). **Zero real videos were uploaded and zero live external credential probes were executed.**

## 2. Post-Edit Command & Test Matrix
| Check | Scope / Environment | Outcome | Observed Evidence |
|---|---|---|---|
| `pnpm typecheck` | All 4 packages (`shared`, `api`, `worker`, `desktop` React + Electron) | **PASSED (exit 0)** | Zero TypeScript diagnostics after final edit (`task-2378`). |
| `pnpm build` | Production JS/TS/Vite/Electron build | **PASSED (exit 0)** | `dist/assets/index-B4SqMCCB.js` (`560.62 kB`, `gzip: 147.60 kB`), `index-DBrQtC83.css` (`5.52 kB`), `dist-electron` CommonJS manifest. |
| `pnpm test` (`@autotube/shared`) | `src/shared.test.ts` | **PASSED (`3/3`, `3.27s`)** | State machine & redaction unit assertions passed. |
| `pnpm test` (`@autotube/api`) | 11 files (`api.test.ts`, `youtubeOAuth.test.ts`, `phase3BrainSkills.test.ts`, `phase4ContentEngine.test.ts`, `phase4_1Hardening.test.ts`, `phase5AMedia.test.ts`, `phase6RendersApi.test.ts`, `phase6_1CloudReadiness.test.ts`, `phase7YoutubePublishing.test.ts`, `phase7_1CompliancePrivacy.test.ts`, **`phase8AnalyticsAndCredentials.test.ts`**) | **PASSED (`51/51`, `36.62s`)** | Includes 8 new Phase 8 tests: missing `yt-analytics.readonly` block, mocked `reports.query` + `videos.list` + retention sync with honest `null` impressions/CTR + idempotent dedup + deterministic insights (`>= 3` sample) + Channel Brain confirm + analytics data deletion, HTTP `429` pause + `< 3` video `insufficient_sample`, allowlisted URL manifest validation, owner auth + infrastructure secret `403` + `PAID`/`UNKNOWN` `403`, `v2:k1:` AES-256-GCM encryption + zero plaintext in GET/logs + JSON upload validation/rejections + `409` concurrency + disconnect/delete, GitHub/OpenRouter mocked health probes + compliance gate + `EXPIRED` detection + vault key rotation (`k2`), and ₹0 automatic failover + safe `409` pause + dependency map. |
| `pnpm test` (`@autotube/worker`) | 2 files (`worker.test.ts`, `phase6Rendering.test.ts`) | **PASSED (`10/10`, `24.90s`)** | Includes Landscape `16:9` & Vertical `9:16` Hindi renders, checksum/upload-interruption recovery, and `runWorkerCycle` upload-lease claim + `/process` (**64/64 total Vitest tests passed** across `14` files). |
| Electron & Worker Smoke (`e2e-smoke.cjs`) | Live API + `worker --once` + Electron `36.9.5` | **PASSED (exit 0)** | `API_HEALTH: ok (sqlite-dev)`, `WORKER_EXIT: 0`, `ELECTRON_EXIT: 0` (`hasBridge: true`, `rootLength: 35`, `health.ok: true`). |
| Desktop Bundle Secret Scan | `apps/desktop/dist/assets/index-B4SqMCCB.js` | **PASSED (exit 0)** | `0` matches for all 10 patterns: `GOCSPX-`, `AIzaSy`, `sk-or-v1-`, `sb_secret_`, `K00`, `refresh_token`, `resumableSessionUri`, `SESSION_ENCRYPTION_KEY`, `approvalTokenHash`, `encryptedPayload`. |
| Live Google OAuth / YouTube Analytics / Upload / External AI | Real external provider calls | **`REQUIRES AUTHORIZATION` / `BLOCKED`** | `GOOGLE_CLIENT_*` unset, `YOUTUBE_LIVE_PUBLISHING_ENABLED=false`, `AI_EXTERNAL_PROVIDERS_VERIFIED=false`. |

## 3. Verified Local FFmpeg Fixture Artifacts (Phase 6)
- **Landscape `verify-l` (`win32-x64-local`, `ORIGINAL_FIXTURE`):** `1280×720` (`eco`), `94,970` B, SHA-256 `58af441c5b23f55a93da08d5d34dfbec30c9b335d018389c0ae19b2d6bbd0680`, `h264`/`aac`/`30 fps`, `4.60s` (`0.00s` A/V drift), **12/12 FFprobe checks**, visually inspected `landscape-poster.png`.
- **Vertical `verify-v` (`win32-x64-local`, `ORIGINAL_FIXTURE`):** `720×1280` (`eco`), `57,767` B, SHA-256 `643045b427d10d69d8abbd99a181573c653403003f1718b2b029aca5eb89b01f`, `h264`/`aac`/`30 fps`, `2.50s` (`0.00s` A/V drift), **12/12 FFprobe checks**, visually inspected `vertical-poster.png`.
- **Compiled HTTP E2E Render (`p6_1_verify.cjs`, `win32-x64-local`, `ORIGINAL_FIXTURE`):** `1280×720` (`eco`), `73,581` B, SHA-256 `058a140da3c0c116e843f0a1307eb9f78cca1bc03f552a721bc307ec7506acd5`, **12/12 FFprobe checks**.
