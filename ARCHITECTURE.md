# ARCHITECTURE.md — AutoTube AI System Architecture

## 1. High-Level Boundaries

```
[Desktop UI: Electron + React + Vite (Windows)]
  - ChannelsView | ChannelBrainView | ContentStudioView | SkillsManagerView | AutomationView | ShieldView
          |  HTTPS + Owner Bearer Auth
          v
[Cloud API + AutoTube Shield: Node.js + Express (Render Native, 0.0.0.0:$PORT)]
          |---> [Google OAuth 2.0 & YouTube Data API v3 (Server-Side Only)]
          |
          |---> [Channel Brain & Topic Similarity Engine]
          |       - Persistent channel_memory + immutable corrections
          |       - Unicode/Hindi-aware deterministic lexical duplicate detection
          |
          |---> [GitHub AI Skills Manager (Declarative-Only, SSRF/Pinning/License Safe)]
          |
          |---> [AI Provider Gateway & Resource Governance (INR 0 Hard Limit)]
          |       - NullFreeAiProvider (default) | GeminiFreeAiProvider (confirmed unbilled) | OpenRouterFreeAiProvider (:free only)
          |       - Daily/monthly quotas, token budgets, bounded retries, persistent HTTP 402 billing blocks
          |
          |---> [Research, Content Planner, Scriptwriting, Storyboard & Claim Verification]
          |       - SSRF-safe HTML/RSS research fetcher + untrusted excerpt sanitization
          |       - Immutable script_versions, validated storyboards, deterministic source-overlap claim checks
          |
          |---> [PostgreSQL: Supabase / Neon (Migrations 001–005)]
          |---> [Artifact Storage Adapter: Backblaze B2 Private / Supabase <=50MB / Ephemeral Temp]
          |
[Cloud Scheduler: Cloudflare Worker Cron] ---> [Ephemeral Batch Worker: GitHub Actions ubuntu-latest]
```

## 2. Monorepo Module Structure

| Module | Responsibility |
|---|---|
| `packages/shared` | Canonical Zod schemas (channels, memory, topics, skills, AI gateway/governance, research, candidates, scripts, storyboards, claims, tasks, security), task state machine, recursive credential redactor |
| `packages/api` | Express API, AutoTube Shield middleware, Google OAuth 2.0, Channel Brain, GitHub Skill Inspector, `ai/aiGateway.ts` & `ai/providerAdapter.ts`, `research/researchEngine.ts`, `content/{contentPlanner,scriptEngine,claimVerifier}.ts`, PostgreSQL (`pg`) & dev/test `node:sqlite` repositories, worker/scheduler engine, storage adapters |
| `packages/worker` | Ephemeral cloud worker (`--once` / `--poll`), FFmpeg/FFprobe probe, real multi-scene subtitled MP4 synthetic renderer & FFprobe validator |
| `workers/scheduler-cron` | Lightweight Cloudflare Worker Cron trigger blueprint (`<= 10 ms` CPU, zero media work) |
| `apps/desktop` | Hardened Electron `36.9.5` + React + Vite dark control centre; zero server/OAuth/AI secrets in renderer |
