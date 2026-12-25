# VISUAL_ASSETS.md — Visual Asset Infrastructure, Provenance & SVG Security (Phase 5A)

**Status:** Infrastructure Implemented & Offline-Verified. **Live AI image generation remains `BLOCKED`** under the ₹0 hard-cost policy.

## 1. Supported Formats & Validation
- **PNG** (`image/png`) — magic bytes `\x89PNG\r\n\x1a\n`, IHDR dimension extraction (`<= 8192px`).
- **JPEG** (`image/jpeg`) — magic bytes `\xFF\xD8\xFF`, SOF0..SOF3 dimension extraction (`<= 8192px`).
- **WebP** (`image/webp`) — `RIFF....WEBP`, `VP8X`/`VP8 `/`VP8L` dimension extraction (`VP8L` minimum `25` bytes, `VP8X`/`VP8 ` minimum `30` bytes).
- **SVG** (`image/svg+xml`) — UTF-8 XML check + `<svg>` root + strict security sanitization (comments/extra PIs stripped, `width`/`height`/`viewBox` extracted).
- Inline uploads capped at `4 MB` (`MAX_INLINE_VISUAL_BYTES`).

## 2. Strict SVG Security Sanitizer (`sanitizeAndInspectSvg`)
Rejects (`UNSAFE_SVG_REJECTED`) any SVG containing:
- Binary null bytes or missing `<svg>...</svg>` root.
- `<!DOCTYPE` or `<!ENTITY` (XXE risk).
- `<script>`, `<foreignObject>`, `<iframe>`, `<object>`, `<embed>`, `<applet>`, `<link>`, `<meta>`.
- Inline event handlers (`onload=`, `onclick=`, `on*=`).
- Active URIs (`javascript:`, `vbscript:`, `data:text/html`).
- CSS `expression()` or external `url(...)` references (non-fragment `#`).
- External/non-fragment `href` / `xlink:href` references.

When serving SVG bytes via `GET /api/v1/media/assets/:assetId/content`, the API forces `X-Content-Type-Options: nosniff`, `Content-Disposition: attachment`, and `Content-Security-Policy: default-src 'none'; sandbox`.

## 3. Provenance & Origin Enforcement
Every visual asset persists `origin`, `providerId`, `sourceUrl`, `license`, `retrievedAt`, `width`, `height`, `sizeBytes`, `checksumSha256`, `storageProvider`, and `objectKey`.
- Manual upload accepts only `OWNER_UPLOADED`, `ORIGINAL_FIXTURE`, or `EXTERNAL_LICENSED` (rejecting `AI_GENERATED` spoofing with `400`).
- `EXTERNAL_LICENSED` requires a `sourceUrl` validated by `assertSafePublicUrl` (reusing Phase 4.1 SSRF/metadata/IPv6-mapped defenses).
- Automated tests use `generateSyntheticTestPngFixture()` and `generateSyntheticTestSvgFixture()`, explicitly labeled `origin: 'ORIGINAL_FIXTURE'` and `metadata: { isAiGenerated: false, isFixture: true }`.
