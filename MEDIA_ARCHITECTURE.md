# MEDIA_ARCHITECTURE.md — Media Production & Video Rendering Integration (Phases 5A–6)

**Status:** Media asset infrastructure (Phase 5A) and modular FFmpeg rendering/QA engine (Phase 6) implemented and locally verified. Live TTS/image/ASR providers and remote GitHub Actions execution remain **`BLOCKED` / `UNVERIFIED`**.

## 1. End-to-End Media Pipeline
1. **Input Preparation (Phase 5A):** Owner-uploaded WAV/MP3 narration, PNG/JPEG/WebP/SVG visuals, UTF-8 NFC Hindi/English/Hinglish SRT/VTT subtitles, or explicitly labeled `ORIGINAL_FIXTURE` test assets stored via `ArtifactStorageAdapter` (`media_assets` table).
2. **Manifest Compilation (Phase 6):** `buildServerRenderManifest` validates scene ordering, aspect-ratio compatibility, asset ownership, `validationStatus === 'valid'`, narration presence (unless `allowSilentPreview`), profile resource limits (`ECO` / `STANDARD`), and derives honest `outputOrigin`.
3. **Cloud Worker Execution (Phase 6):** Worker claims `video_render_jobs`, fetches manifest-scoped assets via `GET /api/v1/workers/render-jobs/:id/assets/:assetId` (no raw storage keys exposed), runs `executeStoryboardRender`, extracts poster PNG, verifies `FFprobeQaReport`, uploads outputs via `/upload-output` with SHA-256 verification, and transitions to `READY` only when QA passes.
4. **Desktop Preview:** `VideoStudioView` previews rendered MP4 and poster PNG via `desktop:api-request-binary` (`<= 25 MB` safe cap).

## 2. Asset Origin Taxonomy
`AI_GENERATED` | `OWNER_UPLOADED` | `ORIGINAL_FIXTURE` | `EXTERNAL_LICENSED` | `UNAVAILABLE` (plus `MIXED_SOURCE` on multi-origin rendered MP4s). Synthetic sine tones and fixture MP4s are always `ORIGINAL_FIXTURE`. Poster frames are derived from the rendered video (`isAiThumbnail: false`).

## 3. Storage Quotas & Categories
Uses `ArtifactStorageAdapter` categories: `audio_asset` (`14d`), `visual_asset` (`30d`), `subtitle_asset` (`30d`), `rendered_video` (`7d`), `video_preview` (`14d`), `thumbnail` (`30d`). Exhausted quotas or active concurrency limits pause jobs cleanly (`429`, `BLOCKED`).
