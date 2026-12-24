# TEST_REPORT.md — Executable Acceptance Test Log

Tests are recorded **only after execution** with exact environment, command, expected outcome, observed output, and limitations.

**Test Environment (2026-12-24):**
- Host OS: Microsoft Windows 10 (`Win32NT 10.0.19045.0`, `x64`)
- Runtime: Node.js `v24.21.0`, pnpm `12.14.0`, FFmpeg `9.1-essentials_build-www.gyan.dev`, Electron `36.9.5`
- Commands executed after final Phase 1 edit:
  - `pnpm typecheck` (passed, exit 0 across `shared`, `api`, `worker`, `desktop` + `electron`)
  - `pnpm build` (passed, exit 0 across all 4 packages)
  - `pnpm test` (passed: `@autotube/shared` 3/3, `@autotube/api` 5/5, `@autotube/worker` 2/2)
  - Isolated E2E smoke test (`node ".../scratch/e2e-smoke.cjs"`): launched compiled Cloud API (`127.0.0.1:4567`), ran `worker --once`, launched Windows Electron `36.9.5` (`--user-data-dir` isolated)

| Test ID | Description | Target Phase | Status | Evidence / Limitations |
|---|---|---|---|---|
| AT-01 | Desktop UI launches and communicates with Cloud API | Phase 1 | PASSED (Local API + Electron) | Electron `36.9.5` rendered `"AutoTube AI — Control Centre"`, exposed `window.autotubeDesktop`, and received `HTTP 200` `{ status: "ok" }` from `/api/health`. *Limitation:* Tested against local Express API with `sqlite-dev`, not yet deployed to Render/Supabase cloud. |
| AT-02 | Cloud API health and database connectivity verified | Phase 1 | PASSED (`sqlite-dev`) | `GET /api/health` returned `200` `{ status: "ok", database: { driver: "sqlite-dev", connected: true } }` in Vitest (`api.test.ts`) and live E2E smoke. *Limitation:* Live PostgreSQL (`Supabase`/`Neon`) not yet tested because no `DATABASE_URL` is configured in environment. |
| AT-03 | User can authenticate securely | Phase 1 | PASSED | `api.test.ts` verified one-time owner bootstrap (`201`), second bootstrap block (`409`), bad login rejection (`401`), valid login (`200`), `/auth/me`, and session revocation on `/auth/logout` (`401` afterward). |
| AT-05 | Channel configuration saved and retrieved after restart | Phase 1 | PASSED | `api.test.ts` created channel in file-backed SQLite DB, closed repository cleanly to simulate API restart, reopened DB, and verified `GET /api/v1/channels/:id` returned persisted Hindi/Physics channel config. |
| AT-26 | Security middleware rejects unauthorized operations | Phase 1 | PASSED | `api.test.ts` verified `401` on unauthenticated channel access, `403 CORS_ORIGIN_BLOCKED` on unlisted origin, `403` on invalid worker token, `429` on auth rate limit, and persistence of all 4 blocks in `/api/v1/shield/events`. |
| AT-27 | API logs do not expose sensitive credentials | Phase 1 | PASSED | `api.test.ts` captured emitted structured JSON log lines and asserted owner password, bearer token, and `ya29.*` OAuth string were redacted (`[REDACTED]`). |
| AT-32 | Handles temporary cloud and database failures honestly | Phase 1 | PASSED | `api.test.ts` closed DB connection and verified `GET /api/health` returned `503` `{ status: "degraded", database: { connected: false } }`. |
| AT-04, AT-31 | YouTube OAuth connection & disconnection | Phase 2 | NOT STARTED | Scheduled for Phase 2 (`REQUIRES AUTHORIZATION` for Google OAuth client). |
| AT-06–AT-10, AT-28 | AI Skills, research, content planner, deduplication | Phase 3–4 | NOT STARTED | Scheduled for Phase 3–4. |
| AT-11–AT-17 | Script, storyboard, TTS, visuals, FFmpeg, QA | Phase 4–6 | NOT STARTED | Scheduled for Phase 5–6. |
| AT-18–AT-24, AT-29, AT-30 | Approval/Autopilot, YouTube upload, scheduler, recovery | Phase 7–10 | NOT STARTED | Scheduled for Phase 7–10. |
| AT-25 | Analytics metrics retrieval | Phase 8 | NOT STARTED | Scheduled for Phase 8. |
