# ARCHITECTURE.md — AutoTube AI System Architecture

## 1. High-Level Boundaries

AutoTube AI cleanly separates the local desktop control centre, the cloud control API, PostgreSQL state persistence, Google OAuth 2.0 server-side vaulting, Channel Brain memory & topic deduplication, untrusted GitHub Skill inspection with provider-independent inference adapters, lightweight edge scheduling, and bounded ephemeral batch rendering workers.

```
[Desktop UI: Electron + React + Vite (Windows)]
          |  HTTPS + Owner Bearer Auth
          |  (Opens system browser only to https://accounts.google.com for OAuth consent)
          v
[Cloud API + AutoTube Shield: Node.js + Express (Render Native, 0.0.0.0:$PORT)]
          |---> [Google OAuth 2.0 & YouTube Data API v3 (Server-Side Only)]
          |       - Single-use SHA-256 oauth_states
          |       - AES-256-GCM encrypted refresh token vault
          |       - channels.list?part=snippet,statistics,status&mine=true (1 unit)
          |
          |---> [Channel Brain & Topic Similarity Engine]
          |       - Rich channel profile + branding + profileSource labeling
          |       - Persistent channel_memory with immutable correction history
          |       - Unicode/Hindi-aware deterministic lexical duplicate detection
          |         (SemanticEmbeddingAdapter = NOT_CONFIGURED)
          |
          |---> [GitHub AI Skills Manager & Zero-Cost Provider Adapter]
          |       - SSRF-guarded inspection (api.github.com / raw.githubusercontent.com)
          |       - Commit pinning, license check, static code/dependency/prompt scan
          |       - Policy enforcement: declarative_prompt_only vs disabled_executable
          |       - AiInferenceProvider (NullFreeAiProvider default / GeminiFreeAiProvider)
          |
          |---> [PostgreSQL: Supabase / Neon (Migrations 001, 002, 003, 004)]
          |---> [Artifact Storage Adapter: Backblaze B2 Private / Supabase <=50MB / Ephemeral Temp]
          |
[Cloud Scheduler: Cloudflare Worker Cron (*/15m UTC, <=10ms CPU)]
          |  POST /api/v1/scheduler/tick (X-Scheduler-Token)
          v
[Ephemeral Batch Worker: GitHub Actions ubuntu-latest (packages/worker --once)]
```

## 2. Monorepo Module Structure

| Module | Responsibility |
|---|---|
| `packages/shared` | Canonical Zod schemas (channels, memory, topics, skills, AI providers, tasks, security), 17-state task state machine, recursive credential redactor |
| `packages/api` | Express API, AutoTube Shield middleware, provisioning-protected atomic owner bootstrap, Google OAuth 2.0 & YouTube identity service, Channel Brain (`brain/topicSimilarity.ts`, `routes/brain.ts`), GitHub Skill Inspector & Registry (`skills/githubSkillInspector.ts`, `routes/skills.ts`), zero-cost AI provider adapter (`ai/providerAdapter.ts`), PostgreSQL (`pg`) & dev/test `node:sqlite` repositories, worker lease/retry/scheduler engine, artifact storage adapters |
| `packages/worker` | Ephemeral cloud worker (`--once` / `--poll`), FFmpeg/FFprobe probe, real multi-scene subtitled MP4 synthetic renderer & FFprobe validator |
| `workers/scheduler-cron` | Lightweight Cloudflare Worker Cron trigger blueprint (`<= 10 ms` CPU, zero media work) |
| `apps/desktop` | Hardened Electron `36.9.5` + React + Vite dark control centre (`ChannelsView`, `ChannelBrainView`, `SkillsManagerView`, `AutomationView`, `ShieldView`); zero server/OAuth/AI secrets in renderer |
