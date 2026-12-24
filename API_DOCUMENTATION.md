# API_DOCUMENTATION.md — Cloud API Contracts (Phase 2)

Base path: `/api/v1` (plus `/api/health`).
- Owner routes require `Authorization: Bearer <sessionToken>`.
- Bootstrap requires `X-Bootstrap-Token: <OWNER_BOOTSTRAP_SECRET>`.
- Worker routes require `X-Worker-Token: <WORKER_SHARED_SECRET>`.
- Scheduler routes require `X-Scheduler-Token: <SCHEDULER_SHARED_SECRET>`.

## Public / Health Endpoints
- `GET /api/health` — Returns `{ status: 'ok' | 'degraded', service, version, database: { driver, connected, error }, timestamp }`.

## Authentication (`/api/v1/auth`)
- `GET /api/v1/auth/status` — Returns `{ initialized, authenticated, user }`.
- `POST /api/v1/auth/bootstrap` *(Requires `X-Bootstrap-Token`)* — Atomic one-time owner creation (`403` on bad token, `409` once owner exists).
- `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`.

## Channels & Automation (`/api/v1/channels`)
- `GET /api/v1/channels`, `GET /api/v1/channels/:id`, `POST /api/v1/channels`, `PATCH /api/v1/channels/:id`, `DELETE /api/v1/channels/:id` — Returns sanitized `ChannelRecord` (never exposes `oauth_tokens_encrypted`).
- `POST /api/v1/channels/:id/automation/pause`, `POST /api/v1/channels/:id/automation/resume` (`409` if `autopilot` requested while `connectionStatus !== 'CONNECTED'`).

## YouTube OAuth 2.0 & Channel Verification (`/api/v1/youtube`)
- `GET /api/v1/youtube/oauth/config-status` *(Owner auth)* — Returns `{ configured, redirectUri, requiredScopes, testingMode, quota: { provider, dailyUnitsUsed, dailyUnitsLimit } }`.
- `POST /api/v1/youtube/oauth/start` *(Owner auth)* — Validates server OAuth config, generates single-use `state`, sets channel `AUTHORIZATION_PENDING`, returns `{ authorizationUrl, expiresAt }`.
- `GET /api/v1/youtube/oauth/callback` *(Google browser redirect; validated by single-use `state`)* — Validates state & scopes, exchanges code server-side, calls `channels.list?part=snippet,statistics,status&mine=true`, encrypts vault via AES-256-GCM, persists verified identity (`CONNECTED`), and renders safe HTML status page.
- `POST /api/v1/youtube/channels/:id/verify` *(Owner auth)* — Refreshes expiring/rejected access token cleanly (handling `invalid_grant` -> `REAUTHORIZATION_REQUIRED`), calls `channels.list?mine=true`, updates `lastVerifiedAt`.
- `POST /api/v1/youtube/channels/:id/disconnect` *(Owner auth)* — Calls `https://oauth2.googleapis.com/revoke`, clears encrypted vault & verified `channel_id`, transitions to `DISCONNECTED`, and pauses automation.

## Tasks, Workers, Scheduler & Shield
- `GET /api/v1/tasks`, `POST /api/v1/tasks`, `POST /api/v1/tasks/:id/cancel`
- `GET /api/v1/workers`, `POST /api/v1/workers/heartbeat`, `POST /api/v1/workers/lease`, `POST /api/v1/workers/tasks/:id/heartbeat`, `POST /api/v1/workers/tasks/:id/complete`
- `POST /api/v1/scheduler/tick`
- `GET /api/v1/shield/events`
