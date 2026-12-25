# ARCHITECTURE.md — AutoTube AI System Architecture

## 1. High-Level Boundaries

```
[Desktop UI: Electron 36.9.5 + React + Vite (Windows)]
  - ChannelsView | ChannelBrainView | ContentStudioView | MediaStudioView (P5A) | SkillsManagerView | AutomationView | ShieldView
  - Binary media previews via scoped Electron IPC (GET /api/v1/media/assets/*/content, <= 6 MB)
          |  HTTPS + Owner Bearer Auth
          v
[Cloud API + AutoTube Shield: Node.js + Express (Render Native, 0.0.0.0:$PORT)]
          |---> [Google OAuth 2.0 & YouTube Data API v3 (Server-Side Only)]
          |---> [Channel Brain & Hindi-Safe Lexical Duplicate Detection]
          |---> [GitHub AI Skills Manager (Declarative-Only, SSRF/Pinning/License Safe)]
          |---> [AI Provider Gateway (NullFreeAiProvider default; live AI BLOCKED)]
          |---> [DNS-Pinned Research Engine, Script Studio, Storyboards & Claim Verifier]
          |---> [Media Production Infrastructure (Phase 5A)]
          |       - VoiceGenerationProvider (NullVoiceProvider default: BLOCKED)
          |       - VisualGenerationProvider (NullVisualProvider default: BLOCKED)
          |       - SubtitleProvider (Null ASR: BLOCKED | Script-Aligned UTF-8 SRT/VTT: READY)
          |       - AudioProcessingProvider (WAV PCM16 header/LUFS estimate)
          |       - MediaValidationProvider (Magic-bytes, dimensions, SVG XSS sanitizer)
          |---> [PostgreSQL: Supabase / Neon (Migrations 001–006)]
          |---> [Artifact Storage Adapter: Backblaze B2 / Supabase <=50MB / Local Temp (Dev/Test)]
          |
[Cloud Scheduler: Cloudflare Worker Cron] ---> [Ephemeral Batch Worker: GitHub Actions ubuntu-latest]
          - Claims tasks & media_jobs via X-Worker-Token leases/heartbeats
          - Honestly marks unconfigured media_voice_job / media_visual_job / media_subtitle_job as BLOCKED
```

## 2. Monorepo Module Structure

| Module | Responsibility |
|---|---|
| `packages/shared` | Browser-safe Zod schemas (`schemas.ts`, `media.ts`), task & media-job state machines, recursive credential redactor |
| `packages/api` | Express API, AutoTube Shield, Google OAuth 2.0, Channel Brain, Skills Inspector, AI Gateway, Research/Content Studio, `media/{mediaSecurity,subtitleEngine,providers}.ts`, `routes/media.ts`, worker media lease endpoints, PG (`pg`) & dev/test `node:sqlite` repos, storage adapters |
| `packages/worker` | Ephemeral cloud worker (`--once` / `--poll`), FFmpeg/FFprobe probe, synthetic MP4 verification test, honest Phase 5A media-job `BLOCKED` gate |
| `workers/scheduler-cron` | Lightweight Cloudflare Worker Cron trigger blueprint (`<= 10 ms` CPU, zero media work) |
| `apps/desktop` | Hardened Electron `36.9.5` + React + Vite control centre (`MediaStudioView`, scoped binary preview IPC); zero server/OAuth/AI/storage secrets in renderer |
