# STATUS.md — Live Implementation Status

**Last Updated:** 2026-12-25 (Phase 4.1 Hardening)
**Current Branch:** `main`
**Allowed States:** `NOT STARTED`, `IN DEVELOPMENT`, `PROTOTYPE`, `IMPLEMENTED`, `FUNCTIONALLY VERIFIED`, `BLOCKED`, `REQUIRES AUTHORIZATION`

## Feature Matrix

| Component | Status | Notes / Verification Evidence |
|---|---|---|
| Phase 0 Audit & Official Cloud Docs Verification | FUNCTIONALLY VERIFIED | Render, GitHub Actions, Cloudflare, Supabase, Neon, Backblaze B2, Google OAuth, Gemini Free Tier, and OpenRouter `:free` policies verified against official docs. |
| Production DB Safety & Migrations (`001`–`005`) | IMPLEMENTED (PostgreSQL) / FUNCTIONALLY VERIFIED (Safety Guards & SQLite Dev) | Migration `005_ai_gateway_research_scripts.sql` mirrored in SQLite dev/test (default claim status updated to `INSUFFICIENT_EVIDENCE` / `deterministic_source_overlap_not_independent_verification`); live PostgreSQL execution pending `DATABASE_URL`. |
| Controlled Owner Bootstrap & AutoTube Shield | FUNCTIONALLY VERIFIED | Provisioning secret bootstrap, atomic locks, `scrypt` sessions, CORS/rate-limit/worker/scheduler guards, SSRF/DNS-pinning guards, prompt privacy redaction, billing blocks, and log redaction verified. |
| Google OAuth 2.0 & YouTube Channel Identity | IMPLEMENTED (Mocked Tests Pass) / REQUIRES AUTHORIZATION (Live Google) | Mocked OAuth suite (`5/5` tests) passes; live Google credentials unset. |
| Channel Brain, Memory & Duplicate Detection | FUNCTIONALLY VERIFIED (Local SQLite) | Rich profiles, 10 memory categories, immutable corrections, Hindi-safe `\p{M}` normalization, and `409` duplicate guard verified; `SemanticEmbeddingAdapter` remains `NOT_CONFIGURED`. |
| GitHub AI Skills Inspector & Registry | IMPLEMENTED (Mocked GitHub Fetch Verified) | Declarative skill execution routes through `AiProviderGateway` with explicit `outputOrigin` and secret redaction. Live GitHub network fetch unexecuted in offline tests. |
| Zero-Cost AI Provider Gateway & Governance (Phase 4.1) | IMPLEMENTED (Offline/Mock-Verified) / **`BLOCKED`** (Live External Inference) | `NullFreeAiProvider` is the unconditional default (`availabilityState: 'BLOCKED'`). `gemini_free_tier` and `openrouter_free` stay `DISABLED_PENDING_COMPLIANCE` unless `AI_EXTERNAL_PROVIDERS_VERIFIED=true`. `402` persistent block, `429` retry/quota, timeout, token budget, and prompt secret redaction verified offline. |
| Source-Aware Research Engine (`HTML`/`RSS`/Refs) | FUNCTIONALLY VERIFIED (Offline Adversarial Tests) | Hardened SSRF/metadata/IPv6-mapped/obfuscated-IP checks, DNS-all validation, socket-pinned TOCTOU defense (`performPinnedRequest`), manual redirect policy (`max 3`, no HTTPS→HTTP downgrade), `512 KB` streaming cap, SHA-256 checksums, outdated flags, and credential+injection stripping verified. |
| Topic Planner, Script Studio, Storyboards & Claim Verifier | IMPLEMENTED (Fixture-Verified) / **`BLOCKED`** (Live AI Generation) | Exact 6 `outputOrigin` values across API/DB/UI; failed inference never writes `completed` history; exact 6 claim statuses (`SOURCE_OVERLAP_FOUND`, `NUMERIC_CONFLICT_DETECTED`, `SOURCE_CONFLICT`, `INSUFFICIENT_EVIDENCE`, `MANUALLY_CONFIRMED`, protected `INDEPENDENTLY_VERIFIED`); immutable script versions & DB restart persistence verified with local fixtures. |
| Desktop UI (`Electron 36.9.5` + React + Vite) | FUNCTIONALLY VERIFIED (Local Smoke) | `ContentStudioView` & `SkillsManagerView` display honest `outputOrigin` badges (incl. Research Session & Storyboard), `availabilityState`, and non-independent-verification claim notices (`345.72 kB` bundle, `0` real secrets, E2E smoke exit `0`). |
| Voice, Visuals, FFmpeg Studio, Publishing, Analytics, Advanced Shield | NOT STARTED | Planned for Phases 5–9 (not started; awaiting Phase 4.1 review). |
