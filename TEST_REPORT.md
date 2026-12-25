# TEST_REPORT.md — Executable Acceptance & Phase 5A Verification Log

Tests are recorded **only after execution** with exact environment, command, expected outcome, observed output, and limitations.

## Execution Environment (2026-12-25, Phase 5A Post-Edit)
- **Host OS:** Microsoft Windows 10 (`x64`)
- **Toolchain:** Node.js `v24.21.0`, pnpm `12.14.0`, FFmpeg `9.1`, Electron `36.9.5`
- **Commands Executed After Final Source Edit:**
  - `pnpm build` (full 4-package build, unchanged desktop/shared/worker since `task-1279`) — passed (exit `0`, `apps/desktop/dist/assets/index-CofmSliS.js` `376.84 kB` / `376840` bytes, `build:electron` succeeded); `pnpm --filter @autotube/api build` re-run after WebP header fix — passed (exit `0`).
  - `pnpm typecheck` — passed (exit `0`) across `@autotube/shared`, `@autotube/api`, `@autotube/worker`, and `@autotube/desktop` (React + Electron `tsconfig`).
  - `pnpm test` — passed (**38/38 tests** across `8` files, exit `0`):
    - `@autotube/shared` (`src/shared.test.ts`): **3/3 passed** (`2.59s`).
    - `@autotube/api`: **31/31 passed** (`6` files, `20.97s`): `api.test.ts` (`7/7`), `youtubeOAuth.test.ts` (`5/5`), `phase3BrainSkills.test.ts` (`6/6`), `phase4ContentEngine.test.ts` (`4/4`), `phase4_1Hardening.test.ts` (`5/5`), `phase5AMedia.test.ts` (`4/4`).
    - `@autotube/worker` (`src/worker.test.ts`): **4/4 passed** (`11.37s`).
  - Live Electron & Worker E2E Smoke (`node ".../scratch/e2e-smoke.cjs"`): Cloud API (`sqlite-dev`) `200 ok`, `packages/worker/dist/index.js --once` `WORKER_EXIT: 0`, Windows Electron `36.9.5` `ELECTRON_EXIT: 0` (`hasBridge: true`, `rootLength: 35`, `health.ok: true`).
  - Desktop Bundle Secret Scan (`apps/desktop/dist/assets/index-CofmSliS.js`): `0` real secret values (`AIza...`, `sk-or-v1-...`, `ghp_...`, `github_pat_`, `ya29...`, `1//...`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `WORKER_SHARED_SECRET`, `SCHEDULER_SHARED_SECRET`, `TOKEN_ENCRYPTION_KEY`, `B2_APPLICATION_KEY`, `SUPABASE_SERVICE_ROLE_KEY` absent); only UI label strings (`GOOGLE_CLIENT_SECRET`, `OWNER_BOOTSTRAP_SECRET`).

## Phase 5A Test Matrix (Fixture / Local vs Remote Cloud)

| Test / Requirement | Mode | Status | Observed Evidence & Limitations |
|---|---|---|---|
| Null voice, visual & ASR providers return honest `BLOCKED` / `UNAVAILABLE` | Unit + Local API | PASSED | `NullVoiceProvider`, `NullVisualProvider`, `NullSubtitleProvider` return `availabilityState: 'BLOCKED'`; `/voice/requests` & `/visual/requests` return `503` with `BLOCKED` `media_jobs` and `origin: 'UNAVAILABLE'`. `/media/providers` reports `liveVoiceGeneration: 'BLOCKED'`, `liveVisualGeneration: 'BLOCKED'`, `automaticSpeechTranscription: 'BLOCKED'`, `localAssemblyEnabled: false`. |
| Audio/image header parsing, MIME spoofing, path traversal, SVG sanitizer, size caps, bad `sourceUrl`, metadata redaction & ownership | Unit + Local API | PASSED | Parsed WAV (`22050 Hz`, `1ch`, `pcm_header_scan` LUFS), MP3 (`44100 Hz`, `128 kbps`), PNG (`320×180`), JPEG (`160×90`), WebP VP8L (`200×100`, fixed min header length to `25` bytes). Blocked `../secret.png`, `dir\\evil.wav`, 5 dangerous SVGs (`<script>`, `onload`, `<foreignObject>`, `<!ENTITY`, external `<image href>`), PNG-as-WAV MIME spoof, oversized file, `AI_GENERATED` upload spoof (`400`), `169.254.169.254` `sourceUrl` (`400`), unauthenticated download (`401`), and cross-user lookup (`null`). Clean SVG download served with `nosniff` + `attachment`; `metadata` redacted `AIza...` and `Bearer ...`. |
| Hindi Unicode Devanagari SRT/VTT prep, parsing, editing & timing validation | Unit + Local API | PASSED | Aligned Hindi (`नमस्ते! आदित्य-L1 ...` -> 3 cues) + English text to UTF-8 NFC SRT & VTT (`containsDevanagari: true`, `asrPerformed: false`); rejected overlapping cues; emitted duration mismatch warning; edited Hindi captions via `PATCH /subtitles/:id` and re-validated cleanly. |
| Fixture artifacts, worker media-job leases/retries/cancellations, `READY` output check, storage quota pause & DB restart persistence | Local SQLite File + `LocalTempArtifactStorage` | PASSED (Fixture / Local) | Generated labeled `ORIGINAL_FIXTURE` sine-tone WAV (`isSpeech: false`) and PNG graphic; deduplicated repeated `idempotencyKey`; tested worker lease claim -> `403` wrong-worker heartbeat -> `400 MISSING_VALID_OUTPUT` on fake `READY` -> retryable `FAILED` auto-requeue (`retryCount: 1`) -> `CANCELLED`; tiny `10`-byte quota cap paused new job (`429 STORAGE_QUOTA_EXCEEDED`, `state: 'BLOCKED'`); verified persistence across SQLite close & reopen. |
| Worker `media_voice_job` honest `BLOCKED` gate | Local Mock HTTP Worker Test | PASSED (Local) | `runWorkerCycle` claimed `media_voice_job` and reported `BLOCKED` (`providerConfigured: false`, `cloudGenerationVerified: false`). |
| Live AI TTS / Image / ASR Generation & Remote Cloud Worker Processing | Live Cloud / External Providers | **`BLOCKED`** | No compliant zero-cost TTS, image, or ASR provider configured and no remote GitHub Actions media worker executed in this offline Windows environment. |
| Live PostgreSQL Migration `006` Execution | Live PostgreSQL | `REQUIRES AUTHORIZATION` | SQL authored and mirrored in SQLite dev/test; live `DATABASE_URL` is unset locally. |
| Regression Suite (Phases 0–4.1) | Local Runtime + FFmpeg 9.1 + Mocks/Fixtures | PASSED (`33/33` prior tests) | All `shared`, `api`, `youtubeOAuth`, `phase3`, `phase4`, `phase4_1`, and `worker` tests pass cleanly. |
