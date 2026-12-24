# CHANGELOG.md

## [0.2.0] — Phase 2 YouTube OAuth 2.0 & Channel Integration (2026-12-24)
- **Security Pre-Flight Fix:** Added `OWNER_BOOTSTRAP_SECRET` (`X-Bootstrap-Token` validated via `crypto.timingSafeEqual`) to prevent unauthorized visitor takeover of first-owner registration; extended log redactor for Google `1//*` refresh tokens and `4/*` authorization codes.
- **Database Migration `003_youtube_oauth.sql`:** Added verified YouTube identity metadata, 8 explicit connection states (`DISCONNECTED`, `AUTHORIZATION_PENDING`, `CONNECTED`, `TOKEN_REFRESH_REQUIRED`, `REAUTHORIZATION_REQUIRED`, `PERMISSION_DENIED`, `PROVIDER_UNAVAILABLE`, `ERROR`), single-use `oauth_states`, and `api_quota_usage`.
- **Google OAuth 2.0 & YouTube Identity Service:** Implemented server-side web-server OAuth flow (`youtube.readonly` minimal scope), AES-256-GCM refresh/access token vaulting, silent refresh, `invalid_grant` reauthorization transitions, `channels.list?mine=true` authoritative channel verification, remote token revocation + disconnect cleanup, and daily YouTube API quota tracking.
- **Desktop UI & Electron Bridge:** Added Provisioning Token field to `AuthGate`, restricted Electron `shell.openExternal` to `https://accounts.google.com`, and upgraded `ChannelsView` with Connect/Reconnect, Verify Health, Disconnect, granted scopes, refresh-token health, API quota usage, and Google Testing-mode notice.
- **Verification:** Added 5 mocked Google OAuth integration/security test suites (`youtubeOAuth.test.ts`); `pnpm typecheck`, `pnpm build`, `pnpm test` (`18/18`), and Electron E2E smoke test all passed.

## [0.1.1] — Phase 1.1 Cloud Readiness, Worker Validation & Security Hardening (2026-12-24)
- Enforced production PostgreSQL requirements, atomic owner bootstrap, task leases/retries/recovery, scheduler quotas, storage adapters, and real FFmpeg/FFprobe synthetic MP4 verification.

## [0.1.0] — Phase 0 Audit & Phase 1 Application Foundation (2026-12-24)
- Initialized greenfield monorepo, core documentation, schema `001`, Cloud API, AutoTube Shield baseline, worker probe, and Electron control centre.
