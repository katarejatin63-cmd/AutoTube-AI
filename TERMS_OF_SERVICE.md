# TERMS_OF_SERVICE.md — AutoTube AI Terms of Service & Developer Policy Constraints

**Effective Policy Version:** `2026-12-26-v1`

---

## 1. Acceptance & Official Google/YouTube Agreements

Use of AutoTube AI's YouTube connection, scheduling, and publishing features constitutes agreement to:

1. **YouTube Terms of Service:** https://www.youtube.com/t/terms
2. **Google Privacy Policy:** https://policies.google.com/privacy
3. **AutoTube AI Privacy Policy:** See [PRIVACY_POLICY.md](file:///c:/Users/PC/Desktop/ITACHI%20AUTOTUBE%20AI/PRIVACY_POLICY.md)

---

## 2. Personal Single-Owner V1 Product Constraint

- **Single-Owner Personal Architecture:** AutoTube AI V1 operates strictly as a personal, single-owner automation application controlling only the owner's own officially verified YouTube channel(s).
- **No Shared Multi-User OAuth Upload Project:** Multi-user/multi-tenant YouTube uploading using a single shared personal Google Cloud OAuth project is prohibited. A future commercial SaaS offering **cannot** reuse the V1 personal upload authorization model without separate legal entity review, full Google OAuth App Verification, YouTube API Services compliance audit, and per-tenant project/consent architecture.

---

## 3. Publishing Authorization, Visibility & Automation Rules

- **Explicit Pre-Upload Confirmation (Approval Mode Default):** Every Approval Mode upload requires explicit owner review of Target Channel, Video Title, Description, Thumbnail, Explicit `privacyStatus` (`private | unlisted | public`), and optional Publication Schedule. Any material metadata or schedule edit prior to video creation invalidates prior approval (`WAITING_FOR_APPROVAL`) and revokes single-use approval tokens.
- **Bounded Autopilot Authorization:** Autopilot is disabled by default and requires explicit verified YouTube connection (`CONNECTED` + `youtube.upload`), active saved owner consent, explicit daily/weekly video caps, topic allowlists, duration limits, permitted local windows, automatic pause on token revocation (`invalid_grant`) or quota exhaustion or repeated failures, and instant `Pause Autopilot` revocation. Generic authorization does **not** grant unlimited or cross-channel publishing rights.
- **Visibility & Scheduling Rules:**
  - Every upload MUST explicitly declare `privacyStatus` (`private`, `unlisted`, or `public`).
  - Scheduled publication (`publishAt`) requires `privacyStatus === 'private'`, a valid future UTC-converted IANA timestamp, and a video not previously published (`PUBLISHED`).
  - Immediate `public` publishing is blocked in `NODE_ENV=development`.
  - Live publishing stays globally disabled while `YOUTUBE_LIVE_PUBLISHING_ENABLED=false` (default).

---

## 4. Zero-Cost & Quota Integrity

- AutoTube AI operates under a strict ₹0 additional-spending budget and honors YouTube Data API v3's `10,000` general units/day pool and `100` `videos.insert` calls/day bucket (resetting Midnight Pacific Time).
- Exhausted quotas pause/block operations safely without retry storms or paid quota/billing escalation.
