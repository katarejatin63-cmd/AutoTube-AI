# TEST_REPORT.md — Executable Acceptance & Verification Log

Tests are recorded **only after execution** with exact environment, command, expected outcome, observed output, and limitations.

## 1. Execution Environment (2026-12-27, Phase 10.2 Cloudflare Workers & Hyperdrive Verification)
- **Host OS:** Microsoft Windows 10 (`x64`)
- **Toolchain:** Node.js `v24.21.0`, pnpm `12.14.0`, Wrangler `4.177.0` (`pnpm dlx`), `pg 8.23.1`, FFmpeg `9.1-essentials_build-www.gyan.dev`, FFprobe `9.1`, Electron `36.9.5`, `electron-builder 26.18.0`, Python `3.13.15` (`Pillow 13.0.0`), Hindi font `Nirmala UI` (`C:\Windows\Fonts\Nirmala.ttf`)
- **Local vs Remote Classification:** All Wrangler `--dry-run` bundling, bundle import audits, adapter tests, startup policy, IPC error handling, installer, render recovery, and API tests executed locally on Windows 10 x64. **No Cloudflare credentials, `HYPERDRIVE` UUID, remote PostgreSQL `DATABASE_URL`, or live deployed `workers.dev` URL exist locally — live deployment, remote Hyperdrive/DB, live Cron, live `workerd` DNS-socket research fetches, and Desktop HTTPS sign-in remain `BLOCKED / REQUIRES AUTHORIZATION / UNVERIFIED`.**

## 2. Post-Edit Command & Test Matrix
| Check | Scope / Environment | Outcome | Observed Evidence |
|---|---|---|---|
| `pnpm typecheck` | All 4 packages (`shared`, `api`, `worker`, `desktop` React + Electron) | **PASSED (exit 0)** | Zero TypeScript diagnostics (`task-2861`, plus `@autotube/api typecheck` `exit 0` in `task-2905`). |
| `pnpm build` | Production JS/TS/Vite/Electron build | **PASSED (exit 0)** | `dist/assets/index-NhFWCxRI.js` (`606.97 kB` / `606,971 B`, `gzip: 156.94 kB`), `index-DBrQtC83.css` (`5.52 kB`), `dist-electron` CommonJS manifest. |
| `pnpm test` (`@autotube/shared` / `api` / `worker`) | `17` test files (incl. new **`phase10_2CloudflareCompat.test.ts`**) | **PASSED (`82/82`)** | `shared` `9/9` (`task-2861`), `api` `63/63` (`62/62` prior in `task-2861` + `6/6` `phase10_2CloudflareCompat.test.ts` after comment-stripping assertion fix in `task-2905`), `worker` `10/10` (`task-2905`). |
| `wrangler@4.177.0 deploy --dry-run` (`autotube-scheduler-cron`) | `workers/scheduler-cron/wrangler.toml` | **PASSED (exit 0)** | `Total Upload: 1.61 KiB / gzip: 0.75 KiB`, built in `2.7s` (`task-2840`). |
| `wrangler@4.177.0 deploy --dry-run --env=""` (`autotube-cloud-api`) | `workers/cloudflare-api/wrangler.jsonc` | **PASSED (exit 0)** | `Total Upload: 2464.34 KiB / gzip: 559.16 KiB` (well below `64 MiB` uncompressed limit), `2,523,482 B` JS bundle, built in `5.3s`. |
| Worker Bundle Static Import Audit | `workers/cloudflare-api/.wrangler-dry-run/index.js` | **PASSED (exit 0)** | `node:sqlite`: **`0`**, `dotenv`: **`0`**, `node:child_process`: **`0`** (`2` `child_process` substrings are Shield/Skill security regexes), `cloudflare:node`: `1`. Caveat: `node:dns/promises`, `node:http`, `node:https`, `node:net` present from `researchEngine.ts` (live `workerd` behavior `UNVERIFIED`). |
| Live Cloudflare Deploy / Hyperdrive / Remote PG / Cron / Desktop HTTPS E2E | External accounts / secrets | **`BLOCKED / REQUIRES AUTHORIZATION`** | Zero paid services, R2 checkout, or fake URLs provisioned. |

## 3. Prior Verified Phase 10.1 Installer & Phase 6 Local FFmpeg Fixtures
- **Rebuilt NSIS Installer (Phase 10.1, `task-2729`):** `release/AutoTube-AI-Setup-0.1.0-x64.exe` (`92,919,211 B` / `88.61 MB`, `MZ` PE, `SHA-256: C011353A13252CA70C16ADAEE5739166E5F808B4197A65E57CE0E0B052C3DCCD`, `NotSigned`). Verified empty first-launch (`API_NOT_CONFIGURED`), stale localhost reset, `INVALID_CLOUD_URL` rejections, and clean uninstall (`exit 0`, `APP_REMAINING: False`).
- **Bundle Secret & Localhost Scan (Phase 10.1):** `0` matches across 11 secret patterns AND **`0` occurrences of `http://127.0.0.1:4000`** in `apps/desktop/dist/assets/index-NhFWCxRI.js`.
- **Landscape `verify-l` (`win32-x64-local`, `ORIGINAL_FIXTURE`):** `1280×720` (`eco`), `94,970` B, SHA-256 `58af441c5b23f55a93da08d5d34dfbec30c9b335d018389c0ae19b2d6bbd0680`, `h264`/`aac`/`30 fps`, `4.60s` (`0.00s` A/V drift), **12/12 FFprobe checks**, visually inspected `landscape-poster.png`.
- **Vertical `verify-v` (`win32-x64-local`, `ORIGINAL_FIXTURE`):** `720×1280` (`eco`), `57,767` B, SHA-256 `643045b427d10d69d8abbd99a181573c653403003f1718b2b029aca5eb89b01f`, `h264`/`aac`/`30 fps`, `2.50s` (`0.00s` A/V drift), **12/12 FFprobe checks**, visually inspected `vertical-poster.png`.
- **Compiled HTTP E2E Render (`p6_1_verify.cjs`, `win32-x64-local`, `ORIGINAL_FIXTURE`):** `1280×720` (`eco`), `73,581` B, SHA-256 `058a140da3c0c116e843f0a1307eb9f78cca1bc03f552a721bc307ec7506acd5`, **12/12 FFprobe checks**.
