# CLOUDFLARE_SCHEDULER.md — Cloudflare Cron Trigger Dispatcher

- **Worker Path:** `workers/scheduler-cron/src/index.ts`
- **Config:** `workers/scheduler-cron/wrangler.toml` (`compatibility_date = "2026-12-23"`)
- **Schedule:** `crons = ["*/15 * * * *"]` (**UTC**, uses **1 of 5** free account Cron Triggers)

## Responsibilities (`scheduled()` handler)
1. Validates `AUTOTUBE_API_URL` (`https://` required, zero embedded credentials) and `SCHEDULER_SHARED_SECRET`.
2. Sends `POST <AUTOTUBE_API_URL>/api/v1/scheduler/tick` with `X-Scheduler-Token`, `redirect: 'manual'`, and `AbortSignal.timeout(15_000)`.
3. AutoTube API `/api/v1/scheduler/tick` reclaims expired task/media/render/upload leases, checks free quotas (`MAX_DAILY_WORKER_RUNS=12`, `MAX_MONTHLY_WORKER_RUNS=100`, `MAX_MONTHLY_WORKER_MINUTES=1500`), enforces cooldown deduplication (`SCHEDULER_DISPATCH_COOLDOWN_SEC=600`), and dispatches `.github/workflows/cloud-worker.yml`.
4. Handles HTTP `429` (quota exhausted) and `423` (AutoTube Shield Emergency Mode active) gracefully without retry storms.
5. **Zero FFmpeg / zero AI generation** runs inside this Worker.
6. Application-level publication schedules continue to honor IANA timezones (`Asia/Kolkata`, `America/Los_Angeles` quota midnight reset) inside the API.
