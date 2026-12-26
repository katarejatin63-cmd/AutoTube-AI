# KNOWN_ISSUES.md — Reproducible Blockers & Limitations

1. **Live Remote Cloud Infrastructure Unprovisioned (`BLOCKED` / `UNVERIFIED` — Phase 6.1):**
   - No Git remote (`git remote -v` empty), `.env`, `DATABASE_URL`, `AUTOTUBE_API_URL`, `WORKER_SHARED_SECRET`, `SCHEDULER_SHARED_SECRET`, `GITHUB_DISPATCH_TOKEN`, `SUPABASE_*`, or `B2_*` secrets are provisioned in this workspace, and `gh` / `wrangler` CLIs are not installed.
   - Consequently, **remote GitHub Actions `ubuntu-latest` FFmpeg execution**, **live PostgreSQL (`001`–`007`)**, **live Cloudflare Cron dispatch**, and **live Supabase Storage / Backblaze B2 object transfers** remain **`UNVERIFIED / BLOCKED`** until external free accounts are provisioned by the owner.
2. **Untracked `package-lock.json` (`299` bytes, `2026-12-25 16:10:12`):**
   - Minimal `"lockfileVersion": 3` stub with empty `"packages": {"": ...}` generated outside this repository's `pnpm` (`pnpm-lock.yaml`, `node-linker=hoisted`) workflow. Kept untracked and excluded from git commits to preserve user-space safety; can be safely deleted by the owner.
3. **Live AI TTS, Image Generation, ASR & LLM Inference (`BLOCKED`):**
   - `NullFreeAiProvider`, `NullVoiceProvider`, `NullVisualProvider`, and `NullSubtitleProvider` (ASR) remain safe `BLOCKED` defaults under the INR 0 compliance policy. All renders used `ORIGINAL_FIXTURE` synthetic media, NOT AI-generated speech or imagery.
4. **STANDARD 1080p Storage & Render Free RAM Limits:**
   - Supabase Free caps single files at `50 MB` (`eco` `<= 45 MB` fits; `standard` `> 50 MB` requires Backblaze B2 private buckets or Phase 7 direct upload).
   - Base64 JSON `/upload-output` (`65 MB` route cap) works for `eco` (`<= 45 MB`), while large `1080p` (`> 65–100 MB`) renders should migrate to direct presigned B2/streaming uploads before heavy production use on Render Free (`512 MB` RAM).
5. **Local Electron Preview Size Cap (`25 MB`):**
   - `desktop:api-request-binary` caps in-app preview buffering at `25 MB` to protect Electron memory.
6. **Live Google OAuth 2.0, Live YouTube Uploading, Semantic Embeddings & Executable Skills:**
   - `GOOGLE_CLIENT_ID`/`SECRET`/`REDIRECT_URI` remain unconfigured (`REQUIRES AUTHORIZATION`) and `YOUTUBE_LIVE_PUBLISHING_ENABLED=false` by default, keeping live YouTube uploading and publication scheduling disabled until credentials + persistent consent + Google OAuth verification are configured. Apps in Google Testing mode expire refresh tokens after 7 days (`REAUTHORIZATION_REQUIRED`, automatically pausing Autopilot/automation).
   - Direct `playlistItems.insert` assignment is safely deferred (stored as `playlistDeferredNote`) because `youtube.upload` scope excludes playlist write permissions.
   - Deleting local records or revoking OAuth in AutoTube AI does not delete videos already uploaded/published inside Google LLC / YouTube systems; those must be removed directly in YouTube Studio.
   - **V1 Single-Owner Restriction:** Multi-user/SaaS YouTube uploading cannot reuse V1's single-owner personal OAuth authorization model without separate legal entity review & Google OAuth verification.
   - `SemanticEmbeddingAdapter` remains `NOT_CONFIGURED`; executable third-party GitHub skills remain blocked (`disabled_executable`).
