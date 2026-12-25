# MEDIA_ARCHITECTURE.md — Provider-Independent Media Production Infrastructure (Phase 5A)

**Status:** Implemented and offline/local-verified (`packages/shared/src/media.ts`, `packages/api/src/media/{mediaSecurity,subtitleEngine,providers}.ts`, `packages/api/src/routes/media.ts`, `apps/desktop/src/components/MediaStudioView.tsx`). Cloud remote execution of TTS/image/ASR remains **`BLOCKED`** pending compliant zero-cost providers and remote deployment.

## 1. Provider Interfaces
All media production subsystems are decoupled behind typed TypeScript interfaces and Zod schemas:
- **`VoiceGenerationProvider`** — default: `NullVoiceProvider` (`BLOCKED`, returns `VOICE_PROVIDER_NOT_CONFIGURED`).
- **`VisualGenerationProvider`** — default: `NullVisualProvider` (`BLOCKED`, returns `VISUAL_PROVIDER_NOT_CONFIGURED`).
- **`SubtitleProvider`** — ASR default: `NullSubtitleProvider` (`BLOCKED`, `asrPerformed: false`); deterministic script/manual preparer: `DeterministicScriptSubtitleProvider` (`READY`, aligns supplied/storyboard text only — **no ASR**).
- **`AudioProcessingProvider`** — `LocalAudioProcessingProvider` (`READY`, measures WAV PCM16 header sample rate, channels, duration, and `-16 LUFS` normalization target estimate).
- **`MediaValidationProvider`** — `LocalMediaValidationProvider` (`READY`, magic-byte sniffing, extension cross-check, image/audio header parsing, strict SVG sanitizer, subtitle timing validation).

Every descriptor specifies `providerId`, `availabilityState`, `supportedFormats`, `supportedLanguagesOrTypes`, `resourceRequirements`, `executionTimeoutMs`, `errorStates`, and `verificationRequirements`.

## 2. Asset Origin Taxonomy (Mandatory)
Every stored media asset carries an explicit `origin`:
- `AI_GENERATED` — reserved exclusively for verified live AI provider outputs (rejected on manual upload).
- `OWNER_UPLOADED` — owner-supplied audio, imagery, or subtitle files.
- `ORIGINAL_FIXTURE` — original synthetic test artifacts generated solely for automated verification (tone WAV explicitly labeled NOT speech, solid-stripe PNG/SVG explicitly labeled test fixture).
- `EXTERNAL_LICENSED` — licensed third-party assets requiring `license` + SSRF-validated public `sourceUrl`.
- `UNAVAILABLE` — unconfigured/blocked generation attempts (persisted as `BLOCKED` media jobs, never completed assets).

## 3. Cloud Job State Machine & Storage Integration
- States: `QUEUED -> PLANNED -> PROCESSING -> VALIDATING -> READY`, plus `FAILED`, `BLOCKED`, `CANCELLED` (`assertValidMediaJobTransition`).
- Idempotency keys (`UNIQUE (idempotency_key)` on `media_jobs`) prevent duplicate generation requests.
- `completeLeasedMediaJob` rejects transitioning to `READY` without an existing `validation_status = 'valid'` and `status = 'ready'` `outputAssetId`.
- Integrated with `ArtifactStorageAdapter` (`local_temp`, `supabase`, `backblaze_b2`) using new categories `audio_asset` (`14d` TTL), `visual_asset` (`30d` TTL), and `subtitle_asset` (`30d` TTL). When free storage quota is reached, requests pause as `BLOCKED` (`429 STORAGE_QUOTA_EXCEEDED`).
- Desktop Media Studio (`MediaStudioView`) uses `desktop:api-request-binary` (restricted strictly to `GET /api/v1/media/assets/*/content`, max `6 MB`) and authenticated Blob URLs for audio/image previews without exposing bearer tokens or storage credentials to the renderer.

## 4. Scope Boundary
Full FFmpeg multi-scene MP4 assembly is intentionally deferred to **Phase 6**.
