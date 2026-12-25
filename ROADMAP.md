# ROADMAP.md — Phased Delivery Plan

| Phase | Milestone | Primary Deliverables | Current State |
|---|---|---|---|
| **Phase 0** | Existing Project Audit | Environment audit, free cloud feasibility, GitHub skill license review, stack selection | FUNCTIONALLY VERIFIED |
| **Phase 1** | Application Foundation | Monorepo, PostgreSQL schema & migrations, Cloud Express API + AutoTube Shield baseline, Owner auth, Channel Config CRUD, Task Queue & Worker Heartbeat, Electron + React Desktop UI | FUNCTIONALLY VERIFIED (Local) |
| **Phase 1.1** | Cloud Readiness, Worker Validation & Security Hardening | Production SQLite prohibition, official cloud doc recheck, atomic bootstrap, worker lease ownership/recovery/retries, Cloudflare scheduler cron blueprint, zero-cost quota guardrails, storage adapters, real multi-scene subtitled MP4 render + FFprobe validation | FUNCTIONALLY VERIFIED (Local/Static) |
| **Phase 2** | YouTube Account Integration | Bootstrap provisioning secret hardening, Google OAuth 2.0 web-server flow, AES-256-GCM encrypted token vault, `channels.list?mine=true` authoritative verification, 8 connection states, token refresh & `invalid_grant` handling, revocation/disconnect, quota tracking, Desktop UI Connected Channels flow | IMPLEMENTED (Mock-Verified; Live Google OAuth `REQUIRES AUTHORIZATION`) |
| **Phase 3** | Channel Brain & AI Skills | Channel Brain profile & branding, 10-category persistent memory with correction history & deletion, Unicode/Hindi-aware deterministic lexical duplicate detection & owner overrides, SSRF-safe GitHub Skill Inspector (`SKILL.md` YAML parser, commit pinning, license check, malicious/executable gate), declarative execution & zero-cost AI provider adapter, Desktop UI views (`ChannelBrainView`, `SkillsManagerView`) | IMPLEMENTED (Local/Mock-Verified; Live GitHub Fetch & Live Free AI `REQUIRES AUTHORIZATION` / Optional Env) |
| **Phase 4** | AI Content Generation | Autonomous research engine with traceable source citations, CORTEX Deep Path vs Fast Path orchestration, multi-candidate topic ranking, original script & scene storyboard generation | NOT STARTED |
| **Phase 5** | Voice & Visual Production | Piper/Kokoro TTS adapters, subtitle timing (SRT/ASS), Wikimedia/NASA/Pexels/SVG visual provenance | NOT STARTED |
| **Phase 6** | FFmpeg Video Studio | GitHub Actions / Linux FFmpeg composition templates, Ken Burns/pan/zoom, audio norm, QA verification gate, thumbnails | NOT STARTED |
| **Phase 7** | Publishing Automation | Approval Mode preview/approve, Autopilot policy guardrails, resumable YouTube upload, idempotency, calendar | NOT STARTED |
| **Phase 8** | Analytics Intelligence | YouTube Analytics API retrieval, historical comparisons, careful Channel Brain learning updates | NOT STARTED |
| **Phase 9** | AutoTube Shield Advanced | Firewall rules dashboard, anomaly detection, active sessions, audit viewer, worker isolation checks | NOT STARTED |
| **Phase 10** | Final Hardening | Long-duration render recovery, Windows Electron installer packaging, live cloud E2E tests | NOT STARTED |
