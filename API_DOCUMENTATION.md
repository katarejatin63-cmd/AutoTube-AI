# API_DOCUMENTATION.md — Cloud API Contracts (Phase 1)

Base path: `/api/v1` (plus `/api/health`). All authenticated routes require `Authorization: Bearer <sessionToken>`. Worker routes require `X-Worker-Token: <workerSecret>`.

## Public / Health Endpoints
- `GET /api/health` — Returns API status, storage driver (`postgres` or `sqlite-dev`), DB connectivity (`connected` / `error`), timestamp, and version. Never leaks connection strings or secrets.

## Authentication (`/api/v1/auth`)
- `GET /api/v1/auth/status` — Returns `{ initialized: boolean }` (whether an owner account exists) and current session validity if token provided.
- `POST /api/v1/auth/bootstrap` — One-time owner setup (`email`, `password` >= 12 chars). Blocked with `409 Conflict` once an owner user already exists.
- `POST /api/v1/auth/login` — Authenticates owner, returns Bearer session token + sanitized user object. Rate-limited.
- `POST /api/v1/auth/logout` — Revokes current session token.
- `GET /api/v1/auth/me` — Returns authenticated owner profile.

## Channels (`/api/v1/channels`)
- `GET /api/v1/channels` — List owner's configured YouTube channel profiles.
- `POST /api/v1/channels` — Create channel profile (niche, audience, language, duration, style, schedule, restrictions). Defaults `connection_status = 'disconnected'`, `publishing_mode = 'approval'`.
- `PATCH /api/v1/channels/:id` — Update channel configuration & automation preferences.
- `DELETE /api/v1/channels/:id` — Remove channel configuration (cascades owned drafts/settings per schema).

## Tasks & Orchestration (`/api/v1/tasks`)
- `GET /api/v1/tasks` — List workflow tasks with state filter & event logs (`JOB_EVENTS`).
- `POST /api/v1/tasks` — Queue a new task (`channelId`, `objective`, `triggerSource`, `idempotencyKey`). Enforces state machine (`QUEUED`) and deduplicates by `idempotencyKey`.
- `POST /api/v1/tasks/:id/cancel` — Cancel a non-terminal task (`CANCELLED`).

## Automation Control (`/api/v1/automation`)
- `POST /api/v1/automation/:channelId/pause` — Immediately pauses channel automation and records reason.
- `POST /api/v1/automation/:channelId/resume` — Resumes automation only if mode rules allow (never forces YouTube OAuth connection).

## Workers (`/api/v1/workers`)
- `GET /api/v1/workers` — Owner-authenticated list of registered workers and heartbeat freshness.
- `POST /api/v1/workers/heartbeat` — Worker-token authenticated heartbeat (`workerId`, `environment`, `ffmpegVersion`, `capabilities`).
- `POST /api/v1/workers/lease` — Worker-token authenticated atomic claim of next `QUEUED` task (Phase 1 supports health/probe verification tasks cleanly).

## AutoTube Shield (`/api/v1/shield`)
- `GET /api/v1/shield/events` — Owner-authenticated view of recent `SECURITY_EVENTS` (blocked auth attempts, rate limits, validation rejects, startup checks).
