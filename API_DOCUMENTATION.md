# API_DOCUMENTATION.md — Cloud API Contracts (Phase 1.1)

Base path: `/api/v1` (plus `/api/health`).
- Owner routes require `Authorization: Bearer <sessionToken>`.
- Worker routes require `X-Worker-Token: <WORKER_SHARED_SECRET>`.
- Scheduler routes require `X-Scheduler-Token: <SCHEDULER_SHARED_SECRET>`.

## Public / Health Endpoints
- `GET /api/health` — Returns `{ status: 'ok' | 'degraded', service, version, database: { driver, connected, error }, timestamp }`. Returns `503` on database outage; never exposes DB URLs or credentials.

## Authentication (`/api/v1/auth`)
- `GET /api/v1/auth/status` — Returns `{ initialized, authenticated, user }`.
- `POST /api/v1/auth/bootstrap` — Atomic transactional one-time owner setup (`email`, `password >= 12 chars`). Simultaneous or duplicate requests fail with `409 OWNER_ALREADY_EXISTS`.
- `POST /api/v1/auth/login` — Rate-limited owner login returning bearer token + sanitized profile.
- `POST /api/v1/auth/logout` — Revokes active session token hash.
- `GET /api/v1/auth/me` — Returns authenticated owner profile.

## Channels & Automation (`/api/v1/channels`)
- `GET /api/v1/channels`, `GET /api/v1/channels/:id`, `POST /api/v1/channels`, `PATCH /api/v1/channels/:id`, `DELETE /api/v1/channels/:id`
- `POST /api/v1/channels/:id/automation/pause` — Immediately pauses channel automation and persists reason.
- `POST /api/v1/channels/:id/automation/resume` — Resumes automation if allowed (`409` if `autopilot` requested while YouTube OAuth is `disconnected`).

## Tasks (`/api/v1/tasks`)
- `GET /api/v1/tasks` — Lists owner tasks + `JOB_EVENTS`.
- `POST /api/v1/tasks` — Queues authorized task (`system_probe`, `synthetic_ffmpeg_test`, etc.) deduplicated by `idempotencyKey`.
- `POST /api/v1/tasks/:id/cancel` — Transitions non-terminal task to `CANCELLED` and clears active lease.

## Workers (`/api/v1/workers`)
- `GET /api/v1/workers` *(Owner auth)* — Lists worker heartbeats and capabilities.
- `POST /api/v1/workers/heartbeat` *(Worker auth)* — Upserts worker status and FFmpeg version.
- `POST /api/v1/workers/lease` *(Worker auth)* — Reclaims expired leases first, then claims next `QUEUED` task with `leasedByWorkerId` and `leaseExpiresAt`.
- `POST /api/v1/workers/tasks/:id/heartbeat` *(Worker auth)* — Renews lease if caller owns active lease (`403 LEASE_OWNERSHIP_MISMATCH` otherwise).
- `POST /api/v1/workers/tasks/:id/complete` *(Worker auth)* — Completes leased task (`ANALYZED`, `FAILED`, `BLOCKED`, `RUNNING`), enforces lease ownership, and automatically requeues `retryable` failures up to `maxRetries`.

## Scheduler (`/api/v1/scheduler`)
- `POST /api/v1/scheduler/tick` *(Scheduler auth)* — Reclaims expired worker leases, runs TTL artifact cleanup, checks `MAX_DAILY_WORKER_RUNS` / `MAX_MONTHLY_WORKER_RUNS`, and dispatches GitHub Actions `workflow_dispatch` if queued tasks exist and GitHub credentials are configured.

## AutoTube Shield (`/api/v1/shield`)
- `GET /api/v1/shield/events` *(Owner auth)* — Returns Shield posture and recent `SECURITY_EVENTS`.
