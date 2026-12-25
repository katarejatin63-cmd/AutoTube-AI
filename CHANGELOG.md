# CHANGELOG.md

## [0.5.0-alpha] — Phase 5A Voice, Visual Asset & Media Production Infrastructure (2026-12-25)
- **Shared Media Contracts & State Machine (`packages/shared/src/media.ts`, `schemas.ts`, `index.ts`):** Added browser-safe `Uint8Array`-compatible interfaces (`VoiceGenerationProvider`, `VisualGenerationProvider`, `SubtitleProvider`, `AudioProcessingProvider`, `MediaValidationProvider`), exact 5 asset origins (`AI_GENERATED`, `OWNER_UPLOADED`, `ORIGINAL_FIXTURE`, `EXTERNAL_LICENSED`, `UNAVAILABLE`), exact 8 media job states (`QUEUED`, `PLANNED`, `PROCESSING`, `VALIDATING`, `READY`, `FAILED`, `BLOCKED`, `CANCELLED`), new storage categories (`audio_asset`, `visual_asset`, `subtitle_asset`), and media task trigger sources (`media_voice_job`, `media_visual_job`, `media_subtitle_job`).
- **Database Migration `006_media_production_infrastructure.sql` & Repositories:** Added `media_assets`, `media_jobs` (`UNIQUE idempotency_key`), and `media_generation_history` mirrored across `PostgresRepository` and `SqliteDevRepository` with atomic media job lease claiming, lease renewal/ownership checks, expiry reclamation, retry capping, and strict `READY` output-asset verification.
- **Media Security, Subtitles & Honest Providers (`packages/api/src/media/{mediaSecurity,subtitleEngine,providers}.ts`, `storage/artifactStorage.ts`):** Added binary magic-byte sniffing & cross-checks (WAV/MP3/PNG/JPEG/WebP/SVG/SRT/VTT, fixing VP8L min header length to `25` bytes), WAV PCM16 `-16 LUFS` normalization scan, strict SVG XSS/XXE sanitizer, path-traversal/collision-safe UUID keys, metadata secret redaction, Hindi Devanagari (`\u0900-\u097F`) UTF-8 NFC SRT/VTT engine (explicitly `asrPerformed: false`), honest `BLOCKED` null providers (`NullVoiceProvider`, `NullVisualProvider`, `NullSubtitleProvider`), and clearly labeled `ORIGINAL_FIXTURE` test generators.
- **API Routes & Worker Integration (`packages/api/src/routes/{media,workers}.ts`, `app.ts`, `packages/worker/src/index.ts`):** Added `/api/v1/media/*` (route-scoped `7 MB` limit solely on `/assets/upload`), `/api/v1/workers/media-jobs/*`, `nosniff` + SVG `attachment`/sandbox CSP downloads, storage quota pausing (`429 STORAGE_QUOTA_EXCEEDED`), and honest worker `BLOCKED` handling for unconfigured `media_*_job` tasks.
- **Desktop Media Studio (`apps/desktop/src/components/MediaStudioView.tsx`, `App.tsx`, `apiClient.ts`, `electron/{main,preload}.ts`, `types.ts`):** Added Voice, Visuals, Subtitles, and Jobs & Providers panels wired to real backend endpoints plus scoped `desktop:api-request-binary` IPC (`GET /api/v1/media/assets/*/content`, `<= 6 MB`) for authenticated `<audio>`/`<img>` previews.
- **Verification:** Added `phase5AMedia.test.ts` (4 suites) and worker `media_voice_job` test; `pnpm typecheck`, `pnpm build` (`index-CofmSliS.js`, `376.84 kB`), `pnpm test` (`38/38` across `8` files), `e2e-smoke.cjs` (`WORKER_EXIT: 0`, `ELECTRON_EXIT: 0`), and bundle secret scan (`0` real secrets) all passed.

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
