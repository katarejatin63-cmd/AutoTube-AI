# INFRASTRUCTURE.md — Zero-Cost Cloud & Environment Verification

**Cost Policy:** Hard limit of INR 0 additional spending. No credit card required, no automatic billing, no Docker, no GPU rental, no hidden local laptop fallback for cloud rendering.

## 1. Local Development Host Audit (Updated Phase 6, 2026-12-25)
- **OS:** Microsoft Windows 10 (`x64`)
- **Node.js / pnpm:** `v24.21.0` / `12.14.0`
- **FFmpeg / FFprobe:** `ffmpeg 9.1-essentials_build-www.gyan.dev` & `ffprobe 9.1` (`--enable-libx264`, `--enable-libass`, `--enable-libfreetype`, `--enable-libfribidi`, `--enable-libharfbuzz`, `--enable-fontconfig`, `--enable-libwebp`). Verified encoders: `libx264`, `aac`, `libmp3lame`. Verified filters: `subtitles`, `ass`, `xfade`, `acrossfade`, `zoompan`, `loudnorm`, `drawtext`.
- **Hindi Devanagari Fonts Verified on Windows Host:** `Nirmala.ttf` (`Nirmala UI`), `mangal.ttf`, `aparaj.ttf`, `kokila.ttf`, `utsaah.ttf`.

## 2. Official Free Cloud Infrastructure Strategy
| Service | Free-Tier Quotas | Rendering / Worker Role | Card / Billing Protection |
|---|---|---|---|
| **Render Free Web Service** | 750 instance hrs/mo, 512 MB RAM, 0.1 CPU | Cloud API Gateway only (never runs FFmpeg) | No card required |
| **GitHub Actions (`ubuntu-latest`)** | Private repo: **2,000 mins/mo** Linux + 500 MB artifacts | Ephemeral bounded batch worker (`.github/workflows/cloud-worker.yml`). Installs **`ffmpeg` + `fonts-noto-core`** (for `Noto Sans Devanagari` Hindi ASS subtitles, no Docker!). CPU-only `ECO`/`STANDARD` profiles (`2` threads). | No card required; blocks at quota |
| **Cloudflare Workers Cron** | 100k req/day, 5 Cron triggers, 10 ms CPU | Lightweight scheduler dispatch only (zero media work) | No card required *(R2 requires card — prohibited)* |
| **Supabase Free / Neon Free** | 500 MB PG / 1 GB PG; Supabase Storage **50 MB max single file** | PG (`001`–`007`); Supabase Storage fits `ECO` (`<= 45 MB`), thumbnails, audio & subtitles | No card required |
| **Backblaze B2 Free (Private)** | 10 GB total, 1 GB/day egress | Required for `STANDARD` renders `> 50 MB` (`<= 500 MB`) | No card required for private buckets |

## 3. Remote Verification Status
- Local Windows FFmpeg 9.1 rendering (`ECO` `1280×720` & `720×1280` with Hindi ASS subtitles) is **FUNCTIONALLY VERIFIED**.
- **Remote GitHub Actions Ubuntu rendering remains `UNVERIFIED`** until `AUTOTUBE_API_URL`, `WORKER_SHARED_SECRET`, `DATABASE_URL`, and storage keys are provisioned on GitHub/Render.
