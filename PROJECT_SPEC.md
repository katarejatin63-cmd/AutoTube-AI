# PROJECT_SPEC.md — Active Requirements & Binding Owner Decisions

## Binding Constraints
- **Product:** AutoTube AI — Personal Autonomous YouTube Intelligence & Video Production System (SaaS-ready modular data boundaries, V1 single primary owner).
- **Execution Environment:** Cloud server API + Ephemeral Cloud rendering worker; Desktop app (Electron + React + Vite) is strictly a control UI.
- **Video Format:** Faceless AI videos rendered via FFmpeg (`16:9` landscape & `9:16` vertical/Shorts, CPU-based `ECO` and `STANDARD` profiles).
- **Publishing Modes:** Approval Mode (default) and explicitly authorized bounded Autopilot Mode (`AutopilotPolicySchema`, disabled by default; requires `CONNECTED` YouTube channel with `youtube.upload` scope).
- **Budget:** ₹0 target. Paid subscriptions, paid AI models, paid search APIs, paid TTS/image/rendering APIs, paid GPU servers, paid storage upgrades, paid quota increases, automatic cloud billing, and Docker are strictly prohibited.
- **Security:** AutoTube Shield layered defense + controlled provisioning bootstrap + incremental minimal YouTube OAuth scopes (`youtube.readonly` + incremental `youtube.upload`) + declarative-only GitHub skills + zero-cost AI gateway + DNS-pinned SSRF research + magic-byte/SVG media guards + FFmpeg argument-array isolation/`textfile=` overlays + strict FFprobe QA gating + encrypted YouTube resumable session URIs & 10-point upload preconditions (Phases 1–7).

## Operating Pipeline
`UNDERSTAND -> RESEARCH -> PLAN -> GENERATE -> RENDER -> VERIFY -> AUTHORIZE -> PUBLISH -> ANALYZE -> IMPROVE`

## Non-Negotiable Engineering Rules
- No placeholder features, fake progress bars, simulated upload percentages, or fixtures presented as live AI-generated or live published content.
- `NullFreeAiProvider`, `NullVoiceProvider`, `NullVisualProvider`, and `NullSubtitleProvider` (ASR) remain safe `BLOCKED` defaults until compliant zero-cost providers exist.
- Synthetic tones/graphics and fixture-rendered MP4s are explicitly labeled `ORIGINAL_FIXTURE`. Poster frames extracted from MP4s are **never** labeled AI-generated thumbnails.
- Render jobs **cannot** enter `READY` without an existing validated output asset, matching SHA-256 checksum, and passing `FFprobeQaReport`.
- Remote cloud rendering remains explicitly `UNVERIFIED` until a deployed GitHub Actions runner executes a real render job.
- YouTube upload and publication scheduling (Phase 7) are implemented and verified against mocked Google API transports; live publishing remains **disabled** (`YOUTUBE_LIVE_PUBLISHING_ENABLED=false`) and **`REQUIRES AUTHORIZATION`** until Google OAuth & cloud infrastructure are provisioned. Public immediate publishing is also blocked in `NODE_ENV=development`. Analytics & learning updates belong to Phase 8 and have **not** begun.
