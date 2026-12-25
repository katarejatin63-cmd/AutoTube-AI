# KNOWN_ISSUES.md — Reproducible Blockers & Limitations

1. **Live External AI Inference (`BLOCKED`):**
   - `NullFreeAiProvider` remains the unconditional default (`availabilityState: 'BLOCKED'`); `gemini_free_tier` and `openrouter_free` stay `DISABLED_PENDING_COMPLIANCE` unless `AI_EXTERNAL_PROVIDERS_VERIFIED=true`. Zero live LLM requests executed.
2. **Live AI TTS, Image Generation & Automatic Speech Transcription (`BLOCKED` — Phase 5A):**
   - `NullVoiceProvider`, `NullVisualProvider`, and `NullSubtitleProvider` (ASR) are active defaults returning honest `503` / `BLOCKED` states.
   - Zero live AI voice narration, AI imagery, or automatic speech-to-text transcripts have been produced. Phase 5A tests generated only explicitly labeled `ORIGINAL_FIXTURE` sine-tone WAVs (`isSpeech: false`) and PNG/SVG test graphics.
3. **Local Worker vs Remote Cloud Worker Verification:**
   - Phase 5A worker media-job tests ran locally against a local SQLite database / local mock HTTP server. **Genuine remote cloud execution** (GitHub Actions runner + live PostgreSQL + B2/Supabase storage) remains unverified until remote credentials/secrets are provisioned.
4. **MP3 Duration & Normalization Metadata:**
   - Pure-TS MP3 parsing estimates duration from MPEG frame headers and cannot measure true PCM peak/RMS loudness without running FFmpeg/FFprobe on the worker (`normalization.measuredVia = 'unavailable'` for MP3).
5. **External Provider Data Retention & Training Risks:**
   - Google AI Studio Free Tier and OpenRouter `:free` upstream hosts may retain or train on prompt content. Secret redaction reduces leakage, but secrets/PII must never be sent.
6. **Deterministic Claim Check Is NOT Independent Fact-Checking:**
   - `claimVerifier.ts` reports lexical/numeric/negation overlap only; `INDEPENDENTLY_VERIFIED` cannot be assigned automatically or spoofed via PATCH.
7. **Live Google OAuth 2.0, PostgreSQL (`001`–`006`), Cloud Infra & Semantic Embeddings:**
   - `GOOGLE_CLIENT_ID`/`SECRET`/`REDIRECT_URI`, `DATABASE_URL`, Render, GitHub Actions secrets, Cloudflare Cron Worker, and Backblaze B2 keys remain unconfigured (`REQUIRES AUTHORIZATION`). `SemanticEmbeddingAdapter` remains `NOT_CONFIGURED`.
8. **Executable Third-Party Skills Disabled Under No-Docker Policy:**
   - Third-party GitHub skills with executable code/dependencies/network/FS access remain blocked (`disabled_executable`).
9. **Desktop Bundle Label Strings:**
   - `apps/desktop/dist/assets/index-CofmSliS.js` contains zero secret values, only UI reference labels (`GOOGLE_CLIENT_SECRET`, `OWNER_BOOTSTRAP_SECRET`).
