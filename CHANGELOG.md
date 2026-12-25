# CHANGELOG.md

## [0.4.1] — Phase 4.1 Inference Compliance, Research Security & Output Trust Hardening (2026-12-25)
- **Provider Compliance Default (`packages/api/src/config.ts`, `ai/providerAdapter.ts`, `ai/aiGateway.ts`):** Kept `NullFreeAiProvider` as the unconditional default (`availabilityState: 'BLOCKED'`); gated `gemini_free_tier` and `openrouter_free` behind `AI_EXTERNAL_PROVIDERS_VERIFIED=true` (default `false`, reported `DISABLED_PENDING_COMPLIANCE`). No external credentials requested or activated.
- **Honest Output Origin & History (`packages/shared/src/schemas.ts`, `packages/api/src/db/mappers.ts`, `routes/content.ts`, `routes/skills.ts`, `apps/desktop/src/components/{ContentStudioView,SkillsManagerView}.tsx`):** Added `OutputOriginStatus` (`REAL_AI_GENERATED`, `DETERMINISTIC_FIXTURE`, `MANUALLY_EDITED`, `RESEARCH_ONLY`, `AI_PROVIDER_NOT_CONFIGURED`, `AI_PROVIDER_UNAVAILABLE`) across API responses, DB mappers, and Content Studio cards (including Research Session and Storyboard headers). Prevented failed inference from recording `generation_history.status = 'completed'`; manual edits now record `'manual_edit'`.
- **Claim Verification Accuracy (`packages/api/src/content/claimVerifier.ts`, `packages/shared/src/schemas.ts`, `packages/api/src/db/sqliteRepository.ts`, `apps/desktop/src/apiClient.ts`):** Replaced legacy claim statuses with `SOURCE_OVERLAP_FOUND`, `NUMERIC_CONFLICT_DETECTED`, `INSUFFICIENT_EVIDENCE`, `SOURCE_CONFLICT`, `MANUALLY_CONFIRMED`, and protected `INDEPENDENTLY_VERIFIED` (never emitted automatically; rejected on manual PATCH with `400 VALIDATION_ERROR`). Fixed remaining `'missing_evidence'` default in `claimVerifier.ts` and `sqliteRepository.ts`, added legacy mapper normalization, and labeled overlap checks explicitly as NOT independent verification.
- **Research SSRF & DNS Rebinding Hardening (`packages/api/src/research/researchEngine.ts`, `packages/api/src/app.ts`):** Added `isBlockedIpAddress` (RFC1918, CGNAT/`100.100.100.200`, link-local/cloud metadata, IPv6 ULA/link-local/`fd00:ec2::254`, dotted & hex IPv4-mapped `::ffff:*`), pre-DNS obfuscated integer/hex/octal IPv4 rejection, encoded-bypass/userinfo/port filtering, all-record DNS validation (`validateAndResolvePublicHost`), TOCTOU-defeating socket-pinned HTTP/HTTPS requests (`performPinnedRequest` with IPv6 bracket stripping & SNI), HTTPS→HTTP downgrade blocking, `max 3` manual redirects, streaming `512 KB` byte cap, and `redactString` in `sanitizeUntrustedExcerpt`.
- **Provider Privacy Redaction (`packages/api/src/ai/{aiGateway,providerAdapter}.ts`):** Wrapped `buildGovernedPrompt` and `buildSafeSkillPrompt` outputs with `redactString` to strip OAuth tokens, bearer headers, API keys, and DB credentials before outbound requests.
- **Verification:** Added `phase4_1Hardening.test.ts` (5 suites) and updated `phase4ContentEngine.test.ts`; `pnpm typecheck` (exit `0`), `pnpm build` (`index-f2qbkqCi.js`, `345.72 kB`, exit `0`), `pnpm test` (`33/33` across `7` files), `e2e-smoke.cjs` (`WORKER_EXIT: 0`, `ELECTRON_EXIT: 0`), and bundle secret scan (`0` real secrets) all passed.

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
