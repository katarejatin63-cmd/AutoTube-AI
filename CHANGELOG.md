# CHANGELOG.md

## [0.6.0] — Phase 6 Cloud FFmpeg Video Production Studio & QA Engine (2026-12-25)
- **Shared Render Contracts & Migration `007_video_render_jobs.sql` (`packages/shared/src/rendering.ts`, `schemas.ts`, `index.ts`):** Added `RenderManifestSchema`, `RENDER_PROFILES` (`eco`: `1280×720`/`720×1280`, `45 MB`, `300s`; `standard`: `1920×1080`/`1080×1920`, `500 MB`, `900s`), `FfprobeQaReport`, `RenderResourceUsage`, `CreateRenderJobSchema`, worker render schemas, `video_render_job` trigger source, and `video_render_jobs` DB table mirrored across `PostgresRepository` and `SqliteDevRepository` with strict `READY` QA + SHA-256 guards.
- **10-Module FFmpeg Rendering & QA Engine (`packages/worker/src/rendering/`):** Added `RenderManifestBuilder`, `SceneComposer` (non-stretching blurred backdrop adaptation, numeric-only `zoompan`, `textfile=` injection-safe overlays/watermarks), `TransitionEngine` (`concat` / frame-accurate `xfade`), `AudioComposer` (separate narration + capped licensed music bed, EBU R128 `loudnorm`, `48 kHz` stereo sync), `SubtitleComposer` (UTF-8 NFC SRT/VTT -> styled `ASS`, explicit Devanagari font check failing with `HINDI_FONT_UNAVAILABLE`), `ThumbnailFrameExtractor` (poster PNG derived from rendered MP4), `FFmpegExecutor` (`execFile`, `shell: false`, null-byte guard, capability probe), `FFprobeValidator` (12-check QA report + SHA-256), `RenderOutputManager` (symlink-free isolated temp workspace + cleanup), and `RenderOrchestrator`.
- **Render API, Scoped Worker Assets & Cloud Dispatch (`packages/api/src/rendering/renderManifestService.ts`, `routes/{renders,workers}.ts`, `app.ts`, `packages/worker/src/index.ts`, `.github/workflows/cloud-worker.yml`):** Mounted `/api/v1/renders/*` (narration/aspect/concurrency/storage quota enforcement + idempotency), `/api/v1/workers/render-jobs/*` (lease, heartbeat, manifest-scoped asset streaming, `65 MB` route-scoped `upload-output` with SHA-256 + MP4 `ftyp`/PNG checks, strict QA `complete`), worker render loop priority dispatch, and `fonts-noto-core` installation on GitHub Actions `ubuntu-latest`.
- **Desktop Video Studio (`apps/desktop/src/components/VideoStudioView.tsx`, `App.tsx`, `apiClient.ts`, `types.ts`, `electron/main.ts`):** Added dedicated Video Studio (`P6`) panel (storyboard/scene ordering, asset assignment, format/profile/FPS, audio/music mix, Hindi subtitle styles, watermark, truthful stage-based job queue, FFprobe QA check table, `<video>`/`<img>` preview + download) and raised `desktop:api-request-binary` cap to `25 MB`.
- **Verification:** Added `phase6Rendering.test.ts` (4 suites) and `phase6RendersApi.test.ts` (1 comprehensive suite). `pnpm typecheck`, `pnpm build` (`index-B9eXGsMC.js`, `393.86 kB`), `pnpm test` (`43/43` across `10` files), `e2e-smoke.cjs` (`WORKER_EXIT: 0`, `ELECTRON_EXIT: 0`), bundle secret scan (`0` real secrets), and **visual inspection** of real Hindi-subtitled Landscape `1280×720` (`94,970` B, `12/12` FFprobe checks, `0.00s` A/V drift) & Vertical `720×1280` (`57,767` B, `12/12` FFprobe checks, `0.00s` A/V drift) poster frames all passed. Remote GitHub Actions execution remains `UNVERIFIED`.

## [0.5.0-alpha] — Phase 5A Voice, Visual Asset & Media Production Infrastructure (2026-12-25)
- Added migration `006`, browser-safe media provider interfaces, honest `BLOCKED` null providers, magic-byte/SVG security validators, Hindi SRT/VTT prep & editor, storage quota enforcement, and `MediaStudioView` (`eda9741`).

## [0.4.1] — Phase 4.1 Inference Compliance, Research Security & Output Trust Hardening (2026-12-25)
- Hardened `NullFreeAiProvider` unconditional default, `outputOrigin`, claim statuses + anti-spoof guard, DNS-pinned SSRF defenses, and prompt secret redaction (`4c95dfa`).

## [0.4.0] — Phase 4 AI Inference Gateway, Research Engine & Scriptwriting System (2026-12-25)
- Added migration `005`, `AiProviderGateway`, `OpenRouterFreeAiProvider`, `GeminiFreeAiProvider`, research engine, content planner, immutable script versions, storyboards, deterministic claim verifier, and `ContentStudioView` (`548d02d`).

## [0.3.0] — Phase 3 Channel Brain & GitHub AI Skills Manager (2026-12-25)
- Added migration `004`, Channel Brain memory/corrections, Hindi-safe `\p{M}` topic deduplication, SSRF-safe GitHub `SKILL.md` inspector, declarative-only registry, `ChannelBrainView`, and `SkillsManagerView` (`9a18855`).

## [0.2.0] — Phase 2 YouTube OAuth 2.0 & Channel Integration (2026-12-24)
- Added provisioning-protected bootstrap, migration `003`, Google OAuth 2.0 web-server flow, AES-256-GCM vault, and `ChannelsView` OAuth controls (`d88c0aa`).

## [0.1.1] — Phase 1.1 Cloud Readiness & Security Hardening (2026-12-24)
- Production PostgreSQL enforcement, atomic bootstrap, worker leases/retries, storage adapters, and real FFmpeg/FFprobe synthetic MP4 validation (`1bbd636`).

## [0.1.0] — Phase 0 Audit & Phase 1 Application Foundation (2026-12-24)
- Initialized monorepo, schema `001`, Cloud API, AutoTube Shield baseline, worker probe, and Electron control centre.
