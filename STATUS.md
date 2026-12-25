# STATUS.md — Live Implementation Status

**Last Updated:** 2026-12-25
**Current Branch:** `main`
**Allowed States:** `NOT STARTED`, `IN DEVELOPMENT`, `PROTOTYPE`, `IMPLEMENTED`, `FUNCTIONALLY VERIFIED`, `BLOCKED`, `REQUIRES AUTHORIZATION`

## Feature Matrix

| Component | Status | Notes / Verification Evidence |
|---|---|---|
| Phase 0 Audit & Official Cloud Docs Verification | FUNCTIONALLY VERIFIED | Render, GitHub Actions, Cloudflare, Supabase, Neon, Backblaze B2, Google OAuth, Gemini Free Tier, and OpenRouter `:free` policies verified against official docs. |
| Production DB Safety & Migrations (`001`–`005`) | IMPLEMENTED (PostgreSQL) / FUNCTIONALLY VERIFIED (Safety Guards & SQLite Dev) | Migration `005_ai_gateway_research_scripts.sql` adds 9 Phase 4 tables mirrored in SQLite dev/test alongside `video_projects`; live PostgreSQL execution pending `DATABASE_URL`. |
| Controlled Owner Bootstrap & AutoTube Shield | FUNCTIONALLY VERIFIED | Provisioning secret bootstrap, atomic locks, `scrypt` sessions, CORS/rate-limit/worker/scheduler guards, SSRF guards, billing blocks, and log redaction verified. |
| Google OAuth 2.0 & YouTube Channel Identity | IMPLEMENTED (Mocked Tests Pass) / REQUIRES AUTHORIZATION (Live Google) | Mocked OAuth suite (`5/5` tests) passes; live Google credentials unset. |
| Channel Brain, Memory & Duplicate Detection | FUNCTIONALLY VERIFIED (Local SQLite) | Rich profiles, 10 memory categories, immutable corrections, Hindi-safe `\p{M}` normalization, and `409` duplicate guard verified; `SemanticEmbeddingAdapter` remains `NOT_CONFIGURED`. |
| GitHub AI Skills Inspector & Registry | IMPLEMENTED (Mocked GitHub Fetch Verified) | Now routes declarative skill execution directly through governed `AiProviderGateway`. Live GitHub network fetch unexecuted in offline tests. |
| Zero-Cost AI Provider Gateway & Governance | IMPLEMENTED (Mock-Verified) / `BLOCKED` (Live Free Key Unset) | `NullFreeAiProvider` active default; `GeminiFreeAiProvider` (requires `GEMINI_FREE_TIER_CONFIRMED=true` + valid model ID) and `OpenRouterFreeAiProvider` (`:free`/`openrouter/free` only) pass mock tests covering `402` persistent block, `429` retry/quota, timeout, token budget, and secret redaction. Live inference requires owner provisioning a free API key. |
| Source-Aware Research Engine (`HTML`/`RSS`/Refs) | FUNCTIONALLY VERIFIED (Mocked Fetch / Local DB) | SSRF blocking, redirect validation, HTML/RSS extraction, SHA-256 checksums, outdated flags, prompt-injection stripping, and honest access limitations verified. |
| Topic Planner, Script Studio, Storyboards & Claim Verifier | IMPLEMENTED (Fixture-Verified) / `REQUIRES AUTHORIZATION` (Live AI Generation) | Confirmed-only memory prompts, duplicate candidate blocking (`409`), immutable script versions (`approved` never overwritten), section regen, validated storyboards + variance %, malformed JSON rejection (`502`), and deterministic source-overlap claim verification (including numeric mismatch -> `conflicting`) verified with local fixtures + DB restart persistence. |
| Desktop UI (`Electron 36.9.5` + React + Vite) | FUNCTIONALLY VERIFIED (Local Smoke) | Added `ContentStudioView` wired to `/api/v1/ai/*` and `/api/v1/content/*` (`343.88 kB` bundle, zero leaked secrets, Electron E2E smoke exit `0`). |
| Voice, Visuals, FFmpeg Studio, Publishing, Analytics, Advanced Shield | NOT STARTED | Planned for Phases 5–9. |
