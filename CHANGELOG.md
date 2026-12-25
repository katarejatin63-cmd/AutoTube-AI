# CHANGELOG.md

## [0.4.0] — Phase 4 AI Inference Gateway, Research Engine & Scriptwriting System (2026-12-25)
- **Database Migration `005_ai_gateway_research_scripts.sql`:** Added `ai_provider_state`, `ai_provider_usage`, `research_sessions`, `research_sources`, `content_candidates`, `script_versions`, `storyboards`, `claim_verifications`, and `generation_history` (mirrored alongside `video_projects` in `SqliteDevRepository`).
- **AI Provider Gateway & Zero-Cost Governance (`packages/api/src/ai/{providerAdapter,aiGateway}.ts`, `routes/ai.ts`):** Added `OpenRouterFreeAiProvider` (`:free` / `openrouter/free` strict allowlist), updated `GeminiFreeAiProvider` (requires `GEMINI_FREE_TIER_CONFIRMED=true` + validated free-tier `GEMINI_MODEL`, zero hardcoded deprecated defaults), enforced daily/monthly request caps, input/job token caps, `AbortController` timeouts, bounded `429`/`5xx` retries, persistent HTTP `402` billing blocks (`AI_PROVIDER_BILLING_BLOCKED`), `generateStructured` Zod validation (`z.output<S>`), confirmed-only Channel Brain prompt boundaries, and unified `/api/v1/skills/:id/execute` under the same gateway.
- **Research Engine, Content Planner, Scriptwriting & Claim Verification (`packages/api/src/research/researchEngine.ts`, `content/{contentPlanner,scriptEngine,claimVerifier}.ts`, `routes/content.ts`):** Added SSRF-safe public HTML/RSS fetcher with XXE-safe parsing, SHA-256 checksums, outdated flags, and prompt-injection neutralization; duplicate-checked topic candidate generation & approval workflow; Hindi/English/Hinglish script generation with immutable `script_versions` (`approved` scripts never overwritten); validated storyboard generation with duration variance %; and deterministic source-overlap claim verification catching numeric mismatches (`4.3` vs `9.8`) and negation conflicts.
- **Desktop UI (`apps/desktop/src/components/ContentStudioView.tsx`):** Replaced Phase 4 placeholder with full AI Content Studio (`CHANNEL -> RESEARCH -> TOPIC DISCOVERY -> APPROVAL -> SCRIPT -> EDIT -> STORYBOARD -> CLAIM CHECK -> HISTORY`) wired to `/api/v1/ai/*` and `/api/v1/content/*`.
- **Verification:** Added `phase4ContentEngine.test.ts` (4 comprehensive suites); `pnpm typecheck`, `pnpm build` (`343.88 kB` bundle + Electron), `pnpm test` (`28/28` across `shared`/`api`/`worker`), bundle secret scan, and Electron E2E smoke test all passed.

## [0.3.0] — Phase 3 Channel Brain & GitHub AI Skills Manager (2026-12-25)
- Added migration `004`, Channel Brain memory/corrections, Hindi-safe `\p{M}` topic deduplication, SSRF-safe GitHub `SKILL.md` inspector, declarative-only registry, `ChannelBrainView`, and `SkillsManagerView` (`9a18855`).

## [0.2.0] — Phase 2 YouTube OAuth 2.0 & Channel Integration (2026-12-24)
- Added provisioning-protected bootstrap, migration `003`, Google OAuth 2.0 web-server flow, AES-256-GCM vault, and `ChannelsView` OAuth controls (`d88c0aa`).

## [0.1.1] — Phase 1.1 Cloud Readiness & Security Hardening (2026-12-24)
- Production PostgreSQL enforcement, atomic bootstrap, worker leases/retries, storage adapters, and real FFmpeg/FFprobe synthetic MP4 validation (`1bbd636`).

## [0.1.0] — Phase 0 Audit & Phase 1 Application Foundation (2026-12-24)
- Initialized monorepo, schema `001`, Cloud API, AutoTube Shield baseline, worker probe, and Electron control centre.
