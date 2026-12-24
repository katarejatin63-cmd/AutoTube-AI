# INFRASTRUCTURE.md — Zero-Cost Cloud & Environment Verification

**Cost Policy:** Hard limit of INR 0 additional spending. No credit card required, no automatic upgrades, no Docker, no hidden local laptop fallback for cloud rendering.

## 1. Local Development Host Audit (Observed 2026-12-24)

- **OS:** Microsoft Windows 10 (`Win32NT 10.0.19045.0`, `x64`)
- **Node.js:** `v24.21.0` (built-in `node:sqlite`, `node:crypto`, `fetch`)
- **Package Managers:** `npm 11.19.0`, `pnpm 12.14.0`
- **Python:** `Python 3.13.15`
- **Media Tools (dev/CI verification only):** `ffmpeg 9.1-essentials_build-www.gyan.dev`, `ffprobe`
- **Git:** `2.55.0.windows.5`
- **GitHub CLI (`gh`):** Not installed

## 2. Free Cloud Hosting Feasibility Assessment (No Credit Card, No Docker)

| Requirement / Question | Render (Free Web Service) | GitHub Actions (`ubuntu-latest`) | Cloudflare Workers (Free + Cron) | Supabase (Free Tier) | Neon (Free Tier) |
|---|---|---|---|---|---|
| **Credit card required?** | No | No | No (avoid R2/Paid Workers) | No | No |
| **Auto-charge risk?** | Hard stop / service suspended | Blocked at quota unless budget set | Hard stop at free limits | Hard stop / paused at limit | Hard stop on writes |
| **Background workers permitted?** | **No** (prohibited on Free tier) | **Yes** (job workflows up to 6 hrs) | **No** (10 ms CPU/invocation) | N/A (DB + Storage) | N/A (DB) |
| **Can execute native FFmpeg?** | Unsuitable (512 MB RAM OOM risk, <1 CPU, 30s HTTP timeout) | **Yes** (`apt-get install ffmpeg`, 7 GB RAM, 2 vCPU, no Docker) | No | No | No |
| **Persistent storage?** | **No** (ephemeral filesystem) | Ephemeral runner; 500 MB free artifacts | No (KV limits) | **Yes** (500 MB DB, 1 GB Storage, **50 MB max/file**) | **Yes** (1 GB PG DB) |
| **Scheduled jobs reliable?** | No (sleeps after 15 min inactivity) | Public: cron works. **Private Free repo: `on: schedule` suppressed by GitHub** | **Yes** (up to 3-5 Cron Triggers/account, UTC) | pg_cron limited / pauses if DB idle 7 days | N/A (scales to zero after 5m, wakes on query) |
| **Sleep / Pause behavior** | Sleeps after 15 min HTTP inactivity (30-60s cold start) | N/A (event/dispatch triggered) | Always warm edge | Pauses after 7 days zero DB traffic (resumable) | Scales to zero after 5 min idle; auto-wakes on connection |
| **Bandwidth / Compute caps** | 750 hrs/mo, 5 GB egress/mo | Public: unlimited. Private: **2,000 Linux mins/mo** | 100,000 req/day, 10 ms CPU/req | 5 GB egress + 5 GB cached/mo | 100 CU-hrs/mo, 5 GB egress/mo |
| **Docker needed?** | No (native Node.js buildpack) | No (native Ubuntu apt + Node) | No | No | No |

### Rejected Free Candidates (Evidence-Based)
- **Koyeb:** Free tier now requires credit/debit card verification and disallows Worker services on free instances.
- **Oracle Cloud Always Free:** Requires credit card identity verification and routinely fails provisioning with capacity errors.
- **Hugging Face Inference API (LLM):** Free tier routinely rejects programmatic serverless LLM calls with 402/payment required.

## 3. Selected Zero-Cost Cloud Architecture

To respect the ₹0 / no-card / no-Docker constraints honestly without disguising the user's desktop as a server:

1. **Cloud API Gateway:** **Render Free Web Service** (native Node.js + TypeScript, zero Docker). Serves authenticated REST API for the Desktop UI and records job/heartbeat state. *Limitation disclosed:* spins down after 15 minutes of inactivity; wakes automatically on incoming API or scheduler requests (30–60s cold start).
2. **Cloud Database:** **Supabase Free PostgreSQL** (primary) or **Neon Free PostgreSQL** (backup/alternative with automatic wake-on-query instead of 7-day hard pause). Standard SQL migrations run on either provider via `pg`.
3. **Cloud Heavy Worker & FFmpeg Renderer:** **GitHub Actions (`ubuntu-latest`)** executing `packages/worker` directly on Linux with native `ffmpeg` (`sudo apt-get install -y ffmpeg`). 2,000 free Linux minutes/month on a private repo supports ~12–15 full 8-minute video pipelines per week well within quota (~10–15 min/job × ~12/mo ≈ 150–180 mins/mo). *Limitation disclosed:* artifacts capped at 500 MB (use `retention-days: 1` and upload finished MP4s directly to YouTube / <=50 MB previews to Supabase Storage).
4. **Cloud Scheduler:** **Cloudflare Workers Free Cron Trigger** (no card, UTC cron). Polls the Cloud API scheduler endpoint on schedule (only when due schedules exist—no artificial keep-alive spam!) which dispatches the GitHub Actions worker via GitHub `workflow_dispatch` REST API using a scoped PAT held only on the Cloud API/Worker.
5. **Local Desktop Control Centre:** **Electron + React + Vite** on Windows 10. Communicates exclusively with the Cloud API over HTTPS. Never executes production rendering or background scheduling.

## 4. Zero-Cost AI, TTS & Media Provider Candidates (Verified No-Card)

- **LLMs (Provider-independent adapters):** Google AI Studio (Gemini Flash free tier — note Google data-review terms on free tier), Groq Free Tier (fast open-weight models within RPM/TPD limits), OpenRouter `:free` models (50 RPD / 20 RPM, dynamic availability).
- **TTS (Audio Narration):** **Piper TTS** (GPL-3.0 standalone CLI + verified CC/open `.onnx` Hindi/English voices running inside GitHub Actions worker at ₹0, offline, no API rate limit) and **Kokoro TTS** (Apache-2.0 open-weight Hindi/English). *Edge-TTS* is flagged as non-compliant/ToS-risk (unofficial Microsoft consumer endpoint) and disabled by default.
- **Visual Assets:** Programmatic original SVG→PNG graphics/diagrams (100% original, zero cost/copyright), Wikimedia Commons API (no key, custom User-Agent, per-file license check), NASA Image API (public domain), Pexels/Pixabay free APIs (no card, attribution + caching enforced).
