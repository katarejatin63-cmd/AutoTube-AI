# INFRASTRUCTURE.md — Zero-Cost Cloud & Environment Verification

**Cost Policy:** Hard limit of INR 0 additional spending. No credit card required, no automatic billing, no Docker, no GPU rental, no hidden local laptop fallback for cloud rendering.

## 1. Local Development Host Audit (Updated Phase 6.1, 2026-12-25)
- **OS:** Microsoft Windows 10 (`x64`)
- **Node.js / pnpm:** `v24.21.0` / `12.14.0` (`pnpm-lock.yaml` with `node-linker=hoisted`)
- **FFmpeg / FFprobe:** `ffmpeg 9.1-essentials_build-www.gyan.dev` & `ffprobe 9.1` (`libx264`, `aac`, `libmp3lame`, `ass`, `subtitles`, `xfade`, `acrossfade`, `zoompan`, `loudnorm`, `drawtext`).
- **Hindi Devanagari Fonts Verified on Windows Host:** `Nirmala.ttf` (`Nirmala UI`), `mangal.ttf`, `aparaj.ttf`, `kokila.ttf`, `utsaah.ttf`.
- **Cloud CLI & Provisioning Audit (Phase 6.1):** `gh` CLI = missing, `wrangler` CLI = missing, Git remote = unset, `.env` = absent, `DATABASE_URL` = unset, `AUTOTUBE_API_URL` = unset, `SUPABASE_*` = unset, `B2_*` = unset, `GITHUB_DISPATCH_TOKEN` = unset.

## 2. Official Free Cloud Infrastructure Strategy
| Service | Free-Tier Quotas | Rendering / Worker Role | Zero-Cost & Timeout Guardrails |
|---|---|---|---|
| **Cloudflare Workers API (`autotube-cloud-api`)** | `100k` req/day, `10 ms` CPU, `128 MB` RAM, `64 MiB` uncompressed limit, `50` subrequests | Primary Cloud API gateway (`cloudflare:node` `httpServerHandler` wrapping Express `createApp()`, zero FFmpeg / zero `node:sqlite`) | No card required; dry-run `2464.34 KiB` (`559.16 KiB` gzipped); fails closed `503` without `HYPERDRIVE` |
| **Cloudflare Hyperdrive (`HYPERDRIVE`)** | **100,000 queries/day** (00:00 UTC reset) | Connects Workers API to external PG (`001`–`011`, `pg >= 8.16.3`, installed `8.23.1`) | Create with `--caching-disabled` for auth/security consistency |
| **Render Free Web Service** *(legacy alt)* | 750 instance hrs/mo, 512 MB RAM, 0.1 CPU | Optional alternative Node host (never runs FFmpeg) | No card required; sleeps after 15m idle |
| **GitHub Actions (`ubuntu-latest`)** | Private repo: **2,000 mins/mo** Linux + 500 MB artifacts | Ephemeral bounded batch worker (`.github/workflows/cloud-worker.yml`, `timeout-minutes: 25`, `fonts-noto-core`, pre-flight secret check, no Docker). | `MAX_DAILY_WORKER_RUNS=12`, `MAX_MONTHLY_WORKER_RUNS=100`, `MAX_MONTHLY_WORKER_MINUTES=1500` |
| **Cloudflare Workers Cron (`autotube-scheduler-cron`)** | 100k req/day, 5 Cron triggers, 10 ms CPU | Lightweight scheduler dispatch only (`*/15 * * * *` -> `POST /api/v1/scheduler/tick`, zero media work) | `1.61 KiB` dry-run; `https://` + `redirect: 'manual'` + `15s` timeout + `429`/`423` pause; no R2 (card required) |
| **Supabase Free / Neon Free** | 500 MB PG / 1 GB PG; Supabase Storage **50 MB max single file** | PG (`001`–`008`); Supabase Storage fits `ECO` (`<= 45 MB`), thumbnails, audio & subtitles | No card required |
| **Backblaze B2 Free (Private)** | 10 GB total, 1 GB/day egress | Required for `STANDARD` renders `> 50 MB` (`<= 500 MB`) | Private buckets only; 9 GB app cap |
| **YouTube Data API v3 (OAuth 2.0)** | `10,000` general units/day + isolated `100` `videos.insert` calls/day bucket (Midnight PT reset) | Incremental `youtube.upload` (`channels.list=1`, `videos.list=1`, `thumbnails.set=50`, `videos.insert=1 bucket call`) | `YOUTUBE_DAILY_QUOTA_LIMIT=9000`, `YOUTUBE_DAILY_UPLOAD_LIMIT=10`, `YOUTUBE_LIVE_PUBLISHING_ENABLED=false` default |

## 3. Verification Status (Phase 9 Honest Separation)
- **Local / Mocked / Sandbox Verification:** Production config failure exits, redacted PG connection refusal handling, mocked Supabase & Backblaze B2 storage adapters, Cloudflare Cron dispatch + duplicate-dispatch cooldown + monthly minute quota, lease expiry/orphan cleanup, local loopback compiled-worker FFmpeg render (`1280×720` Hindi ECO MP4), Phase 7 YouTube upload/scheduling mocks, Phase 8 Analytics & Credential Center mocks, and Phase 9 AutoTube Shield Express API Firewall, scoped vault audits, deterministic threat alerts, session revocation, and Emergency Mode are **VERIFIED LOCALLY**.
- **Live Remote Cloud / Edge WAF / Live OAuth:** **`UNVERIFIED / BLOCKED / REQUIRES AUTHORIZATION`** until owner provisions external free accounts, git remote, TLS/WAF config, and live credentials. Application middleware never claims to replace L3/L4 cloud firewalls or paid WAF services.
- **Desktop Distribution (`Phase 10–10.1`):** Standard per-user non-portable NSIS Windows x64 installer (`release/AutoTube-AI-Setup-0.1.0-x64.exe`, unsigned under INR 0 policy; see [WINDOWS_INSTALLER.md](WINDOWS_INSTALLER.md)). Production desktop builds enforce HTTPS-only cloud endpoints, reject localhost/private/metadata hosts, and start cleanly in `CLOUD API NOT CONFIGURED` until a real remote API URL is supplied.
