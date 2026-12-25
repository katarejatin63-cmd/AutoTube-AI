# API_DOCUMENTATION.md — Cloud API Contracts (Phase 4)

Base path: `/api/v1` (plus `/api/health`).
- Owner routes require `Authorization: Bearer <sessionToken>`.
- Bootstrap: `X-Bootstrap-Token` | Worker: `X-Worker-Token` | Scheduler: `X-Scheduler-Token`.

## AI Provider Gateway (`/api/v1/ai`) *(Owner Auth)*
- `GET /api/v1/ai/providers` — Lists configured/eligible free providers, model IDs, persistent billing blocks, daily/monthly usage & limits, and data-handling notes.
- `GET /api/v1/ai/usage?limit=` — Lists recent `ai_provider_usage` records.
- `POST /api/v1/ai/providers/:providerId/clear-block` — Explicitly clears a persistent HTTP `402` billing block (logged to AutoTube Shield).

## Content Studio, Research & Scripts (`/api/v1/content`) *(Owner Auth)*
- `GET /api/v1/content/:channelId/research` & `POST /api/v1/content/:channelId/research` — Collects public URLs, RSS/Atom feeds, and owner references safely; optionally synthesizes via AI Gateway.
- `GET /api/v1/content/:channelId/candidates` & `POST /api/v1/content/:channelId/candidates/generate` — Generates ranked, duplicate-checked topic candidates via AI Gateway.
- `PATCH /api/v1/content/:channelId/candidates/:candidateId` — Edit/approve/reject candidate; approving runs duplicate check (`409` unless overridden), syncs `content_ideas` + `confirmed` memory, and optionally creates a draft `video_projects` row.
- `GET /api/v1/content/:channelId/projects` & `POST /api/v1/content/:channelId/projects` — Lists/creates video projects.
- `GET /api/v1/content/projects/:projectId` — Returns project, immutable `scriptVersions`, `storyboards`, `claims`, and `history`.
- `POST /api/v1/content/projects/:projectId/scripts/generate` — Generates structured script version (Hindi/English/Hinglish) + runs deterministic source-overlap claim verification.
- `POST /api/v1/content/projects/:projectId/scripts/:versionId/regenerate-section` — Regenerates one section and saves a **new immutable draft version**.
- `POST /api/v1/content/projects/:projectId/scripts` — Saves manual owner edits as a new draft version (never overwrites approved scripts).
- `POST /api/v1/content/projects/:projectId/scripts/:versionId/approve` — Marks selected version `approved` (supersedes previous approved row without deleting it) and syncs `approved_content` memory.
- `POST /api/v1/content/projects/:projectId/storyboards/generate` — Generates validated storyboard scenes and computes `durationVariancePct`.
- `POST /api/v1/content/projects/:projectId/claims/verify` — Re-runs deterministic source-overlap verification against a selected `researchSessionId`.
- `PATCH /api/v1/content/projects/:projectId/claims/:claimId` — Resolves a claim as `qualified` or `excluded` with `resolutionNote`.
- `GET /api/v1/content/:channelId/history` — Lists channel generation history.

## Existing Endpoints (Phases 1–3)
- `/api/health`, `/api/v1/auth/*`, `/api/v1/channels/*`, `/api/v1/brain/*`, `/api/v1/skills/*` *(now routed through `AiProviderGateway`)*, `/api/v1/youtube/*`, `/api/v1/tasks/*`, `/api/v1/workers/*`, `/api/v1/scheduler/*`, `/api/v1/shield/*`.
