# INTEGRATIONS.md — External APIs, OAuth & Quota Governance

## 1. Google OAuth 2.0 & YouTube Data API v3 (Phase 2)

- **Flow:** Official Google OAuth 2.0 Web Server Application flow (`https://accounts.google.com/o/oauth2/v2/auth`, `https://oauth2.googleapis.com/token`, `https://oauth2.googleapis.com/revoke`).
- **Required Server Environment Variables (never exposed to Desktop UI):**
  - `GOOGLE_CLIENT_ID=<your-google-oauth-client-id.apps.googleusercontent.com>`
  - `GOOGLE_CLIENT_SECRET=<your-google-oauth-client-secret>`
  - `GOOGLE_REDIRECT_URI=http://127.0.0.1:4000/api/v1/youtube/oauth/callback` *(or `https://<render-api-host>/api/v1/youtube/oauth/callback`)*
  - `GOOGLE_OAUTH_TESTING_MODE=true` *(set `false` only after moving OAuth Consent Screen out of Testing)*
- **Minimal Scope Policy (Phases 2–7.1):**
  - Phase 2 baseline requests `https://www.googleapis.com/auth/youtube.readonly` (`1` quota unit per `channels.list?part=snippet,statistics,status&mine=true` call).
  - Phase 7 incremental authorization requests `https://www.googleapis.com/auth/youtube.upload` only when invoked (`includeUploadScope: true`, preserving granted scopes via `include_granted_scopes=true`). Broader scopes such as `youtube.force-ssl` are not requested (`playlistItems.insert` stays deferred safely).
  - Quota tracking enforces both official pools resetting daily at **Midnight Pacific Time (`America/Los_Angeles`, DST-safe UTC conversion)**:
    - **General Quota Pool (`10,000` units/day):** safety cap `YOUTUBE_DAILY_QUOTA_LIMIT=9000` (`channels.list=1`, `videos.list=1`, `thumbnails.set=50`). Exhaustion pauses active Autopilot/automation safely instead of retrying blindly.
    - **Isolated `videos.insert` Bucket (`100` calls/day):** safety cap `YOUTUBE_DAILY_UPLOAD_LIMIT=10` (clamped `<= 100`). Never assumes future API methods share unchanged quota costs.
    - **V1 Single-Owner Personal Restriction & Kill Switch:** `YOUTUBE_LIVE_PUBLISHING_ENABLED=false` by default; public immediate publishing is disabled in `NODE_ENV=development`. V1 OAuth & upload integration is strictly limited to the personal owner's own verified channel(s); future SaaS distribution cannot reuse V1's OAuth project model without separate compliance architecture.
  - **YouTube API Terms & Privacy Links:** https://www.youtube.com/t/terms and https://policies.google.com/privacy are linked in-app (`Privacy & Terms`) and backed by persistent `user_consent_records`. See [PRIVACY_POLICY.md](file:///c:/Users/PC/Desktop/ITACHI%20AUTOTUBE%20AI/PRIVACY_POLICY.md) and [TERMS_OF_SERVICE.md](file:///c:/Users/PC/Desktop/ITACHI%20AUTOTUBE%20AI/TERMS_OF_SERVICE.md).
- **Authoritative Channel Identity:**
  - Verified strictly from `channels.list` with `mine=true` (`items[0].id`). User-entered channel names or URLs are never treated as authorization proof, and upload jobs reject `CHANNEL_MISMATCH` if the verified channel changes.
- **Connection Lifecycle States:**
  - `DISCONNECTED`, `AUTHORIZATION_PENDING`, `CONNECTED`, `TOKEN_REFRESH_REQUIRED`, `REAUTHORIZATION_REQUIRED`, `PERMISSION_DENIED`, `PROVIDER_UNAVAILABLE`, `ERROR`.

## 2. Google OAuth Testing Mode Implications (Official Policy)

1. **Tester Restrictions:** While the Google Cloud OAuth Consent Screen publishing status is **Testing**, only explicitly listed test user Google accounts can authorize access.
2. **7-Day Refresh Token Expiration:** Refresh tokens issued by an external app in **Testing** status expire automatically after **7 days** (`invalid_grant`). AutoTube AI detects `invalid_grant`, transitions the channel to `REAUTHORIZATION_REQUIRED` (`refreshTokenStatus = 'revoked'`), logs `OAUTH_REFRESH_INVALID_GRANT`, and clears stale tokens without pretending persistent unattended access.
3. **Production / Verification:** Moving the consent screen to **In production** removes the 7-day testing expiration (and Google OAuth App Verification is required for sensitive/restricted scopes such as `youtube.upload`). Never bypass Google verification policies.
4. **Live Status in Current Environment:** Phase 2 OAuth, Phase 7 upload/scheduling, and Phase 8 YouTube Analytics v2 (`yt-analytics.readonly` via `includeAnalyticsScope: true`) are implemented and mocked-provider verified (`youtubeOAuth.test.ts`, `phase7YoutubePublishing.test.ts`, `phase8AnalyticsAndCredentials.test.ts`); live Google account connection, YouTube uploading, and Analytics retrieval remain **`REQUIRES AUTHORIZATION`** until Google Cloud OAuth credentials are configured and `YOUTUBE_LIVE_PUBLISHING_ENABLED=true` is explicitly enabled.

## 3. AutoTube Credential Center & Failover Governance (Phase 8)
- See [CREDENTIAL_CENTER.md](CREDENTIAL_CENTER.md), [CREDENTIAL_VAULT.md](CREDENTIAL_VAULT.md), [PROVIDER_SELECTION.md](PROVIDER_SELECTION.md), and [ANALYTICS_ENGINE.md](ANALYTICS_ENGINE.md) for the allowlisted 14-entry `INTEGRATION_CATALOGUE`, official link verification (`ALLOWLISTED_OFFICIAL_HOSTS`), key-versioned AES-256-GCM vault, infrastructure secret separation, and INR 0 automatic failover engine.
