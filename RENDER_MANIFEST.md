# RENDER_MANIFEST.md — Validated Render Manifest Contract (`v1.0`)

Canonical schema: `RenderManifestSchema` in `packages/shared/src/rendering.ts`.

## 1. Required Fields
- `version`: `"1.0"`
- `projectId`, `channelId` (UUIDs), optional `storyboardId`, `scriptVersionId`
- `format`: `"landscape"` (`16:9`) | `"vertical"` (`9:16`)
- `profile`: `"eco"` | `"standard"`
- `resolution`: `{ width, height }` (even integers, aspect-ratio matched, `<=` profile cap)
- `fps`: `24 | 25 | 30` (default `30`)
- `scenes[]` (`1..60` ordered scenes):
  - `sceneId` (`^[a-zA-Z0-9_-]+$`), `order`, `visualAssetId` (UUID), optional `audioAssetId` (UUID)
  - `durationSec` (`1..300`), `motion` (`static | zoom_in | zoom_out | pan_left | pan_right`)
  - `onScreenText` (written to temp `textfile=`, never interpolated into shell/filter)
  - `transition` (`none | fade | crossfade`), `transitionDurationSec` (`0..2`, capped to `35%` of scene duration)
  - `assetOrigin` (derived from actual DB asset record)
- `audio`: `{ allowSilentPreview, backgroundMusicAssetId?, backgroundMusicVolume (0..0.35), normalizeLoudness, targetLufs, fadeInSec, fadeOutSec }`
- `subtitles`: `{ subtitleAssetId?, burnIn, keepSidecar, style (clean_bottom|bold_box|shorts_center), fontName?, language, marginV? }`
- `branding`: `{ channelWatermarkText?, showTitleCard, accentColorHex }`
- `thumbnail`: `{ extractPoster, sceneId?, offsetSec? }`
- `resourceLimits`: populated strictly server-side from `RENDER_PROFILES`
- `totalExpectedDurationSec`: computed net duration accounting for crossfade overlaps
- `outputOrigin`: derived honestly (`ORIGINAL_FIXTURE | OWNER_UPLOADED | EXTERNAL_LICENSED | MIXED_SOURCE | AI_GENERATED`)

## 2. Security Invariants
- Clients **cannot** supply arbitrary FFmpeg filter expressions, shell flags, filesystem paths, or external URLs.
- All asset IDs are resolved strictly against `media_assets` owned by the authenticated user with `validation_status = 'valid'` and `status = 'ready'`.
- Renders without narration are rejected with `400 MISSING_NARRATION` unless `allowSilentPreview: true` is explicitly selected.
