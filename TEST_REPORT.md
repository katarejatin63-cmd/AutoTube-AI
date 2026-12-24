# TEST_REPORT.md — Executable Acceptance & Phase 2 Verification Log

Tests are recorded **only after execution** with exact environment, command, expected outcome, observed output, and limitations.

## Execution Environment (2026-12-24, Phase 2 Post-Edit)
- **Host OS:** Microsoft Windows 10 (`Win32NT 10.0.19045.0`, `x64`)
- **Toolchain:** Node.js `v24.21.0`, pnpm `12.14.0`, FFmpeg `9.1-essentials_build-www.gyan.dev`, Electron `36.9.5`
- **Commands Executed After Final Code Edit:**
  - `pnpm typecheck` — passed (exit `0`) across `shared`, `api`, `worker`, `desktop` + `electron`.
  - `pnpm build` — passed (exit `0`) across all 4 packages (`dist/assets/index-CNMpAvb9.js` 277.21 kB, `build:electron` succeeded).
  - `pnpm test` — passed (**18/18 tests**): `@autotube/shared` (3/3), `@autotube/api` (12/12: `api.test.ts` 7/7 + `youtubeOAuth.test.ts` 5/5), `@autotube/worker` (3/3).
  - Live E2E Smoke (`node ".../scratch/e2e-smoke.cjs"`): Cloud API (`127.0.0.1:4567`, `sqlite-dev`) `200 ok`, `worker --once` `exit 0`, Windows Electron `36.9.5` `exit 0`.
  - Frontend Bundle Secret Scan (`apps/desktop/dist`): `0` secret values; `1` UI label reference (`OWNER_BOOTSTRAP_SECRET`) instructing admin where to read the provisioning token.

## Phase 2 Test Matrix (Mocked Google OAuth vs Live Authorization)

| Test / Requirement | Provider Mode | Status | Observed Evidence & Limitations |
|---|---|---|---|
| Controlled Provisioning Bootstrap (`X-Bootstrap-Token` + concurrency) | Real local API + DB | PASSED | Request without `X-Bootstrap-Token` rejected (`403 UNAUTHORIZED_BOOTSTRAP`); 5 simultaneous authorized calls yielded `1x 201` and `4x 409`. |
| Unconfigured Google OAuth Honesty | Real local API | PASSED | `GET /api/v1/youtube/oauth/config-status` returned `configured: false`; `/oauth/start` returned `503 OAUTH_NOT_CONFIGURED`. |
| Full OAuth Flow, Authoritative Channel ID, Encryption & State Replay | Mocked Google OAuth (`fetchImpl`) | PASSED (Mocked) | Exchanged code for tokens, validated `youtube.readonly`, verified `UC_AUTHORITATIVE_9988`, saved AES-256-GCM encrypted vault, incremented quota `+1`, rejected replayed callback (`400`), redacted all secrets/codes from logs and responses. |
| Invalid State, Missing Code, `access_denied`, Invalid Client, Missing Scope, Missing Refresh Token | Mocked Google OAuth (`fetchImpl`) | PASSED (Mocked) | Verified `INVALID_OAUTH_STATE` (`400`), `MISSING_AUTHORIZATION_CODE` (`400`), `PERMISSION_DENIED` (`403`), `TOKEN_EXCHANGE_FAILED` (`502` -> `ERROR`), scope rejection with revocation (`403`), and missing refresh token (`400` -> `REAUTHORIZATION_REQUIRED`). |
| Expired Token Refresh, Revoked `invalid_grant`, Unauthorized Disconnect & Revocation | Mocked Google OAuth (`fetchImpl`) | PASSED (Mocked) | Auto-refreshed expiring access token during `/verify`; `invalid_grant` moved channel to `REAUTHORIZATION_REQUIRED` (`revoked`); unauth disconnect returned `401`; authorized disconnect called `/revoke`, wiped vault/channel ID, paused automation, set `DISCONNECTED`. |
| DB Outage During Token Persistence | Mocked Google + Fault-Injected Repo | PASSED (Simulated Failure) | Callback returned `503`; channel never falsely transitioned to `CONNECTED`. |
| AT-04 & AT-31: Live Google OAuth Account Connection & Disconnection | Live Google OAuth | `REQUIRES AUTHORIZATION` | Not executed against live Google endpoints because `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` are not configured in workspace environment. |
| Phase 1 & 1.1 Regression Suite (`api.test.ts`, `shared.test.ts`, `worker.test.ts`) | Real local runtime + FFmpeg 9.1 | PASSED (13/13) | Preserved 100% pass rate across production DB safety, leases/retries, storage adapters, and real FFmpeg/FFprobe synthetic MP4 rendering. |
