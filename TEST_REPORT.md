# TEST_REPORT.md — Executable Acceptance & Verification Log

Tests are recorded **only after execution** with exact environment, command, expected outcome, observed output, and limitations.

## 1. Execution Environment (2026-12-26, Phase 7.1 Post-Edit)
- **Host OS:** Microsoft Windows 10 (`x64`)
- **Toolchain:** Node.js `v24.21.0`, pnpm `12.14.0`, FFmpeg `9.1-essentials_build-www.gyan.dev`, FFprobe `9.1`, Electron `36.9.5`, Hindi font `Nirmala UI` (`C:\Windows\Fonts\Nirmala.ttf`)
- **Mocked / Local vs Remote Classification:** All Phase 7 & 7.1 runs used local storage (`SQLite`, `LocalTempArtifactStorage`) and mocked Google OAuth / YouTube Data API v3 HTTP transports (`phase7YoutubePublishing.test.ts`, `phase7_1CompliancePrivacy.test.ts`, `youtubeOAuth.test.ts`, `worker.test.ts`). **Zero real videos were uploaded to YouTube.**

## 2. Post-Edit Command & Test Matrix
| Check | Scope / Environment | Outcome | Observed Evidence |
|---|---|---|---|
| `pnpm typecheck` | All 4 packages (`shared`, `api`, `worker`, `desktop` React + Electron) | **PASSED (exit 0)** | Zero TypeScript diagnostics after final edit (`task-2177`). |
| `pnpm build` | Production JS/TS/Vite/Electron build | **PASSED (exit 0)** | `dist/assets/index-oTXLpeEQ.js` (`511.07 kB`, `gzip: 137.06 kB`) + `dist-electron` CommonJS manifest. |
| `pnpm test` (`@autotube/shared`) | `src/shared.test.ts` | **PASSED (`3/3`, `2.55s`)** | State machine & redaction unit assertions passed. |
| `pnpm test` (`@autotube/api`) | 10 files (`api.test.ts`, `youtubeOAuth.test.ts`, `phase3BrainSkills.test.ts`, `phase4ContentEngine.test.ts`, `phase4_1Hardening.test.ts`, `phase5AMedia.test.ts`, `phase6RendersApi.test.ts`, `phase6_1CloudReadiness.test.ts`, `phase7YoutubePublishing.test.ts`, **`phase7_1CompliancePrivacy.test.ts`**) | **PASSED (`43/43`, `31.88s`)** | Includes 3 new Phase 7.1 suites: YouTube Terms (`https://www.youtube.com/t/terms`) & Google Privacy Policy (`https://policies.google.com/privacy`) disclosures, persistent `user_consent_records` gating unconsented approvals/Autopilot, explicit `privacyStatus` rejection when omitted, stale metadata revision rejection, automatic invalidation of prior approval on metadata/schedule edits, single-use `approvalToken` non-replay (`403 APPROVAL_TOKEN_REPLAYED`), wrong-channel upload rejection, published-video schedule guard (`409 ALREADY_PUBLISHED`), token revocation auto-pausing Autopilot, and owner-confirmed selective deletion (`POST /api/v1/privacy/delete`) preserving security audit logs (`preservedAuditEventsCount > 0`). |
| `pnpm test` (`@autotube/worker`) | 2 files (`worker.test.ts`, `phase6Rendering.test.ts`) | **PASSED (`10/10`, `23.91s`)** | Includes Landscape `16:9` & Vertical `9:16` Hindi renders, checksum/upload-interruption recovery, and `runWorkerCycle` upload-lease claim + `/process` (**56/56 total Vitest tests passed** across `13` files). |
| Electron & Worker Smoke (`e2e-smoke.cjs`) | Live API + `worker --once` + Electron `36.9.5` | **PASSED (exit 0)** | `API_HEALTH: ok (sqlite-dev)`, `WORKER_EXIT: 0`, `ELECTRON_EXIT: 0` (`hasBridge: true`, `rootLength: 35`, `health.ok: true`). |
| Desktop Bundle Secret Scan | `apps/desktop/dist/assets/index-oTXLpeEQ.js` | **PASSED (exit 0)** | Zero `GOCSPX-`, `AIzaSy`, `refresh_token`, `resumableSessionUri`, `SESSION_ENCRYPTION_KEY`, or `approvalTokenHash` matches (`GOOGLE_CLIENT_SECRET` = 1 UI doc label only). |
| Live Google OAuth / YouTube Upload | Real `videos.insert`, `thumbnails.set`, `videos.list` | **`REQUIRES AUTHORIZATION` / `BLOCKED`** | `GOOGLE_CLIENT_*` unset & `YOUTUBE_LIVE_PUBLISHING_ENABLED=false`; no test videos uploaded to real channels. |

## 3. Verified Local FFmpeg Fixture Artifacts (Phase 6)
- **Landscape `verify-l` (`win32-x64-local`, `ORIGINAL_FIXTURE`):** `1280×720` (`eco`), `94,970` B, SHA-256 `58af441c5b23f55a93da08d5d34dfbec30c9b335d018389c0ae19b2d6bbd0680`, `h264`/`aac`/`30 fps`, `4.60s` (`0.00s` A/V drift), **12/12 FFprobe checks**, visually inspected `landscape-poster.png`.
- **Vertical `verify-v` (`win32-x64-local`, `ORIGINAL_FIXTURE`):** `720×1280` (`eco`), `57,767` B, SHA-256 `643045b427d10d69d8abbd99a181573c653403003f1718b2b029aca5eb89b01f`, `h264`/`aac`/`30 fps`, `2.50s` (`0.00s` A/V drift), **12/12 FFprobe checks**, visually inspected `vertical-poster.png`.
- **Compiled HTTP E2E Render (`p6_1_verify.cjs`, `win32-x64-local`, `ORIGINAL_FIXTURE`):** `1280×720` (`eco`), `73,581` B, SHA-256 `058a140da3c0c116e843f0a1307eb9f78cca1bc03f552a721bc307ec7506acd5`, **12/12 FFprobe checks**.
