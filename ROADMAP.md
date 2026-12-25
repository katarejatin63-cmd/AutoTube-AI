# ROADMAP.md — Phased Delivery Plan

| Phase | Milestone | Primary Deliverables | Current State |
|---|---|---|---|
| **Phase 0** | Existing Project Audit | Environment audit, free cloud feasibility, GitHub skill license review, stack selection | FUNCTIONALLY VERIFIED |
| **Phase 1** | Application Foundation | Monorepo, PostgreSQL schema & migrations, Cloud Express API + AutoTube Shield baseline, Owner auth, Channel Config CRUD, Task Queue & Worker Heartbeat, Electron + React Desktop UI | FUNCTIONALLY VERIFIED (Local) |
| **Phase 1.1** | Cloud Readiness, Worker Validation & Security Hardening | Production SQLite prohibition, official cloud doc recheck, atomic bootstrap, worker leases/retries, Cloudflare scheduler blueprint, storage adapters, real multi-scene subtitled MP4 render + FFprobe validation | FUNCTIONALLY VERIFIED (Local/Static) |
| **Phase 2** | YouTube Account Integration | Google OAuth 2.0 web-server flow, AES-256-GCM token vault, `channels.list?mine=true` verification, 8 connection states, quota tracking, Desktop UI Connected Channels | IMPLEMENTED (Mock-Verified; Live Google OAuth `REQUIRES AUTHORIZATION`) |
| **Phase 3** | Channel Brain & AI Skills | Channel Brain profile & branding, 10-category memory with corrections/deletion, Hindi-safe deterministic duplicate detection, SSRF-safe GitHub Skill Inspector, declarative-only registry, Desktop UI | IMPLEMENTED (Local/Mock-Verified; Live GitHub Fetch Optional) |
| **Phase 4** | AI Gateway, Research & Scriptwriting | Zero-cost `AiProviderGateway`, resource governance, persistent HTTP `402` billing block, HTML/RSS research engine, topic planner + dedup, Hindi/English/Hinglish immutable script versions, section regen, validated storyboards, Desktop `ContentStudioView` | IMPLEMENTED (Mock/Fixture-Verified; Live AI `BLOCKED`) |
| **Phase 4.1** | Compliance, Research Security & Output Trust Hardening | Unconditional `NullFreeAiProvider` default + `DISABLED_PENDING_COMPLIANCE` gate, exact 6 `outputOrigin` values (API/DB/UI), exact 6 claim statuses + anti-spoof guard (`INDEPENDENTLY_VERIFIED`), hardened SSRF/DNS-pinning/redirect/size defenses, prompt privacy redaction, 33/33 test suite | FUNCTIONALLY VERIFIED (Offline/Mock/Fixture; Live AI Inference remains **`BLOCKED`**) |
| **Phase 5** | Voice & Visual Production | Piper/Kokoro TTS adapters, subtitle timing (SRT/ASS), Wikimedia/NASA/Pexels/SVG visual provenance | NOT STARTED |
| **Phase 6** | FFmpeg Video Studio | GitHub Actions / Linux FFmpeg composition templates, Ken Burns/pan/zoom, audio norm, QA verification gate, thumbnails | NOT STARTED |
| **Phase 7** | Publishing Automation | Approval Mode preview/approve, Autopilot policy guardrails, resumable YouTube upload, idempotency, calendar | NOT STARTED |
| **Phase 8** | Analytics Intelligence | YouTube Analytics API retrieval, historical comparisons, careful Channel Brain learning updates | NOT STARTED |
| **Phase 9** | AutoTube Shield Advanced | Firewall rules dashboard, anomaly detection, active sessions, audit viewer, worker isolation checks | NOT STARTED |
| **Phase 10** | Final Hardening | Long-duration render recovery, Windows Electron installer packaging, live cloud E2E tests | NOT STARTED |
