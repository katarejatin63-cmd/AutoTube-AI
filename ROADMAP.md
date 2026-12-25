# ROADMAP.md — Phased Delivery Plan

| Phase | Milestone | Primary Deliverables | Current State |
|---|---|---|---|
| **Phase 0** | Existing Project Audit | Environment audit, free cloud feasibility, GitHub skill license review, stack selection | FUNCTIONALLY VERIFIED |
| **Phase 1** | Application Foundation | Monorepo, PostgreSQL schema & migrations, Cloud Express API + Shield baseline, Auth, Channel Config, Tasks, Desktop UI | FUNCTIONALLY VERIFIED (Local) |
| **Phase 1.1** | Cloud Readiness & Hardening | Production SQLite prohibition, atomic bootstrap, worker leases, Cloudflare Cron blueprint, storage adapters, synthetic MP4 test | FUNCTIONALLY VERIFIED (Local/Static) |
| **Phase 2** | YouTube Account Integration | Google OAuth 2.0 web-server flow, AES-256-GCM vault, `channels.list?mine=true`, 8 connection states, quota tracking | IMPLEMENTED (Mock-Verified; Live Google `REQUIRES AUTHORIZATION`) |
| **Phase 3** | Channel Brain & AI Skills | Channel Brain, 10-category memory + corrections, Hindi-safe dedup, SSRF-safe GitHub Skill Inspector, declarative-only registry | IMPLEMENTED (Local/Mock-Verified) |
| **Phase 4** | AI Gateway, Research & Scriptwriting | Zero-cost `AiProviderGateway`, resource governance, HTTP `402` billing block, HTML/RSS research, scripts, storyboards, `ContentStudioView` | IMPLEMENTED (Mock/Fixture-Verified; Live AI `BLOCKED`) |
| **Phase 4.1** | Compliance, Research Security & Output Trust | Unconditional `NullFreeAiProvider` default, exact 6 `outputOrigin` values, exact 6 claim statuses + anti-spoof guard, DNS-pinned SSRF | FUNCTIONALLY VERIFIED (Offline/Mock; Live AI `BLOCKED`) |
| **Phase 5A** | Voice, Visual & Media Infrastructure | Media interfaces, Null TTS/Image/ASR (`BLOCKED`), magic-byte/SVG sanitizer, Hindi SRT/VTT (no ASR), migration `006`, `MediaStudioView` | FUNCTIONALLY VERIFIED (Offline/Fixture; Live Providers `BLOCKED`) |
| **Phase 6** | Cloud FFmpeg Video Studio & QA Engine | 10-module `packages/worker/src/rendering/` engine, `ECO`/`STANDARD` `16:9` & `9:16` profiles, non-stretching aspect adaptation, `xfade`/`zoompan`/audio mix/EBU R128 `loudnorm`, Hindi Devanagari ASS subtitles, poster frame extraction, 12-check `FFprobeValidator`, migration `007`, `/api/v1/renders/*`, worker render-loop dispatch, `fonts-noto-core` GHA workflow, Desktop `VideoStudioView` | FUNCTIONALLY VERIFIED (Local FFmpeg 9.1 / Fixture; Remote Cloud Worker **`UNVERIFIED`**) |
| **Phase 7** | Publishing Automation | Approval Mode preview/approve, Autopilot policy guardrails, resumable YouTube upload, idempotency, calendar | NOT STARTED |
| **Phase 8** | Analytics Intelligence | YouTube Analytics API retrieval, historical comparisons, careful Channel Brain learning updates | NOT STARTED |
| **Phase 9** | AutoTube Shield Advanced | Firewall rules dashboard, anomaly detection, active sessions, audit viewer, worker isolation checks | NOT STARTED |
| **Phase 10** | Final Hardening | Long-duration render recovery, Windows Electron installer packaging, live cloud E2E tests | NOT STARTED |
