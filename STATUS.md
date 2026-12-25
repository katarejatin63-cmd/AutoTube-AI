# STATUS.md — Live Implementation Status

**Last Updated:** 2026-12-25
**Current Branch:** `main`
**Allowed States:** `NOT STARTED`, `IN DEVELOPMENT`, `PROTOTYPE`, `IMPLEMENTED`, `FUNCTIONALLY VERIFIED`, `BLOCKED`, `REQUIRES AUTHORIZATION`

## Feature Matrix

| Component | Status | Notes / Verification Evidence |
|---|---|---|
| Phase 0 Audit & Official Cloud Docs Verification | FUNCTIONALLY VERIFIED | Official Render, GitHub Actions, Cloudflare Workers/R2, Supabase, Neon, Backblaze B2, and Google OAuth/YouTube API limits documented. |
| Production DB Safety & Migrations (`001`–`004`) | IMPLEMENTED (PostgreSQL) / FUNCTIONALLY VERIFIED (Safety Guards & SQLite Dev) | Production startup verified to fail (`exit 1`) on SQLite or missing secrets; migration `004_channel_brain_and_skills.sql` adds Channel Brain & Skills tables/columns; live PostgreSQL execution pending `DATABASE_URL`. |
| Controlled Owner Bootstrap & AutoTube Shield | FUNCTIONALLY VERIFIED | Provisioning secret (`X-Bootstrap-Token`), atomic DB race protection, `scrypt` sessions, CORS/worker/scheduler/rate-limit enforcement, SSRF redirect guard, archive path traversal checks, and log redaction verified. |
| Google OAuth 2.0 Web-Server Flow & Token Vault | IMPLEMENTED (Mocked Tests Pass) / REQUIRES AUTHORIZATION (Live Google) | Verified against mocked Google endpoints (`5/5` tests). Live Google OAuth requires `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI`. |
| YouTube Channel Identity & Quota Tracking | IMPLEMENTED (Mocked Tests Pass) / REQUIRES AUTHORIZATION (Live API) | Authoritative `channels.list?mine=true` ID linking, `profileSource` honesty enforcement, 8 connection states, and `api_quota_usage` tracking verified with mocks. |
| Channel Brain & Persistent Memory (`004` + `/api/v1/brain/*`) | FUNCTIONALLY VERIFIED (Local SQLite) | Rich niche/topics/branding/storytelling profiles, 10 memory categories, confirmation status provenance, immutable correction history, and deletion persisted across DB restarts (`6/6` Phase 3 tests pass). |
| Deterministic Topic Normalization & Duplicate Detection | FUNCTIONALLY VERIFIED (Local/Deterministic) / NOT CONFIGURED (Semantic Embeddings) | Unicode-safe normalization (preserving Hindi `\p{M}` combining marks), lexical + trigram similarity checks against topic history and channel memory, avoided-topic warnings, `409` duplicate blocking, and audited owner overrides verified. `SemanticEmbeddingAdapter` honestly reports `NOT_CONFIGURED`. |
| GitHub AI Skills Inspector & Registry (`/api/v1/skills/*`) | IMPLEMENTED (Mocked GitHub Fetch Verified) | Validates `https://github.com/<owner>/<repo>`, blocks SSRF redirects and symlinks/path traversals, pins 40-char commits (`409` on silent overwrite, `409` on cross-repo collision), verifies permissive licenses, parses `SKILL.md` multi-line YAML lists, inspects `package.json`/`requirements.txt` and shell/env/prompt-override risks, and blocks non-declarative activation (`403 SKILL_ACTIVATION_BLOCKED`). Live GitHub API network call unexecuted in offline tests. |
| Provider-Independent Zero-Cost AI Adapter (`AiInferenceProvider`) | IMPLEMENTED (Unconfigured / Fixture Verified) / REQUIRES AUTHORIZATION (Live Free AI) | `NullFreeAiProvider` defaults to `503 AI_PROVIDER_NOT_CONFIGURED` cleanly; `DeterministicFixtureAiProvider` passes isolated confirmed-memory fixture tests without secret leaks. `GeminiFreeAiProvider` remains unconfigured without `GEMINI_API_KEY`. |
| Worker Leases, Retries & Ephemeral Scheduler | FUNCTIONALLY VERIFIED (Local/Mock) | Lease ownership, timeout recovery, max retry bounds, and zero-cost quota guard verified. Remote GitHub Actions dispatch pending repo push & secrets. |
| Artifact Storage Adapters & Cleanup Policy | FUNCTIONALLY VERIFIED (Local/Policy) | Supabase 50 MB limit guard, Backblaze B2 private adapter (`9 GB` safety cap), path-traversal check, and TTL cleanup verified. |
| Real FFmpeg Synthetic Render & FFprobe Validation | FUNCTIONALLY VERIFIED (Local Windows FFmpeg 9.1) | Multi-scene subtitled MP4 (`h264` + `aac`) verified via `ffprobe` (`cloudRenderingExecuted: false` locally). |
| Desktop UI (Electron `36.9.5` + React + Vite) | FUNCTIONALLY VERIFIED (Local Smoke) | Added `ChannelBrainView` and `SkillsManagerView`, added `profileSource` badges in `ChannelsView`, updated `apiClient.ts` (`ApiClientError.details`), and verified Electron smoke boot (`315.31 kB` bundle, zero leaked secrets). |
| Research Engine, Script/Storyboard, Voice/Visuals, Studio, Publishing, Analytics, Advanced Shield | NOT STARTED | Planned for Phases 4–9. |
