# ARCHITECTURE.md — AutoTube AI System Architecture

## 1. High-Level Boundaries

```
[Desktop UI: Electron 36.9.5 + React + Vite (Windows)]
  - ChannelsView | ChannelBrainView | ContentStudioView | MediaStudioView (P5A) | VideoStudioView (P6) | SkillsManagerView | AutomationView | ShieldView
  - Binary previews via scoped Electron IPC (GET /api/v1/media/assets/*/content, <= 25 MB)
          |  HTTPS + Owner Bearer Auth
          v
[Cloud API + AutoTube Shield: Node.js + Express (Render Native, 0.0.0.0:$PORT)]
          |---> [Google OAuth 2.0 & YouTube Data API v3 (Server-Side Only)]
          |---> [Channel Brain & Hindi-Safe Lexical Duplicate Detection]
          |---> [GitHub AI Skills Manager (Declarative-Only, SSRF/Pinning/License Safe)]
          |---> [AI Provider Gateway (NullFreeAiProvider default; live AI BLOCKED)]
          |---> [DNS-Pinned Research Engine, Script Studio, Storyboards & Claim Verifier]
          |---> [Media Production Infrastructure (Phase 5A: Null TTS/Image/ASR, Validators, Hindi SRT/VTT)]
          |---> [Render Queue & Manifest API (Phase 6: /api/v1/renders/*, /api/v1/workers/render-jobs/*)]
          |       - Paired task <-> render job lifecycle sync + orphaned uncommitted output cleanup
          |---> [PostgreSQL: Supabase / Neon (Migrations 001–007)]
          |---> [Artifact Storage Adapter: Backblaze B2 (per-segment path encoding, 30–60s timeouts) / Supabase <=50MB / Local Temp (Dev/Test)]
          |
[Cloud Scheduler: Cloudflare Worker Cron] ---> [POST /api/v1/scheduler/tick] ---> [Ephemeral Batch Worker: GitHub Actions ubuntu-latest + ffmpeg + fonts-noto-core]
          - Reclaims expired task/media/render leases & expired storage objects
          - Deduplicates dispatches (active-lease + cooldown) & enforces run + monthly-minute caps
          - Claims video_render_jobs first, then media_jobs / tasks via X-Worker-Token leases
          - Executes packages/worker/src/rendering/ (10-module FFmpeg + FFprobe QA engine)
```

## 2. Monorepo Module Structure

| Module | Responsibility |
|---|---|
| `packages/shared` | Browser-safe Zod schemas (`schemas.ts`, `media.ts`, `rendering.ts`), task & media/render state machines, credential redactor |
| `packages/api` | Express API, AutoTube Shield, OAuth, Brain, Skills, AI Gateway, Research/Content, Media (`routes/media.ts`), Render Queue (`rendering/renderManifestService.ts`, `routes/renders.ts`), worker lease/asset/upload/QA routes (`routes/workers.ts`), scheduler (`routes/scheduler.ts`), PG & dev/test SQLite repos, storage adapters |
| `packages/worker` | Ephemeral cloud worker (`--once` / `--poll`), 10-module `rendering/` engine (`RenderOrchestrator`, `RenderManifestBuilder`, `SceneComposer`, `TransitionEngine`, `AudioComposer`, `SubtitleComposer`, `ThumbnailFrameExtractor`, `FFmpegExecutor`, `FFprobeValidator`, `RenderOutputManager`) |
| `workers/scheduler-cron` | Lightweight Cloudflare Worker Cron trigger (`<= 10 ms` CPU, `*/15 * * * *`, zero media work) |
| `apps/desktop` | Hardened Electron `36.9.5` + React + Vite control centre (`MediaStudioView`, `VideoStudioView`, scoped binary preview IPC) |
