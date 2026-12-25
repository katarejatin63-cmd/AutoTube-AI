# TEST_REPORT.md — Executable Acceptance & Phase 3 Verification Log

Tests are recorded **only after execution** with exact environment, command, expected outcome, observed output, and limitations.

## Execution Environment (2026-12-25, Phase 3 Post-Edit)
- **Host OS:** Microsoft Windows 10 (`x64`)
- **Toolchain:** Node.js `v24.21.0`, pnpm `12.14.0`, FFmpeg `9.1`, Electron `36.9.5`
- **Commands Executed After Final Code Edit:**
  - `pnpm typecheck` — passed (exit `0`) across `@autotube/shared`, `@autotube/api`, `@autotube/worker`, `@autotube/desktop` + `electron/tsconfig.json`.
  - `pnpm build` — passed (exit `0`) across all 4 packages (`dist/assets/index-BBf3sGVy.js` 315.31 kB, `build:electron` succeeded).
  - `pnpm test` — passed (**24/24 tests**, exit `0`):
    - `@autotube/shared` (`src/shared.test.ts`): **3/3 passed**.
    - `@autotube/api`: **18/18 passed** (`src/youtubeOAuth.test.ts` 5/5 + `src/phase3BrainSkills.test.ts` 6/6 + `src/api.test.ts` 7/7).
    - `@autotube/worker` (`src/worker.test.ts`): **3/3 passed**.
  - Live Electron & Worker E2E Smoke (`node ".../scratch/e2e-smoke.cjs"`): Cloud API (`127.0.0.1:4567`, `sqlite-dev`) `200 ok`, `packages/worker/dist/index.js --once` `WORKER_EXIT: 0`, Windows Electron `36.9.5` `ELECTRON_EXIT: 0` (`hasBridge: true`, `rootLength: 35`).
  - Frontend Bundle Secret Scan (`apps/desktop/dist/assets/index-BBf3sGVy.js`): `0` real secret values (`AIza`, `ghp_`, `github_pat_`, etc. absent); only UI label strings (`GOOGLE_CLIENT_SECRET`, `OWNER_BOOTSTRAP_SECRET`) explaining backend env config.

## Phase 3 Acceptance & Security Test Matrix

| Test / Requirement | Mode | Status | Observed Evidence & Limitations |
|---|---|---|---|
| Channel Brain profile CRUD, branding & `profileSource` anti-spoofing | Real local API + SQLite | PASSED | Verified `mainTopics`, `storytellingStructure`, `branding` updates and server enforcement preventing `verified_youtube` spoofing when OAuth is unconnected. |
| Persistent Channel Memory CRUD, provenance filters & immutable corrections | Real local API + SQLite | PASSED | Verified unauthenticated rejection (`401`), category/status filtering, owner correction preserving `correctionHistory[]`, and deletion. |
| Topic normalization (English & Hindi `\p{M}` marks), duplicate blocking & owner overrides | Real local runtime | PASSED | Preserved Devanagari combining marks (`ब्लैक` in normalized Hindi string), blocked near-duplicates (`409 DUPLICATE_TOPIC_DETECTED`), flagged avoided topics, required override reason (`400` if too short), and logged `TOPIC_DUPLICATE_OVERRIDDEN` audit event. |
| GitHub URL validation, SSRF redirect protection & archive path traversal blocking | Mocked GitHub `fetchImpl` | PASSED (Mocked) | Blocked `gitlab.com` & `http://127.0.0.1` (`400`), blocked `302` redirect to `169.254.169.254` (`403 SSRF_BLOCKED`), and rejected `../secrets/env` path (`400 UNSAFE_ARCHIVE_PATH`). |
| Malicious code/prompt-override, missing license, executable deps, commit pinning & cross-repo collision | Mocked GitHub `fetchImpl` | PASSED (Mocked) | Classified shell/env/postinstall/prompt-override as `rejected_malicious`, absent SPDX/LICENSE as `missing_license`, parsed `requirements.txt` PEP 508 deps + `.py` as `disabled_executable_unsupported`, rejected `403 SKILL_ACTIVATION_BLOCKED` for all 3, verified YAML multi-line permissions (`read_channel_metadata`, `topic_similarity`), enforced `409 PINNED_COMMIT_CONFLICT`, verified explicit `COMMIT_B` upgrade in `changeHistory[]`, and blocked cross-repo `skillName` hijacking (`409 SKILL_NAME_CONFLICT`). |
| AI provider unconfigured honesty, secret isolation & DB restart persistence | Real local SQLite file + Fixture Adapter | PASSED | `NullFreeAiProvider` returned `503 AI_PROVIDER_NOT_CONFIGURED`; `DeterministicFixtureAiProvider` returned `[FIXTURE OUTPUT - NOT LIVE AI]` with only `1` confirmed memory (`confirmedMemoryCount: 1`), zero leaked API/worker secrets, and full SQLite file persistence across DB close/reopen. |
| Live GitHub repository fetch & Live Gemini Free Tier inference | Live network providers | NOT RUN / REQUIRES AUTHORIZATION | Offline test harness verified protocol logic via deterministic `SkillFetchLike` and `NullFreeAiProvider`/`DeterministicFixtureAiProvider`. Live `GEMINI_API_KEY` inference and live PostgreSQL (`DATABASE_URL`) remain unprovisioned locally. |
| Regression Suite (Phases 0, 1, 1.1, 2) | Real local runtime + FFmpeg 9.1 + Mocks | PASSED (18/18 prior tests) | All 3 shared tests, 7 Phase 1/1.1 API tests, 5 mocked Google OAuth tests, and 3 FFmpeg/worker tests continue passing without regression. |
