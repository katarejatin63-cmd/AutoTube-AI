# CLOUDFLARE_ARCHITECTURE.md — Cloudflare Workers API, Hyperdrive & Scheduler

## 1. Binding Architecture

```
[Windows Desktop App: Electron 36.9.5 + React + Vite]
  - Control UI only; fail-closed HTTPS config (zero localhost fallback)
        |  HTTPS (workers.dev)
        v
[Cloudflare Workers API: workers/cloudflare-api/src/index.ts -> packages/api/src/cloudflareAdapter.ts]
  - Official `cloudflare:node` `httpServerHandler({ port: 3000 })` wrapping a single `bridgeApp` + `AsyncLocalStorage` per-request Hyperdrive `Pool` (`max: 2`)
  - Isolate-cached Express `createApp()` preserves in-isolate rate-limiter state & reduces CPU overhead
  - Compatibility Date: `2026-12-23`, Flag: `["nodejs_compat"]`
  - Dry-run bundle (`wrangler@4.177.0 --env=""`): `2464.34 KiB` uncompressed / `559.16 KiB` gzipped (well under Cloudflare's 64 MiB uncompressed Worker limit)
  - ZERO `node:sqlite`, ZERO FFmpeg, ZERO `node:child_process` imports (2 regex matches are security detection rules), ZERO local `.env` loading
        |---> [Cloudflare Hyperdrive (`HYPERDRIVE`)] ---> [External PostgreSQL (migrations 001–011, `pg >= 8.16.3`)]
        |---> [Private Artifact Storage Adapter (`supabase` or `backblaze_b2`; `local_temp` blocked in prod)]
        |---> [Official Google / YouTube APIs (server-side only; live disabled until authorized)]

[Cloudflare Cron Worker: workers/scheduler-cron/src/index.ts]
  - 1 of 5 free Cron Triggers (`*/15 * * * *` UTC, < 10 ms CPU)
  - Calls `POST /api/v1/scheduler/tick` with `X-Scheduler-Token` (`AbortSignal.timeout(15_000)`)
        |---> [GitHub Actions Ephemeral Runner (`.github/workflows/cloud-worker.yml`, ubuntu-latest + FFmpeg + FFprobe + fonts-noto-core)]
```

## 2. Node.js Compatibility Audit Summary
| Module / Pattern | Where Used | Workers Compatibility | Action Taken |
|---|---|---|---|
| `express`, `helmet`, `cors`, `zod` | `packages/api/src/app.ts` | Compatible via `cloudflare:node` `httpServerHandler` | Reused directly — no demo CRUD rewrite |
| `pg` | `postgresRepository.ts` | Requires `pg >= 8.16.3` for Hyperdrive | Upgraded `pg` from `^8.13.3` -> `^8.23.1` |
| `node:fs/promises`, `node:path`, `fileURLToPath` | `postgresRepository.initialize()` | Unsupported in Workers runtime | Added `skipMigrations: true` and lazy path lookup |
| `node:sqlite` | `sqliteRepository.ts`, `factory.ts` | **Unsupported** in Workers | Excluded cleanly — Worker imports `PostgresRepository` directly |
| `node:crypto` (`scryptSync`, `createCipheriv` AES-256-GCM) | `security/crypto.ts` | Supported via `nodejs_compat` | Preserved existing `scrypt` & `v1:`/`v2:` AES-256-GCM formats |
| `node:fs/promises` (`LocalTempArtifactStorage`) | `storage/artifactStorage.ts` | Unsupported in Workers | Production returns `UnconfiguredCloudStorageAdapter` if `local_temp` |
| `node:dns/promises`, `node:http`, `node:https`, `node:net` | `research/researchEngine.ts` | Limited/partial in Workers | Keep verified during live Worker runtime check; note documented in `KNOWN_ISSUES.md` |
| `dotenv` | `server.ts` only | Unsupported / unneeded in Workers | Never imported in `workers/cloudflare-api/src/index.ts` |
| `node:child_process` / FFmpeg | `packages/worker` only | **Prohibited** in Workers | Stays strictly in GitHub Actions runner |

## 3. Protection Boundaries
- **Cloudflare Platform Edge (once deployed):** TLS termination, global edge network, basic free-tier DDoS resilience. Dedicated L3/L4 WAF rules remain **`UNVERIFIED`**.
- **AutoTube Shield (Application Layer):** Owner auth, 12-permission matrix, IP/method/timeout/rate-limit middleware, Credential Vault caller allowlist, Emergency Mode (`423`), OAuth verification, SSRF guards, prompt-injection detection, and redacted audit logging.
