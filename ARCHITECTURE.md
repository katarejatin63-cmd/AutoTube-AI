# ARCHITECTURE.md — AutoTube AI System Architecture

## 1. High-Level Boundaries

```
[Desktop UI: Electron 36.9.5 + React + Vite (Windows)]
  - ChannelsView | ChannelBrainView | ContentStudioView | MediaStudioView (P5A) | VideoStudioView (P6) | PublishingCalendarView (P7) | AnalyticsView (P8) | IntegrationsCenterView (P8) | PrivacyComplianceView (P7.1) | SkillsManagerView | AutomationView | ShieldView
  - Binary previews via scoped Electron IPC (GET /api/v1/media/assets/*/content, <= 25 MB; zero OAuth/resumable/vault secrets in renderer); official links allowlisted via desktop:open-policy-url
          |  HTTPS + Owner Bearer Auth
          v
[Cloud API + AutoTube Shield: Cloudflare Workers (`workers/cloudflare-api` -> `cloudflareAdapter.ts`) via `cloudflare:node` `httpServerHandler` | Node.js Express]
          |---> [Cloudflare Hyperdrive (`HYPERDRIVE`, `--caching-disabled`) -> External PostgreSQL (001–011, `pg 8.23.1`)]
          |---> [Google OAuth 2.0 & YouTube Data API v3 (Server-Side Only, incremental youtube.upload)]
          |---> [YouTube Upload & Scheduler Engine (Phase 7: /api/v1/publishing/*, 10-point preconditions, 308 resume, Approval/Autopilot)]
          |---> [Analytics Intelligence Engine (Phase 8: /api/v1/analytics/*, reports.query v2, retention, deterministic insights)]
          |---> [Credential Center & ₹0 Failover Engine (Phase 8: /api/v1/integrations/*, allowlisted catalogue, v2 AES-256-GCM vault)]
          |---> [AutoTube Shield Advanced (Phase 9: NetworkProtection, 12-permission RBAC, ThreatMonitor, promptInjectionGuard, Emergency Mode)]
          |---> [Channel Brain & Hindi-Safe Lexical Duplicate Detection]
          |---> [GitHub AI Skills Manager (Declarative-Only, SSRF/Pinning/License Safe)]
          |---> [AI Provider Gateway (NullFreeAiProvider default; live AI BLOCKED)]
          |---> [DNS-Pinned Research Engine, Script Studio, Storyboards & Claim Verifier]
          |---> [Media Production Infrastructure (Phase 5A: Null TTS/Image/ASR, Validators, Hindi SRT/VTT)]
          |---> [Render Queue & Manifest API (Phase 6: /api/v1/renders/*, /api/v1/workers/render-jobs/*)]
          |       - Paired task <-> render job lifecycle sync + orphaned uncommitted output cleanup
          |---> [PostgreSQL: Supabase / Neon (Migrations 001–011)]
          |---> [Artifact Storage Adapter: Backblaze B2 (per-segment path encoding, 30–60s timeouts) / Supabase <=50MB / Local Temp (Dev/Test)]
          |
[Cloud Scheduler: Cloudflare Worker Cron] ---> [POST /api/v1/scheduler/tick] ---> [Ephemeral Batch Worker: GitHub Actions ubuntu-latest + ffmpeg + fonts-noto-core]
          - Reclaims expired task/media/render/upload leases & expired storage objects
          - Deduplicates dispatches (active-lease + cooldown) & enforces run + monthly-minute caps
          - Claims video_render_jobs, youtube_upload_jobs, then media_jobs / tasks via X-Worker-Token leases
          - Executes packages/worker/src/rendering/ (10-module FFmpeg + FFprobe QA engine) & /api/v1/workers/upload-jobs/:id/process
```

## 2. Monorepo Module Structure

| Module | Responsibility |
|---|---|
| `packages/shared` | Browser-safe Zod schemas (`schemas.ts`, `media.ts`, `rendering.ts`, `publishing.ts`, `analytics.ts`, `integrations.ts`), allowlisted `INTEGRATION_CATALOGUE`, task/media/render/upload state machines, credential redactor |
| `packages/api` | Express API, AutoTube Shield, OAuth, YouTube Upload (`integrations/youtubeUploadProvider.ts`), Analytics (`analytics/youtubeAnalyticsService.ts`, `routes/analytics.ts`), Credential Vault & Failover (`integrations/credentialVault.ts`, `integrations/providerSelectionEngine.ts`, `routes/integrations.ts`), Brain, Skills, AI Gateway, Research/Content, Media, Render Queue, worker/scheduler routes, PG & dev/test SQLite repos, storage adapters |
| `packages/worker` | Ephemeral cloud worker (`--once` / `--poll`), 10-module `rendering/` engine (`RenderOrchestrator`, `RenderManifestBuilder`, `SceneComposer`, `TransitionEngine`, `AudioComposer`, `SubtitleComposer`, `ThumbnailFrameExtractor`, `FFmpegExecutor`, `FFprobeValidator`, `RenderOutputManager`), and Phase 7 upload-job lease claiming/processing |
| `workers/cloudflare-api` | Cloudflare Workers API entry point (`autotube-cloud-api`, `wrangler.jsonc`, `worker-configuration.d.ts`, `cloudflare:node` `httpServerHandler` -> `packages/api/src/cloudflareAdapter.ts`; zero `node:sqlite`, zero FFmpeg, zero R2) |
| `workers/scheduler-cron` | Lightweight Cloudflare Worker Cron trigger (`autotube-scheduler-cron`, `<= 10 ms` CPU, `*/15 * * * *`, HTTPS-only + `redirect: 'manual'` + `15s` timeout + `429`/`423` safe stop, zero media work) |
| `apps/desktop` | Hardened Electron `36.9.5` + React + Vite control centre (`com.autotubeai.desktop`, Phase 10.1 fail-closed HTTPS cloud config with zero production localhost fallback, structured IPC error classification, original SVG/ICO branding, single-instance lock, window-state restore, splash screen, Settings/About view, non-portable NSIS Windows x64 installer `AutoTube-AI-Setup-0.1.0-x64.exe`) |
