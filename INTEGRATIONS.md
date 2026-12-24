# INTEGRATIONS.md — External APIs, OAuth & Quota Governance

## 1. Google OAuth 2.0 & YouTube Data API v3 (Phase 2)

- **Flow:** Official Google OAuth 2.0 Web Server Application flow (`https://accounts.google.com/o/oauth2/v2/auth`, `https://oauth2.googleapis.com/token`, `https://oauth2.googleapis.com/revoke`).
- **Required Server Environment Variables (never exposed to Desktop UI):**
  - `GOOGLE_CLIENT_ID=<your-google-oauth-client-id.apps.googleusercontent.com>`
  - `GOOGLE_CLIENT_SECRET=<your-google-oauth-client-secret>`
  - `GOOGLE_REDIRECT_URI=http://127.0.0.1:4000/api/v1/youtube/oauth/callback` *(or `https://<render-api-host>/api/v1/youtube/oauth/callback`)*
  - `GOOGLE_OAUTH_TESTING_MODE=true` *(set `false` only after moving OAuth Consent Screen out of Testing)*
- **Minimal Scope Policy (Phase 2):**
  - Requests only `https://www.googleapis.com/auth/youtube.readonly` (`1` quota unit per `channels.list?part=snippet,statistics,status&mine=true` call out of standard `10,000` daily units; API safety guard defaults to `YOUTUBE_DAILY_QUOTA_LIMIT=9000`).
  - Upload/publishing scopes (`youtube.upload`, etc.) are intentionally deferred until Phase 7.
- **Authoritative Channel Identity:**
  - Verified strictly from `channels.list` with `mine=true` (`items[0].id`). User-entered channel names or URLs are never treated as authorization proof.
- **Connection Lifecycle States:**
  - `DISCONNECTED`, `AUTHORIZATION_PENDING`, `CONNECTED`, `TOKEN_REFRESH_REQUIRED`, `REAUTHORIZATION_REQUIRED`, `PERMISSION_DENIED`, `PROVIDER_UNAVAILABLE`, `ERROR`.

## 2. Google OAuth Testing Mode Implications (Official Policy)

1. **Tester Restrictions:** While the Google Cloud OAuth Consent Screen publishing status is **Testing**, only explicitly listed test user Google accounts can authorize access.
2. **7-Day Refresh Token Expiration:** Refresh tokens issued by an external app in **Testing** status expire automatically after **7 days** (`invalid_grant`). AutoTube AI detects `invalid_grant`, transitions the channel to `REAUTHORIZATION_REQUIRED` (`refreshTokenStatus = 'revoked'`), logs `OAUTH_REFRESH_INVALID_GRANT`, and clears stale tokens without pretending persistent unattended access.
3. **Production / Verification:** Moving the consent screen to **In production** removes the 7-day testing expiration (and full Google OAuth verification may be required depending on scopes requested in later publishing phases). Never bypass Google verification policies.
4. **Live Status in Current Environment:** Provider-independent implementation and mocked OAuth regression tests are complete; live Google account connection remains **`REQUIRES AUTHORIZATION`** until the owner configures Google Cloud OAuth credentials.
