# CHANGELOG.md

## [0.3.0] — Phase 3 Channel Brain & GitHub AI Skills Manager (2026-12-25)
- **Database Migration `004_channel_brain_and_skills.sql`:** Added `youtube_channels.profile_source`, `channel_memory` project/video provenance links, `content_ideas.normalized_topic`, `duplicate_override`, and `override_reason`, expanded `ai_skills` registry columns (category, manifest, dependencies, inspection report, active flag, change history), and created `skill_executions`.
- **Channel Brain & Topic Deduplication (`packages/api/src/brain/topicSimilarity.ts`, `routes/brain.ts`):** Implemented rich channel branding/storytelling configuration, anti-spoofing `profileSource` enforcement, 10-category persistent memory CRUD with immutable `correctionHistory[]`, and Unicode/Hindi-aware (`\p{M}`-preserving) deterministic lexical similarity checking (`semanticAdapterStatus: 'NOT_CONFIGURED'`) with `409` duplicate blocking and owner-audited overrides.
- **GitHub AI Skills Inspector & Zero-Cost Provider Adapter (`packages/api/src/skills/githubSkillInspector.ts`, `ai/providerAdapter.ts`, `routes/skills.ts`):** Implemented SSRF/redirect-guarded GitHub inspection (`api.github.com`/`raw.githubusercontent.com` allowlist, symlink/path-traversal rejection, byte/file limits), commit-SHA pinning (`409 PINNED_COMMIT_CONFLICT`), cross-repo collision rejection (`409 SKILL_NAME_CONFLICT`), `SKILL.md` YAML multi-line list parsing, PEP 508/npm dependency parsing, static shell/env/install/prompt-override scanner, strict `declarative_prompt_only` activation enforcement, and `NullFreeAiProvider` (`503 AI_PROVIDER_NOT_CONFIGURED`) / `GeminiFreeAiProvider` adapters.
- **Desktop UI (`apps/desktop`):** Added [ChannelBrainView.tsx](apps/desktop/src/components/ChannelBrainView.tsx) and [SkillsManagerView.tsx](apps/desktop/src/components/SkillsManagerView.tsx), surfaced `profileSource` badges in [ChannelsView.tsx](apps/desktop/src/components/ChannelsView.tsx), and preserved structured `ApiClientError.details` in [apiClient.ts](apps/desktop/src/apiClient.ts).
- **Verification:** Added 6 Phase 3 integration/security tests ([phase3BrainSkills.test.ts](packages/api/src/phase3BrainSkills.test.ts)); `pnpm typecheck`, `pnpm build` (315.31 kB UI bundle + Electron main/preload), `pnpm test` (`24/24` across `shared`/`api`/`worker`), and Electron E2E smoke test all passed.

## [0.2.0] — Phase 2 YouTube OAuth 2.0 & Channel Integration (2026-12-24)
- **Security Pre-Flight Fix:** Added `OWNER_BOOTSTRAP_SECRET` (`X-Bootstrap-Token` validated via `crypto.timingSafeEqual`) to prevent unauthorized visitor takeover of first-owner registration; extended log redactor for Google `1//*` refresh tokens and `4/*` authorization codes.
- **Database Migration `003_youtube_oauth.sql`:** Added verified YouTube identity metadata, 8 explicit connection states, single-use `oauth_states`, and `api_quota_usage`.
- **Google OAuth 2.0 & YouTube Identity Service:** Implemented server-side web-server OAuth flow (`youtube.readonly`), AES-256-GCM vaulting, silent refresh, `channels.list?mine=true` verification, disconnect revocation, and Desktop UI controls.

## [0.1.1] — Phase 1.1 Cloud Readiness, Worker Validation & Security Hardening (2026-12-24)
- Enforced production PostgreSQL requirements, atomic owner bootstrap, task leases/retries/recovery, scheduler quotas, storage adapters, and real FFmpeg/FFprobe synthetic MP4 verification.

## [0.1.0] — Phase 0 Audit & Phase 1 Application Foundation (2026-12-24)
- Initialized greenfield monorepo, core documentation, schema `001`, Cloud API, AutoTube Shield baseline, worker probe, and Electron control centre.
