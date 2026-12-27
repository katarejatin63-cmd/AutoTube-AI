# HYPERDRIVE_SETUP.md — PostgreSQL via Cloudflare Hyperdrive

## 1. Key Facts
- Hyperdrive **connects** to an existing PostgreSQL database (Supabase Free / Neon Free) — it does **not** create a database.
- AutoTube AI preserves PostgreSQL migrations **`001`–`011`** unchanged (no conversion to D1).
- Official requirement verified (`developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/`): **`pg >= 8.16.3`** (upgraded to **`^8.23.1`** in `packages/api/package.json`) with `nodejs_compat`.

## 2. Caching Disabled for Security Consistency
Create Hyperdrive with **`--caching-disabled`**:
```powershell
npx wrangler hyperdrive create autotube-pg --connection-string="<POSTGRES_CONNECTION_STRING>" --caching-disabled
```
Why: Authentication sessions, permissions, Emergency Mode locks, Credential Vault metadata, and atomic worker job leases must **never** read stale cached query results.

## 3. Connection Lifecycle (`packages/api/src/cloudflareAdapter.ts`)
- Each request creates a lightweight `new Pool({ connectionString: env.HYPERDRIVE.connectionString, max: 2, idleTimeoutMillis: 5_000, connectionTimeoutMillis: 5_000 })` stored in `AsyncLocalStorage`, while `PostgresRepository` reads the active request pool via `poolProvider` (`skipMigrations: true`).
- `bridgeApp.listen(3000)` + `httpServerHandler({ port: 3000 })` are registered **once** per isolate (never re-bound per request), and the Express app is isolate-cached keyed by config digest so AutoTube Shield rate limiters stay warm inside the isolate.
- `skipMigrations: true` skips filesystem SQL migration scanning inside Worker isolates. Run migrations externally via `pnpm --filter @autotube/api migrate`.
- `finally { ctx.waitUntil(requestPool.end().catch(() => undefined)); }` closes the per-request `Pool` cleanly so sockets are not leaked across Worker invocations.

## 4. Free-Tier Quota
- Hyperdrive Free includes **100,000 database queries per day** (resets 00:00 UTC); every SQL statement counts (including cached statements). Exceeding fails requests safely without automatic billing.
