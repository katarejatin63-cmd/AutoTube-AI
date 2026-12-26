# STATUS.md — Live Implementation Status

**Last Updated:** 2026-12-26 (Phase 7.1 YouTube API Compliance, Privacy, Consent & Publishing Hardening)
**Current Branch:** `main`
**Allowed States:** `NOT STARTED`, `IN DEVELOPMENT`, `PROTOTYPE`, `IMPLEMENTED`, `FUNCTIONALLY VERIFIED`, `BLOCKED`, `REQUIRES AUTHORIZATION`

## Feature Matrix

| Component | Status | Notes / Verification Evidence |
|---|---|---|
| Phase 0–1.1 Foundation & Cloud Hardening | FUNCTIONALLY VERIFIED (Local) | PG safety, atomic bootstrap, worker leases, storage adapters, AutoTube Shield baseline. |
| Phase 2 Google OAuth 2.0 & YouTube Identity | IMPLEMENTED (Mock-Verified) / `REQUIRES AUTHORIZATION` | Live Google OAuth credentials unset; incremental `youtube.upload` scope added in Phase 7. |
| Phase 3 Channel Brain & GitHub AI Skills | FUNCTIONALLY VERIFIED (Local SQLite) | Hindi-safe dedup, memory provenance, declarative-only GitHub skill inspector. |
| Phase 4–4.1 AI Gateway, Research & Script Studio | IMPLEMENTED (Offline/Mock) / **`BLOCKED`** (Live AI) | `NullFreeAiProvider` default; exact 6 `outputOrigin` & claim statuses; DNS-pinned SSRF guards. |
| Phase 5A Media Infrastructure (`media_assets`, `media_jobs`) | FUNCTIONALLY VERIFIED (Local/Fixture) / **`BLOCKED`** (Live TTS/Image/ASR) | Magic-byte/SVG security, Hindi UTF-8 SRT/VTT (no ASR), SHA-256 read integrity check, `MediaStudioView`. |
| Phase 6 FFmpeg Rendering Engine & QA Gate (`007`) | FUNCTIONALLY VERIFIED (Local FFmpeg 9.1 / Fixture) | Real Landscape `1280×720` (`94,970` B, `12/12` FFprobe checks, `0.00s` A/V drift) & Vertical `720×1280` (`57,767` B, `12/12` FFprobe checks, `0.00s` A/V drift) MP4s rendered with crisp `Nirmala UI` Hindi ASS subtitles, poster PNG extraction, and visually verified frames. |
| Phase 6.1 Cloud Infrastructure, Scheduler & Storage Readiness | **IMPLEMENTED & LOCALLY VERIFIED** / **`BLOCKED`** (Live Cloud Provisioning) | Compiled API/worker HTTP loopback E2E (`73,581` B Hindi `1280×720` MP4, `shaMatch: true`, `queuedCount: 0` post-sync), unreachable PG redaction & SQLite production block (`exit 1`), duplicate-dispatch cooldown, monthly worker-minute quota, expired-lease `409`, orphan cleanup, and mocked Supabase/B2 HTTPS verified. Live remote cloud remains **`UNVERIFIED / BLOCKED`**. |
| Phase 7–7.1 YouTube Upload, Compliance, Consent & Hardening (`008`–`009`) | **HARDENED & MOCK-VERIFIED** / **`REQUIRES AUTHORIZATION`** (Live YouTube) | `PRIVACY_POLICY.md`, `TERMS_OF_SERVICE.md`, in-app YouTube Terms/Google Privacy links, persistent `user_consent_records`, owner data inventory & selective deletion preserving audit logs, explicit `privacyStatus` requirement, approval snapshot SHA-256 & single-use `approvalToken` non-replay, auto-invalidation on metadata/schedule changes, V1 single-owner project restriction, token-revocation/quota Autopilot auto-pause (`56/56` Vitest pass). Live publishing remains disabled (`YOUTUBE_LIVE_PUBLISHING_ENABLED=false`) and `REQUIRES AUTHORIZATION`. |
| Desktop UI (`Electron 36.9.5` + React + Vite) | FUNCTIONALLY VERIFIED (Local Smoke) | Added `PrivacyComplianceView` (`Privacy & Terms`), allowlisted policy URL IPC, Pre-Upload Exact Summary confirmation modal in `PublishingCalendarView`; bundle `511.07 kB`, zero secret values in bundle, E2E smoke `exit 0`. |
| Analytics (P8), Advanced Shield (P9) | NOT STARTED | YouTube Analytics ingestion and Phase 8–9 deliverables have not begun. |
