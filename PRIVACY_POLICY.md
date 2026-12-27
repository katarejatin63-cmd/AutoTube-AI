# PRIVACY_POLICY.md — AutoTube AI Privacy Policy & YouTube API Data Disclosures

**Effective Policy Version:** `2026-12-26-v1`
**Application Model:** Personal Single-Owner V1 Deployment (`not` a shared multi-tenant SaaS upload portal)

---

## 1. Official Google & YouTube Policies

AutoTube AI integrates with **YouTube API Services** solely under owner authorization:

- **YouTube Terms of Service:** https://www.youtube.com/t/terms
- **Google Privacy Policy:** https://policies.google.com/privacy

By connecting a Google / YouTube account to AutoTube AI, the owner acknowledges that YouTube Terms of Service and Google Privacy Policy govern the API Services data accessed through Google LLC.

---

## 2. Information Accessed via YouTube API Services

1. **Channel Profile Metadata (`channels.list?mine=true`, read-only scope `youtube.readonly`):**
   - Verified YouTube Channel ID (`items[0].id`), channel title, handle (`customUrl`), thumbnail URL, and subscriber count.
2. **Owner-Authored Video Metadata & Thumbnails (incremental `youtube.upload` scope):**
   - Title, description, tags, category ID, language, explicit `privacyStatus` (`private | unlisted | public`), optional future `publishAt`, `madeForKids` declaration, rendered MP4 file bytes, and optional PNG/JPEG thumbnail bytes (`<= 2 MB`).
3. **Post-Upload Verification (`videos.list?part=status,processingDetails`):**
   - YouTube video ID, `uploadStatus`, `processingStatus`, `privacyStatus`, `publishAt`, and rejection reasons.
4. **Channel & Video Analytics (incremental `yt-analytics.readonly` scope, Phase 8):**
   - Aggregate channel views, watch time (`estimatedMinutesWatched`), average view duration, subscribers gained/lost, likes, comments, shares, daily series, per-video summaries, and optional `elapsedVideoTimeRatio` retention points via YouTube Analytics API v2 `reports.query` (no YouTube Studio scraping). Unavailable metrics such as `impressions`/`impressionCtr` remain `null` honestly.

AutoTube AI **does not** read private user emails, non-channel Drive/Gmail data, or request broad scopes such as `youtube.force-ssl` when `youtube.upload` or `yt-analytics.readonly` is sufficient. Integration API keys submitted in the Credential Center are encrypted at rest with key-versioned AES-256-GCM (`v2:<keyVersion>:`), scoped strictly to allowlisted backend callers with redacted `credential_access_audit` logs, never exposed in GET responses or frontend bundles, and excluded from AI skill execution contexts. Active owner sessions can be inspected and revoked immediately via AutoTube Shield (`/api/v1/shield/sessions/*`).

---

## 3. How Information Is Protected & Stored

- **AES-256-GCM Server Vault:** Google OAuth refresh tokens, short-lived access tokens, and Google's resumable `Location` session URIs are encrypted on the Cloud API server via `TOKEN_ENCRYPTION_KEY` (`AES-256-GCM`) in PostgreSQL (`youtube_channels.oauth_tokens_encrypted`, `youtube_upload_jobs.resumable_session_encrypted`).
- **Zero Renderer/Bundle Leakage:** OAuth client secrets, refresh tokens, access tokens, and resumable upload URLs are **never** sent to the Electron renderer, React frontend bundles, AI skills, or logs (enforced by recursive `redactSensitiveData`).
- **Consent Persistence (`user_consent_records`):** Stores explicit policy acceptance (`policyVersion`, connected channel, requested scopes, upload permissions, publishing mode, default visibility, scheduled acknowledgement, and retention window in days).

---

## 4. External Providers That Receive Data

| External Provider | Data Shared (Only When Configured & Authorized) | Purpose |
|---|---|---|
| **Google LLC / YouTube Data API v3** | OAuth tokens, channel `mine=true` queries, owner-approved `videos.insert` / `thumbnails.set`, `videos.list` verification | Identity check, video/thumbnail upload, status verification |
| **PostgreSQL Host (e.g., Supabase Free / Neon Free)** | Encrypted tokens, channel config, consent records, memory, scripts, jobs, redacted security logs | Persistent application state |
| **Artifact Storage (Local Temp Dev / Supabase Storage / Backblaze B2 Private)** | Rendered MP4s, thumbnails, subtitle files, fixture/owner assets | Cloud render staging & video delivery |
| **GitHub Actions & Cloudflare Cron** | Dispatch signals and worker-scoped render/upload job payloads (no OAuth secrets sent to browser) | Ephemeral cloud rendering & upload orchestration |

---

## 5. Data Retention, Disconnection & Deletion Rights

- **Configured Retention Window:** Operational content, scripts, assets, and publishing history follow the owner-configured `retentionDays` setting (default `90` days, configurable `7–3650` days).
- **Direct Inspection & Selective Deletion (`/api/v1/privacy/inventory` & `POST /api/v1/privacy/delete`):** The owner can inspect record counts and selectively delete:
  - Channel profiles
  - Stored OAuth tokens (attempts remote token revocation via `https://oauth2.googleapis.com/revoke` and clears local vault)
  - Analytics metrics
  - Channel Brain memory
  - Scripts, storyboards, research sessions & topic ideas
  - Media assets & render outputs (removes both DB rows and underlying storage objects)
  - Upload & publication history (excluding locked in-flight transfers)
- **Preserved Security Audit Trail:** Redacted AutoTube Shield `security_events` records (containing no OAuth tokens or secrets) remain preserved for incident forensics and audit accountability.
- **Honest External Deletion Notice:** Deleting data or disconnecting in AutoTube AI clears local records and attempts Google OAuth revocation, **but does not automatically delete videos or metadata already hosted by Google/YouTube**. Published or uploaded videos on YouTube must be removed directly inside YouTube Studio.
