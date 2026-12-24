# INFRASTRUCTURE.md — Zero-Cost Cloud & Environment Verification

**Cost Policy:** Hard limit of INR 0 additional spending. No credit card required, no automatic billing, no Docker, no hidden local laptop fallback for cloud rendering.

## 1. Local Development Host Audit (Observed 2026-12-24)

- **OS:** Microsoft Windows 10 (`Win32NT 10.0.19045.0`, `x64`)
- **Node.js:** `v24.21.0` (built-in `node:sqlite`, `node:crypto`, `fetch`)
- **Package Managers:** `npm 11.19.0`, `pnpm 12.14.0`
- **Python:** `Python 3.13.15`
- **Media Tools (dev/CI synthetic validation only):** `ffmpeg 9.1-essentials_build-www.gyan.dev`, `ffprobe`
- **Git:** `2.55.0.windows.5`

## 2. Official Free Cloud Infrastructure Audit (Rechecked Phase 1.1)

| Service | Free-Tier Quotas | CPU / RAM / Filesystem | Sleep / Suspension / Expiry | Card / Billing Protection |
|---|---|---|---|---|
| **Render Free Web Service** (`render.com`) | 750 free instance hrs/mo per workspace; 5 GB/mo outbound bandwidth; 1 free web service runs 24/7 only if no other free services share the pool. | **512 MB RAM, 0.1 CPU**; ephemeral filesystem; **no** background workers or cron jobs on Free tier. | Spins down after **15 min** inactivity (~1 min cold start). Free Render PostgreSQL expires after **30 days** (+14 day grace). | **No credit card required.** Services suspend at free limits instead of auto-charging unless billing is added. |
| **GitHub Actions** (`docs.github.com`) | **Private repo:** **2,000 CI/CD mins/mo** (Linux 1x, Windows 2x, macOS 10x) + **500 MB** Actions artifacts/packages + 10 GB cache. **Public repo:** standard runners free/unlimited. | **Ephemeral bounded batch runner** (NOT a permanent server). `ubuntu-latest` supports native `apt-get install ffmpeg` (no Docker). Max job timeout **360 min (6 hrs)**. | Scheduled workflows (`on: schedule`) **work in private repos** and consume monthly minutes. Public repos disable `on: schedule` after **60 days** of zero repo activity. | **No card required.** Usage blocks automatically once included minutes/storage are exhausted unless payment + spending limit are added. |
| **Cloudflare Workers** (`developers.cloudflare.com`) | **100,000 requests/day** (reset UTC 00:00); up to **5 Cron Triggers/account**. | **10 ms CPU time** per invocation; stateless edge runtime (never renders video). | Always-on edge triggers; Cron runs strictly in UTC. | **No card required** for Workers + Cron. *(Warning: **Cloudflare R2** requires a credit card even for its 10 GB free tier — prohibited under ₹0/no-card policy.)* |
| **Supabase Free** (`supabase.com`) | **500 MB** PostgreSQL; **1 GB** total storage; **50 MB max single file upload**; 5 GB egress/mo; max 2 active projects. | Shared nano CPU (~500 MB RAM). | Pauses after **7 days** of zero DB activity (manually resumable from dashboard). | **No credit card required.** |
| **Neon Free** (Alternative PG) | **1 GB** PostgreSQL storage; 100 CU-hours/mo; 5 GB egress/mo. | Scales up to 2 CU (~8 GB RAM). | Scales compute to zero after **5 min** inactivity and **auto-wakes on query** (no 7-day manual pause). | **No credit card required.** |
| **Backblaze B2 Free** (`backblaze.com`) | **10 GB** object storage free; **1 GB/day** free egress; free Class A/B/C API calls. | S3-compatible & native HTTPS API (`b2_*`). | Always available within daily caps. | **No credit card required for private buckets** (SMS phone verification may be required). **Credit card IS required for public buckets** or pay-as-you-go above 10 GB. |

*Correction vs Phase 0:* Phase 0 previously stated GitHub Actions disables `on: schedule` on private Free repositories. Official `docs.github.com` documentation confirms scheduled workflows run on private repositories and draw from the 2,000-minute monthly allowance (60-day inactivity disabling applies to public repositories).

## 3. Verified Architecture & Zero-Cost Storage Strategy

1. **Cloud API Gateway:** Render Free Web Service (native Node.js, binds `0.0.0.0:$PORT`, `trust proxy = 1`).
2. **Cloud Database:** Supabase Free or Neon Free PostgreSQL (`STORAGE_DRIVER=postgres` strictly enforced in production; SQLite is prohibited outside explicit `development`/`test`).
3. **Cloud Scheduler:** Cloudflare Workers Free Cron (`workers/scheduler-cron`) calling `POST /api/v1/scheduler/tick` with `X-Scheduler-Token`.
4. **Ephemeral Batch Video Worker:** GitHub Actions (`ubuntu-latest`, `.github/workflows/cloud-worker.yml`) executing bounded `worker --once` batch cycles with native FFmpeg, persistent job leases, heartbeat renewal, and retry recovery — terminating cleanly after completion.
5. **Storage Adapter Architecture (`packages/api/src/storage/artifactStorage.ts`):**
   - **Temporary Assets / Runner Scratch:** Ephemeral local worker directory (`LocalTempArtifactStorage` in dev/CI) with 24h TTL cleanup.
   - **Thumbnails & Short Previews (`<= 50 MB`):** Supported on Supabase Free Storage (`SupabaseArtifactStorage` rejects uploads `> 50 MB` before sending).
   - **Full Finished MP4 Renders (`> 50 MB`):** Cannot use Supabase Free (`50 MB` cap) or Cloudflare R2 (requires credit card). Approved zero-cost paths are **Backblaze B2 private buckets** (10 GB free, no card, capped at 9 GB in adapter + 7-day cleanup policy) or direct YouTube private/unlisted upload from the ephemeral worker runner in Phase 7.
