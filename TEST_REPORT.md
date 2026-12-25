# TEST_REPORT.md — Executable Acceptance & Phase 6 Verification Log

Tests are recorded **only after execution** with exact environment, command, expected outcome, observed output, and limitations.

## Execution Environment (2026-12-25, Phase 6 Post-Edit)
- **Host OS:** Microsoft Windows 10 (`x64`)
- **Toolchain:** Node.js `v24.21.0`, pnpm `12.14.0`, FFmpeg `9.1-essentials_build-www.gyan.dev`, FFprobe `9.1`, Electron `36.9.5`, Hindi font `Nirmala UI` (`C:\Windows\Fonts\Nirmala.ttf`)
- **Commands Executed After Final Source Edit:**
  - `pnpm typecheck` — passed (exit `0`) across `@autotube/shared`, `@autotube/api`, `@autotube/worker`, and `@autotube/desktop` (React + Electron `tsconfig`).
  - `pnpm build` — passed (exit `0`, `apps/desktop/dist/assets/index-B9eXGsMC.js` `393.86 kB` / `393863` bytes, `build:electron` succeeded).
  - `pnpm test` — passed (**43/43 tests** across `10` files, exit `0`):
    - `@autotube/shared` (`src/shared.test.ts`): **3/3 passed** (`3.40s`).
    - `@autotube/api`: **32/32 passed** (`7` files, `28.69s`): `api.test.ts` (`7`), `youtubeOAuth.test.ts` (`5`), `phase3BrainSkills.test.ts` (`6`), `phase4ContentEngine.test.ts` (`4`), `phase4_1Hardening.test.ts` (`5`), `phase5AMedia.test.ts` (`4`), `phase6RendersApi.test.ts` (`1`).
    - `@autotube/worker`: **8/8 passed** (`2` files, `22.08s`): `worker.test.ts` (`4`), `phase6Rendering.test.ts` (`4`).
  - Live Electron & Worker E2E Smoke (`node ".../scratch/e2e-smoke.cjs"`): API health `200 ok` (`sqlite-dev`), `WORKER_EXIT: 0`, Windows Electron `36.9.5` `ELECTRON_EXIT: 0` (`hasBridge: true`, `rootLength: 35`, `health.ok: true`).
  - Desktop Bundle Secret Scan (`apps/desktop/dist/assets/index-B9eXGsMC.js`, `393863` bytes): `0` real secret values; only UI labels (`GOOGLE_CLIENT_SECRET`, `OWNER_BOOTSTRAP_SECRET`).

## Verified Real FFmpeg Render Artifacts (Local Windows `win32-x64-local`, `ORIGINAL_FIXTURE`)

| Artifact | Format / Profile | Size / SHA-256 | Video / Audio / FPS | Duration & Sync | Subtitles / Visual Verification | FFprobe QA |
|---|---|---|---|---|---|---|
| Landscape Hindi MP4 (`verify-l`) | `16:9` `1280×720` (`eco`) | `94,970` bytes / `58af441c5b23f55a93da08d5d34dfbec30c9b335d018389c0ae19b2d6bbd0680` | `h264` / `aac` / `30 fps` (`libx264`, `2` threads, `12,240 ms`) | `4.60s` (`0.00s` drift vs expected `4.60s`, `0.00s` A/V drift) | `bold_box` `ASS` Hindi (`Nirmala UI`), `textfile=` overlay `"AutoTube AI 16:9"`, watermark `"Vigyan Bharat Test"`; **visually inspected** `landscape-poster.png` — Devanagari conjuncts (`नमस्ते! यह ऑटो-ट्यूब हिंदी उपशीर्षक परीक्षण है।`) rendered crisply with zero tofu boxes. | **12/12 PASSED** |
| Vertical Hindi Shorts MP4 (`verify-v`) | `9:16` `720×1280` (`eco`) | `57,767` bytes / `643045b427d10d69d8abbd99a181573c653403003f1718b2b029aca5eb89b01f` | `h264` / `aac` / `30 fps` (`libx264`, `2` threads, `4,966 ms`) | `2.50s` (`0.00s` drift vs expected `2.50s`, `0.00s` A/V drift) | `shorts_center` `ASS` Hindi (`Nirmala UI`) over non-stretched `1280×720` landscape graphic; **visually inspected** `vertical-poster.png` — centered two-line Devanagari text sharp, zero horizontal stretching. | **12/12 PASSED** |

*(Poster frames were extracted directly from the rendered MP4s and are NOT AI-generated thumbnails. Both artifacts used `ORIGINAL_FIXTURE` sine tones and generated graphics — NOT AI-generated videos or speech.)*

## Phase 6 Test Matrix (Local vs Remote Cloud)

| Test / Requirement | Mode | Status | Evidence & Limitations |
|---|---|---|---|
| FFmpeg 9.1 capability & Devanagari font probe | Local Windows | PASSED | `libx264`, `aac`, `ass`, `xfade`, `zoompan`, `loudnorm`, `drawtext`, `Nirmala UI` detected. |
| Landscape `16:9` multi-scene (`zoom_in`, `pan_right`, `crossfade`, `loudnorm`, music mix, watermark, Hindi ASS, poster PNG) | Local FFmpeg 9.1 (`ORIGINAL_FIXTURE`) | PASSED | `phase6Rendering.test.ts` passed (`13.49s`); `isRemoteCloudExecution: false`. |
| Vertical `9:16` adaptation from `1280×720` source + Hindi `shorts_center` ASS + poster PNG | Local FFmpeg 9.1 (`ORIGINAL_FIXTURE`) | PASSED | `phase6Rendering.test.ts` passed (`4.93s`); exact `720×1280` (`9:16`). |
| Security: null-byte injection, workspace path traversal & cleanup, missing Hindi font (`HINDI_FONT_UNAVAILABLE`), corrupted MP4 rejection, missing narration, invalid aspect ratio | Local Unit | PASSED | All adversarial cases rejected explicitly. |
| Render API (`007`), concurrency/quota caps, idempotency, worker lease security, `ASSET_NOT_IN_MANIFEST`, MP4 `ftyp` magic bytes, `QA_VALIDATION_REQUIRED`, retry requeue, cancel & DB restart persistence | Local SQLite + `LocalTempArtifactStorage` | PASSED | `phase6RendersApi.test.ts` passed cleanly (`isRemoteCloudVerified: false`). |
| Remote GitHub Actions `ubuntu-latest` Cloud Rendering | Remote Cloud | **`UNVERIFIED`** | Workflow updated with `fonts-noto-core`, but remote secrets/storage/DB are unprovisioned locally. |
| Live AI TTS / Image / ASR / LLM & Live PostgreSQL (`001`–`007`) | External Providers | **`BLOCKED` / `REQUIRES AUTHORIZATION`** | Unconfigured in workspace. |
