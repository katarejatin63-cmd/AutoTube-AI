# AutoTube Cloudflare Scheduler Cron Worker

Lightweight edge cron dispatcher (`<= 10ms` CPU on Cloudflare Workers Free plan, no credit card required).
- **Never** performs video rendering or AI generation.
- Calls `POST /api/v1/scheduler/tick` with `X-Scheduler-Token` on schedule (`*/15 * * * *` UTC).
- Configure secrets via Wrangler (`AUTOTUBE_API_URL`, `SCHEDULER_SHARED_SECRET`); never enable R2/paid Workers features without owner approval.
