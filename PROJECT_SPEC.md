# PROJECT_SPEC.md — Active Requirements & Binding Owner Decisions

## Binding Constraints
- **Product:** AutoTube AI — Personal Autonomous YouTube Intelligence & Video Production System (SaaS-ready modular data boundaries, strictly V1 single primary owner). **V1 Upload Project Restriction:** OAuth & YouTube upload authorization operates exclusively on the personal owner's own verified channel(s); multi-user upload sharing on a single OAuth project is prohibited, and any future SaaS edition cannot reuse V1's personal upload authorization model directly.
- **Execution Environment:** Cloud server API + Ephemeral Cloud rendering worker; Desktop app (Electron + React + Vite) is strictly a control UI.
- **Video Format:** Faceless AI videos rendered via FFmpeg (`16:9` landscape & `9:16` vertical/Shorts, CPU-based `ECO` and `STANDARD` profiles).
- **Publishing Modes:** Approval Mode (default, requires explicit owner review of Target Channel, Title, Description, Thumbnail, Explicit `privacyStatus`, & Schedule; material edits invalidate prior approval) and explicitly authorized bounded Autopilot Mode (`AutopilotPolicySchema`, disabled by default; requires `CONNECTED` YouTube channel with `youtube.upload` scope + active persistent consent).
- **Budget:** ₹0 target. Paid subscriptions, paid AI models, paid search APIs, paid TTS/image/rendering APIs, paid GPU servers, paid storage upgrades, paid quota increases, automatic cloud billing, and Docker are strictly prohibited.
- **Security & Compliance (Phases 1–8):** AutoTube Shield layered defense + controlled provisioning bootstrap + YouTube Terms (`https://www.youtube.com/t/terms`) & Google Privacy Policy (`https://policies.google.com/privacy`) disclosures + persistent owner consent (`user_consent_records`) + owner-confirmed selective data deletion (`POST /api/v1/privacy/delete`) preserving security audit logs + minimal incremental OAuth scopes (`youtube.readonly`, `youtube.upload`, `yt-analytics.readonly`) + key-versioned AES-256-GCM Credential Vault (`v1:` & `v2:<keyVersion>:`) separating infrastructure secrets from integration credentials + allowlisted `INTEGRATION_CATALOGUE` + ₹0 automatic failover engine + encrypted YouTube resumable URIs, explicit `privacyStatus`, approval snapshot SHA-256 digests, and single-use approval tokens.

## Operating Pipeline
`UNDERSTAND -> RESEARCH -> PLAN -> GENERATE -> RENDER -> VERIFY -> AUTHORIZE -> PUBLISH -> ANALYZE -> IMPROVE`

## Non-Negotiable Engineering Rules
- No placeholder features, fake progress bars, simulated upload percentages, or fixtures presented as live AI-generated or live published content.
- `NullFreeAiProvider`, `NullVoiceProvider`, `NullVisualProvider`, and `NullSubtitleProvider` (ASR) remain safe `BLOCKED` defaults until compliant zero-cost providers exist.
- Synthetic tones/graphics and fixture-rendered MP4s are explicitly labeled `ORIGINAL_FIXTURE`. Poster frames extracted from MP4s are **never** labeled AI-generated thumbnails.
- Render jobs **cannot** enter `READY` without an existing validated output asset, matching SHA-256 checksum, and passing `FFprobeQaReport`.
- Remote cloud rendering remains explicitly `UNVERIFIED` until a deployed GitHub Actions runner executes a real render job.
- YouTube upload and publication scheduling (Phase 7), Analytics Intelligence & Credential Center (Phase 8), and AutoTube Shield Advanced Security (Phase 9) are implemented and verified locally/against mocked transports; live publishing remains **disabled** (`YOUTUBE_LIVE_PUBLISHING_ENABLED=false`), live Google OAuth/Analytics/AI integrations remain **`REQUIRES AUTHORIZATION` / `BLOCKED`**, and cloud network firewall / edge WAF layers remain **`UNVERIFIED`**. Public immediate publishing is also blocked in `NODE_ENV=development`. Phase 8 analytics insights and Phase 9 threat/prompt-injection detections remain strictly deterministic rule-based. Do **not** claim zero vulnerabilities or security certifications.
