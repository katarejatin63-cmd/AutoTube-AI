# CLOUDFLARE_LIMITS.md — Verified Free-Tier Quotas & Governance (INR 0)

Verified against official `developers.cloudflare.com` documentation on `2026-12-27`:

| Resource | Free-Tier Limit | Billing / Card Requirement | AutoTube AI Safeguard |
|---|---|---|---|
| Workers Requests | **100,000 / day** | No card required; fails safely on cap | Global + endpoint rate limits; desktop polling minimized |
| Workers Bundle Size | **64 MiB uncompressed** (replaces legacy 3 MB/10 MB compressed cap) | No card required | `autotube-cloud-api` = **`2.41 MiB`** (`2464.34 KiB` / `559.16 KiB` gzipped); `autotube-scheduler-cron` = **`1.61 KiB`** |
| Workers CPU Time | **10 ms / invocation** (active CPU, excl. I/O wait) | No card required | Zero FFmpeg, zero local rendering, isolate-cached Express app |
| Workers Memory | **128 MB / isolate** | No card required | Avoid routing large base64 MP4s through API Worker |
| Subrequests | **50 / invocation** | No card required | Bounded DB queries and single-call dispatch |
| Cron Triggers | **5 / account** (UTC) | No card required | Uses **1** trigger (`*/15 * * * *`) |
| Hyperdrive Free | **100,000 queries / day** (00:00 UTC reset; every statement counts) | Included on Free plan | Bounded pagination, `--caching-disabled` for auth consistency & `skipMigrations: true` |
| **Cloudflare R2** | 10 GB/mo free allowance, **usage-based overages** | **Credit card / subscription checkout REQUIRED** | **DISABLED / NOT PROVISIONED** under INR 0 policy unless explicitly authorized |

## Important Operational Notes
- Exceeding Workers Free / Hyperdrive Free caps stops operations safely until reset — no automatic upgrade or billing occurs without explicitly enrolling in Workers Paid (`$5/mo`).
- Because **no** credit card is added, R2 remains off; use approved private storage (`supabase` Free `<= 50 MB`/file or `backblaze_b2` Free private buckets) configured by the owner.
