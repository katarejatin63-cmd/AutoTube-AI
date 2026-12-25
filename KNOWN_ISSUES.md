# KNOWN_ISSUES.md — Reproducible Blockers & Limitations

1. **Remote Cloud Worker Video Rendering (`UNVERIFIED` — Phase 6):**
   - All Phase 6 FFmpeg renders executed locally on `win32-x64-local` (`ffmpeg 9.1`, `Nirmala UI`). Genuine **remote GitHub Actions `ubuntu-latest` execution** (with `fonts-noto-core` + live PostgreSQL + B2/Supabase storage) remains **`UNVERIFIED`** until repository secrets and cloud infrastructure are provisioned.
2. **Live AI TTS, Image Generation, ASR & LLM Inference (`BLOCKED`):**
   - `NullFreeAiProvider`, `NullVoiceProvider`, `NullVisualProvider`, and `NullSubtitleProvider` (ASR) remain safe `BLOCKED` defaults under the INR 0 compliance policy. All Phase 6 renders used `ORIGINAL_FIXTURE` test media (sine tones and solid-stripe graphics), NOT AI-generated speech or imagery.
3. **STANDARD 1080p Storage Limit on Supabase Free:**
   - Supabase Free rejects single files `> 50 MB`. `ECO` renders (`<= 45 MB` cap) fit Supabase Free, while `STANDARD` renders `> 50 MB` (`<= 500 MB`) require Backblaze B2 private buckets (10 GB free, no credit card) or direct upload to YouTube in Phase 7.
4. **Live `POST /upload-output` Memory Footprint on Render Free (512 MB RAM):**
   - Base64 JSON upload works cleanly for small `ECO` renders (`<= 45 MB`), while very large `STANDARD` renders (`> 100 MB`) should migrate to direct presigned B2/streaming uploads before production 1080p renders run through Render Free (512 MB RAM).
5. **Local Electron Preview Size Cap (`25 MB`):**
   - `desktop:api-request-binary` caps in-app preview buffering at `25 MB` to protect Electron memory.
6. **Live Google OAuth 2.0, PostgreSQL (`001`–`007`), Semantic Embeddings & Executable Skills:**
   - `GOOGLE_CLIENT_ID`/`SECRET`/`REDIRECT_URI` and `DATABASE_URL` remain unconfigured (`REQUIRES AUTHORIZATION`); `SemanticEmbeddingAdapter` remains `NOT_CONFIGURED`; executable third-party GitHub skills remain blocked (`disabled_executable`).
7. **Desktop Bundle Label Strings:**
   - `apps/desktop/dist/assets/index-B9eXGsMC.js` contains zero secret values, only UI reference labels (`GOOGLE_CLIENT_SECRET`, `OWNER_BOOTSTRAP_SECRET`).
