# VOICE_ENGINE.md — Narration Infrastructure & Subtitle Preparation (Phase 5A)

**Status:** Infrastructure Implemented & Offline-Verified. **Live AI TTS and Automatic Speech Recognition (ASR) remain `BLOCKED`** under the ₹0 hard-cost policy.

## 1. Current Provider State
- `NullVoiceProvider` (`null_voice_provider`) — **ACTIVE DEFAULT (`BLOCKED`)**. Returns `503 VOICE_PROVIDER_NOT_CONFIGURED` and records `media_jobs.state = 'BLOCKED'` (`origin: 'UNAVAILABLE'`).
- `NullSubtitleProvider` (`null_asr_subtitle_provider`) — **ACTIVE DEFAULT (`BLOCKED`)**. Returns `SUBTITLE_ASR_NOT_CONFIGURED` with `asrPerformed: false`.
- `DeterministicScriptSubtitleProvider` (`script_aligned_subtitle_prep`) — **`READY`**. Builds scene-aligned or manual `SRT`/`VTT` tracks in UTF-8 NFC. Explicitly performs **no automatic speech transcription (ASR)**.
- `LocalAudioProcessingProvider` (`local_audio_metadata_analyzer`) — **`READY`**. Parses WAV headers (`sampleRateHz`, `channels`, `bitsPerSample`, `durationMs`) and scans PCM16 peak/RMS levels to compute `-16 LUFS` normalization metadata (`measuredVia: 'pcm_header_scan'`). Estimates MP3 duration from MPEG frame headers with advisory warning recommending FFprobe verification.

## 2. Supported Audio Formats & Owner Upload
- `WAV` (`audio/wav`) and `MP3` (`audio/mpeg`), inline upload capped at `4 MB` (`MAX_INLINE_AUDIO_BYTES`).
- Client-declared MIME types are never trusted; `detectActualMimeType` validates binary magic bytes (`RIFF....WAVE`, `ID3`, or MPEG frame sync `0xFF 0xE0..FF`).
- Requests link to `projectId`, `scriptVersionId`, `storyboardId`, and `sceneId`, preserving `language`, `voiceIdentity`, `durationMs`, `sampleRateHz`, `channels`, `normalizationMeta`, and `checksumSha256`.

## 3. Hindi Unicode, English & Hinglish Subtitles (`subtitleEngine.ts`)
- Full UTF-8 NFC normalization preserving Devanagari (`\u0900-\u097F`) scripts and punctuation (`।`, `!`, `?`).
- Validates strict timestamp formatting (`HH:MM:SS,mmm` for SRT, `HH:MM:SS.mmm` for VTT), `endMs > startMs`, overlap detection, Unicode replacement character (`\uFFFD`) rejection, line-length advisories (`>64` chars), and narration duration mismatch warnings.
- Owner edits via `PATCH /api/v1/media/subtitles/:assetId` re-validate content, recompute SHA-256, and overwrite the stored subtitle object cleanly.

## 4. Test Fixtures vs Real Speech
- Automated tests use `generateSyntheticToneWavFixture()` (pure sine-wave PCM16 WAV) labeled `origin: 'ORIGINAL_FIXTURE'`, `voiceIdentity: 'synthetic_440hz_sine_tone_not_speech'`, and `metadata: { isSpeech: false }`.
- Synthetic test tones are **never** presented as human speech or AI-generated narration.
- Zero paid TTS services or heavy speech-generation binaries were installed.
