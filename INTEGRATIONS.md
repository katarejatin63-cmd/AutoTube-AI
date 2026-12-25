# INTEGRATIONS.md — External APIs, OAuth & Quota Governance

## 1. Google OAuth 2.0 & YouTube Data API v3 (Phase 2)

- **Flow:** Official Google OAuth 2.0 Web Server Application flow (`https://accounts.google.com/o/oauth2/v2/auth`, `https://oauth2.googleapis.com/token`, `https://oauth2.googleapis.com/revoke`).
- **Required Server Environment Variables (never exposed to Desktop UI):**
  - `GOOGLE_CLIENT_ID=<your-google-oauth-client-id.apps.googleusercontent.com>`
  - `GOOGLE_CLIENT_SECRET=<your-google-oauth-client-secret>`
  - `GOOGLE_REDIRECT_URI=http://127.0.0.1:4000/api/v1/youtube/oauth/callback` *(or `https://<render-api-host>/api/v1/youtube/oauth/callback`)*
  - `GOOGLE_OAUTH_TESTING_MODE=true` *(set `false` only after moving OAuth Consent Screen out of Testing)*
- **Minimal Scope Policy (Phases 2 & 7):**
  - Phase 2 baseline requests `https://www.googleapis.com/auth/youtube.readonly` (`1` quota unit per `channels.list?part=snippet,statistics,status&mine=true` call).
  - Phase 7 incremental authorization requests `https://www.googleapis.com/auth/youtube.upload` only when invoked (`includeUploadScope: true`, preserving granted scopes via `include_granted_scopes=true`). Broader scopes such as `youtube.force-ssl` are not requested (`playlistItems.insert` stays deferred safely).
  - Quota tracking enforces both official pools resetting daily at **Midnight Pacific Time (`America/Los_Angeles`)**:
    - **General Quota Pool (`10,000` units/day):** safety cap `YOUTUBE_DAILY_QUOTA_LIMIT=9000` (`channels.list=1`, `videos.list=1`, `thumbnails.set=50`).
    - **Isolated `videos.insert` Bucket (`100` calls/day):** safety cap `YOUTUBE_DAILY_UPLOAD_LIMIT=10` (clamped `<= 100`).
    - **Live Publishing Kill Switch:** `YOUTUBE_LIVE_PUBLISHING_ENABLED=false` by default; public immediate publishing is also disabled when `NODE_ENV=development`.
- **Authoritative Channel Identity:**
  - Verified strictly from `channels.list` with `mine=true` (`items[0].id`). User-entered channel names or URLs are never treated as authorization proof, and upload jobs reject `CHANNEL_MISMATCH` if the verified channel changes.
- **Connection Lifecycle States:**
  - `DISCONNECTED`, `AUTHORIZATION_PENDING`, `CONNECTED`, `TOKEN_REFRESH_REQUIRED`, `REAUTHORIZATION_REQUIRED`, `PERMISSION_DENIED`, `PROVIDER_UNAVAILABLE`, `ERROR`.

## 2. Google OAuth Testing Mode Implications (Official Policy)

1. **Tester Restrictions:** While the Google Cloud OAuth Consent Screen publishing status is **Testing**, only explicitly listed test user Google accounts can authorize access.
2. **7-Day Refresh Token Expiration:** Refresh tokens issued by an external app in **Testing** status expire automatically after **7 days** (`invalid_grant`). AutoTube AI detects `invalid_grant`, transitions the channel to `REAUTHORIZATION_REQUIRED` (`refreshTokenStatus = 'revoked'`), logs `OAUTH_REFRESH_INVALID_GRANT`, and clears stale tokens without pretending persistent unattended access.
3. **Production / Verification:** Moving the consent screen to **In production** removes the 7-day testing expiration (and Google OAuth App Verification is required for sensitive/restricted scopes such as `youtube.upload`). Never bypass Google verification policies.
4. **Live Status in Current Environment:** Phase 2 OAuth & Phase 7 upload/scheduling engine are implemented and mocked-provider verified (`youtubeOAuth.test.ts`, `phase7YoutubePublishing.test.ts`); live Google account connection and YouTube uploading remain **`REQUIRES AUTHORIZATION`** until Google Cloud OAuth credentials are configured and `YOUTUBE_LIVE_PUBLISHING_ENABLED=true` is explicitly enabled.
