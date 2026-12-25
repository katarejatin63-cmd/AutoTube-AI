# API_DOCUMENTATION.md — Cloud API Contracts (Phase 3)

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
- `GET /api/v1/channels`, `GET /api/v1/channels/:id`, `POST /api/v1/channels`, `PATCH /api/v1/channels/:id`, `DELETE /api/v1/channels/:id` — Persists strategy, branding (`tagline`, `colorPalette`, `watermarkText`), `mainTopics`, `storytellingStructure`, and honest `profileSource` (server prevents unverified `verified_youtube` spoofing; never exposes `oauth_tokens_encrypted`).
- `POST /api/v1/channels/:id/automation/pause`, `POST /api/v1/channels/:id/automation/resume`.

## Channel Brain & Topic Deduplication (`/api/v1/brain`) *(Owner Auth)*
- `GET /api/v1/brain/:channelId/memory` *(optional `?category=&confirmationStatus=`)* — Lists stored channel memories with provenance & correction history.
- `POST /api/v1/brain/:channelId/memory` — Creates a provenance-tracked memory item (`201`).
- `PATCH /api/v1/brain/:channelId/memory/:memoryId/correct` — Updates content/confirmationStatus/confidence while appending prior state and `reason` to immutable `correctionHistory`.
- `DELETE /api/v1/brain/:channelId/memory/:memoryId` — Deletes stored memory.
- `GET /api/v1/brain/:channelId/topics` *(optional `?status=`)* — Lists recorded topic ideas.
- `POST /api/v1/brain/:channelId/topics/check` — Runs Unicode-safe deterministic lexical similarity (`comparisonMethod: 'deterministic_lexical_similarity'`, `semanticAdapterStatus: 'NOT_CONFIGURED'`) against topic history + memory and flags `topicsToAvoid` matches.
- `POST /api/v1/brain/:channelId/topics` — Blocks near-duplicates with `409 DUPLICATE_TOPIC_DETECTED` unless `overrideDuplicate=true` and `overrideReason` (`>= 3` chars) are provided (logged via `TOPIC_DUPLICATE_OVERRIDDEN`); syncs `approved`/`rejected`/`published` items into `channel_memory`.
- `DELETE /api/v1/brain/:channelId/topics/:ideaId`.

## GitHub AI Skills Manager (`/api/v1/skills`) *(Owner Auth)*
- `GET /api/v1/skills/providers/status` — Returns active `AiProviderStatus` (`not_configured`, `live_free_api`, or `deterministic_test_fixture` in test harness) and `costPolicy: 'INR_0_FREE_ONLY'`.
- `GET /api/v1/skills` — Lists inspected & pinned skills with licenses, permissions, dependencies, inspection findings, and revision change history.
- `GET /api/v1/skills/executions` *(optional `?skillId=&limit=`)* — Lists declarative skill execution audit records.
- `POST /api/v1/skills/register` — Validates GitHub URL (SSRF/path-traversal/size safe), resolves & pins 40-char commit SHA (`409 PINNED_COMMIT_CONFLICT` on silent update; `409 SKILL_NAME_CONFLICT` on cross-repo name collision), verifies license, runs static inspection, persists with `active: false` (`201`).
- `POST /api/v1/skills/:id/activate` — Activates only when `securityStatus === 'inspected_safe_declarative' && executionMode === 'declarative_prompt_only' && licenseVerified === true`; otherwise returns `403 SKILL_ACTIVATION_BLOCKED` and logs to AutoTube Shield.
- `POST /api/v1/skills/:id/deactivate`, `DELETE /api/v1/skills/:id`.
- `POST /api/v1/skills/:id/execute` — Executes active declarative skill via `AiInferenceProvider` using only channel context + confirmed memories (`403 SKILL_EXECUTION_BLOCKED` if inactive/unsupported, `503 AI_PROVIDER_NOT_CONFIGURED` / `PROVIDER_UNAVAILABLE` if unconfigured/unreachable).

## YouTube OAuth, Tasks, Workers, Scheduler & Shield
- `GET /api/v1/youtube/oauth/config-status`, `POST /api/v1/youtube/oauth/start`, `GET /api/v1/youtube/oauth/callback`, `POST /api/v1/youtube/channels/:id/verify`, `POST /api/v1/youtube/channels/:id/disconnect`
- `GET /api/v1/tasks`, `POST /api/v1/tasks`, `POST /api/v1/tasks/:id/cancel`
- `GET /api/v1/workers`, `POST /api/v1/workers/heartbeat`, `POST /api/v1/workers/lease`, `POST /api/v1/workers/tasks/:id/heartbeat`, `POST /api/v1/workers/tasks/:id/complete`
- `POST /api/v1/scheduler/tick`
- `GET /api/v1/shield/events`
