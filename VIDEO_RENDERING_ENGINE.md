# VIDEO_RENDERING_ENGINE.md — Modular FFmpeg Rendering Service (Phase 6 & 6.1)

**Status:** Implemented & Verified Locally via Unit + Compiled API/Worker HTTP Pipeline (`ffmpeg 9.1` + `ffprobe 9.1`, `win32-x64`). **Remote Cloud Worker Execution (GitHub Actions `ubuntu-latest`) remains `UNVERIFIED`** until git remote, PostgreSQL, cloud storage, and repository secrets are provisioned.

## 1. Architecture (`packages/worker/src/rendering/`)
1. **`RenderManifestBuilder.ts`** — Builds and validates `RenderManifest` (aspect ratio, even H.264 dims, profile limits, valid asset refs, narration guard, honest `outputOrigin`).
2. **`SceneComposer.ts`** — Smart non-stretching aspect adaptation (`force_original_aspect_ratio=decrease` over `force_original_aspect_ratio=increase` + `crop` + `boxblur=16:2`), safe numeric `zoompan` motions (`static | zoom_in | zoom_out | pan_left | pan_right`), and `textfile=`-backed `drawtext` overlays/watermarks (`expansion=none`, zero filter injection).
3. **`TransitionEngine.ts`** — Joins scenes via `concat` (hard cut / fade) or frame-accurate `xfade=transition=fade` crossfades.
4. **`AudioComposer.ts`** — Separate narration track (`anullsrc` silence only on `allowSilentPreview`), optional EBU R128 `loudnorm=I=-16:TP=-1.5:LRA=11`, separate low-volume licensed music bed (`0..0.35`, `amix`), `48000 Hz` stereo resampling, and fades aligned to total expected duration.
5. **`SubtitleComposer.ts`** — Converts UTF-8 NFC SRT/VTT into styled `ASS` (`clean_bottom`, `bold_box`, `shorts_center`) for `libass`. Explicitly detects Devanagari (`\u0900-\u097F`) and resolves a real installed Hindi font (`Nirmala UI` / `Mangal` on Windows; `Noto Sans Devanagari` via `fonts-noto-core` on Linux); fails loudly with `HINDI_FONT_UNAVAILABLE` rather than rendering unreadable tofu boxes.
6. **`ThumbnailFrameExtractor.ts`** — Extracts a real PNG poster frame directly from the rendered MP4 (explicitly labeled as derived from the video, **NOT** an AI-generated thumbnail).
7. **`FFmpegExecutor.ts`** — Probes actual FFmpeg/FFprobe binaries, codecs (`libx264`, `aac`), filters (`ass`, `subtitles`, `xfade`, `zoompan`, `loudnorm`, `drawtext`), and Hindi fonts; runs `execFile` with `shell: false`, strict argument arrays, null-byte rejection, timeouts, and `AbortSignal` cancellation.
8. **`FFprobeValidator.ts`** — Verifies 12 checks (file exists, size cap, MP4 container, video stream, `h264`, audio stream when required, `aac`, exact resolution, aspect ratio, FPS, duration drift, A/V sync drift `<= 0.60s`) plus SHA-256 checksum.
9. **`RenderOutputManager.ts`** — Isolated temp directory per job (`os.tmpdir()/autotube-render-*`), symlink rejection, path confinement, peak temp byte tracking, and guaranteed cleanup.
10. **`RenderOrchestrator.ts`** — Orchestrates staging -> composing -> rendering -> FFprobe QA -> poster extraction -> cleanup.

## 2. Phase 6.1 Lifecycle, Failure Recovery & Cloud Governance
- **Paired Task Sync:** Claiming a `video_render_jobs` row atomically transitions any linked `tasks` row (`QUEUED -> RUNNING`), lease reclaim returns both to `QUEUED` (or terminal `FAILED`), manual `/retry` requeues both, and completion moves the paired `tasks` row to `ANALYZED`/`BLOCKED`/`FAILED` so `/scheduler/tick` reports `queuedCount: 0` cleanly.
- **Expired Lease Guard:** Worker heartbeat, scoped asset download, output upload, and completion reject expired leases with `409 LEASE_EXPIRED`.
- **Orphaned Output Cleanup:** Uncommitted render outputs (`rendered_video`, `video_preview`, `thumbnail`, `subtitle_sidecar`) are deleted from storage and marked deleted on terminal `FAILED`, `BLOCKED`, `CANCELLED`, or max-retry-exhausted lease reclaim.
- **Cloud Governance (`cloud-worker.yml` + `scheduler.ts`):** `timeout-minutes: 25`, pre-flight secret presence check, duplicate-dispatch cooldown (`SCHEDULER_DISPATCH_COOLDOWN_SEC=600`), active-lease suppression, and `MAX_MONTHLY_WORKER_MINUTES=1500` budget check.

## 3. Resource Profiles (`RENDER_PROFILES`)
| Profile | Landscape | Vertical | Max Duration | Max Input Asset | Max Output | Preset / CRF | Threads | Timeout | Max Concurrent |
|---|---|---|---|---|---|---|---|---|---|
| **`eco`** | `1280×720` | `720×1280` | `300s` | `25 MB` | `45 MB` | `veryfast` / `28` | `2` | `300s` | `1` |
| **`standard`** | `1920×1080` | `1080×1920` | `900s` | `50 MB` | `500 MB` | `faster` / `23` | `2` | `900s` | `1` |

*(CPU-only H.264/AAC encoding; zero GPU or Docker dependency; INR 0 policy enforced.)*
