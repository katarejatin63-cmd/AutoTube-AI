# TEST_REPORT.md — Executable Acceptance & Verification Log

Tests are recorded **only after execution** with exact environment, command, expected outcome, observed output, and limitations.

## 1. Execution Environment (2026-12-25, Phase 6.1 Post-Edit)
- **Host OS:** Microsoft Windows 10 (`x64`)
- **Toolchain:** Node.js `v24.21.0`, pnpm `12.14.0`, FFmpeg `9.1-essentials_build-www.gyan.dev`, FFprobe `9.1`, Electron `36.9.5`, Hindi font `Nirmala UI` (`C:\Windows\Fonts\Nirmala.ttf`)
- **Mocked / Local vs Remote Classification:** All Phase 6.1 runs occurred locally on Windows (`SQLite`, `LocalTempArtifactStorage`, `mocked fetch` for Supabase/B2/GitHub/Cloudflare). No remote cloud accounts or secrets exist in this environment.

## 2. Post-Edit Command & Test Matrix
| Check | Scope / Environment | Outcome | Observed Evidence |
|---|---|---|---|
| `pnpm typecheck` | All 4 packages (`shared`, `api`, `worker`, `desktop` React + Electron) | **PASSED (exit 0)** | Zero TypeScript diagnostics after final edit (`task-1622`). |
| `pnpm build` | Production JS/TS/Vite/Electron build | **PASSED (exit 0)** | `dist/assets/index-B9eXGsMC.js` (`393.86 kB`, `gzip: 108.14 kB`) + `dist-electron` CommonJS manifest. |
| `pnpm test` (`@autotube/shared`) | `src/shared.test.ts` | **PASSED (`3/3`, `1.64s`)** | State machine & redaction unit assertions passed. |
| `pnpm test` (`@autotube/api`) | 8 files (`api.test.ts`, `youtubeOAuth.test.ts`, `phase3BrainSkills.test.ts`, `phase4ContentEngine.test.ts`, `phase4_1Hardening.test.ts`, `phase5AMedia.test.ts`, `phase6RendersApi.test.ts`, **`phase6_1CloudReadiness.test.ts`**) | **PASSED (`36/36`, `15.71s`)** | Includes 4 new Phase 6.1 suites: PG redaction/failure, mocked Supabase/B2 private auth & B2 path encoding, Cloudflare Cron + duplicate-dispatch cooldown + monthly minute quota, expired lease `409`, orphan cleanup, task/render sync, and SHA-256 read integrity check. |
| `pnpm test` (`@autotube/worker`) | 2 files (`worker.test.ts`, `phase6Rendering.test.ts`) | **PASSED (`9/9`, `15.71s`)** | Includes Landscape `16:9` & Vertical `9:16` Hindi renders + new asset checksum mismatch & HTTP 502 upload interruption recovery suite (**48/48 total Vitest tests passed**). |
| Production Startup Failure Check (`p6_1_verify.cjs`) | Compiled `packages/api/dist/server.js` (`NODE_ENV=production`) | **PASSED (exited `1` as required)** | `STORAGE_DRIVER=sqlite` rejected (`exit 1`); unreachable `postgresql://owner:TopSecretPgPass99@127.0.0.1:1/autotube` exited `1` (`connect ECONNREFUSED 127.0.0.1:1`) with password redacted cleanly (`task-1632`). |
| Local Loopback Compiled HTTP E2E (`p6_1_verify.cjs`) | Compiled API `server.js` (`sqlite-dev` + `local_temp`) + Compiled Worker `dist/index.js --once` + Real `ffmpeg 9.1` | **PASSED (exit 0)** | 2-scene Hindi SRT `eco` `landscape` render (`ORIGINAL_FIXTURE`): `state=READY`, `isRemoteCloudVerified=false`, `1280x720`, `h264/aac`, `73,581` bytes, SHA-256 `058a140da3c0c116e843f0a1307eb9f78cca1bc03f552a721bc307ec7506acd5`, `renderDurationMs=3982`, paired task synced (`queuedCount=0` on subsequent `/scheduler/tick`), MP4 HTTP download `shaMatch=true` (`task-1632`). |
| Electron & Worker Smoke (`e2e-smoke.cjs`) | Live API + `worker --once` + Electron `36.9.5` | **PASSED (exit 0)** | `API_HEALTH: ok (sqlite-dev)`, `WORKER_EXIT: 0`, `ELECTRON_EXIT: 0` (`hasBridge: true`, `rootLength: 35`, `health.ok: true`). |
| Live Remote PostgreSQL (`001`–`007`) | External Supabase/Neon `DATABASE_URL` | **`BLOCKED`** | `DATABASE_URL=UNSET`. |
| Live GitHub Actions `ubuntu-latest` Render | Remote `cloud-worker.yml` + `AUTOTUBE_API_URL` | **`UNVERIFIED / BLOCKED`** | No git remote configured; `gh` CLI unavailable; repository secrets unset. |
| Live Cloudflare Cron & Remote Storage (`Supabase`/`B2`) | Live deployed Cloudflare Worker + remote private bucket | **`UNVERIFIED / BLOCKED`** | `wrangler` CLI unavailable; `SUPABASE_*`, `B2_*`, `AUTOTUBE_API_URL` unset. |

## 3. Verified Local FFmpeg Fixture Artifacts (Phase 6)
- **Landscape `verify-l` (`win32-x64-local`, `ORIGINAL_FIXTURE`):** `1280×720` (`eco`), `94,970` B, SHA-256 `58af441c5b23f55a93da08d5d34dfbec30c9b335d018389c0ae19b2d6bbd0680`, `h264`/`aac`/`30 fps`, `4.60s` (`0.00s` A/V drift), **12/12 FFprobe checks**, visually inspected `landscape-poster.png`.
- **Vertical `verify-v` (`win32-x64-local`, `ORIGINAL_FIXTURE`):** `720×1280` (`eco`), `57,767` B, SHA-256 `643045b427d10d69d8abbd99a181573c653403003f1718b2b029aca5eb89b01f`, `h264`/`aac`/`30 fps`, `2.50s` (`0.00s` A/V drift), **12/12 FFprobe checks**, visually inspected `vertical-poster.png`.
- **Compiled HTTP E2E Render (`p6_1_verify.cjs`, `win32-x64-local`, `ORIGINAL_FIXTURE`):** `1280×720` (`eco`), `73,581` B, SHA-256 `058a140da3c0c116e843f0a1307eb9f78cca1bc03f552a721bc307ec7506acd5`, **12/12 FFprobe checks**.
