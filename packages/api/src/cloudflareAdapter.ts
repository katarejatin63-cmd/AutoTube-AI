import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import express, { type Express } from 'express';
import { Pool } from 'pg';
import { redactString } from '@autotube/shared';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { PostgresRepository } from './db/postgresRepository.js';
import { StructuredLogger } from './security/logger.js';

export interface HyperdriveBindingLike {
  readonly connectionString: string;
}

export interface WorkerExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException?(): void;
}

export interface CloudflareApiEnvLike {
  HYPERDRIVE?: HyperdriveBindingLike;
  NODE_ENV?: string;
  STORAGE_DRIVER?: string;
  ALLOWED_ORIGINS?: string;
  YOUTUBE_LIVE_PUBLISHING_ENABLED?: string;
  YOUTUBE_DAILY_QUOTA_LIMIT?: string;
  YOUTUBE_DAILY_UPLOAD_LIMIT?: string;
  AI_EXTERNAL_PROVIDERS_VERIFIED?: string;
  GOOGLE_OAUTH_TESTING_MODE?: string;
  MAX_DAILY_WORKER_RUNS?: string;
  MAX_MONTHLY_WORKER_RUNS?: string;
  MAX_MONTHLY_WORKER_MINUTES?: string;
  SCHEDULER_DISPATCH_COOLDOWN_SEC?: string;
  ARTIFACT_STORAGE_PROVIDER?: string;
  SUPABASE_BUCKET?: string;
  GITHUB_DISPATCH_OWNER?: string;
  GITHUB_DISPATCH_REPO?: string;
  GITHUB_DISPATCH_WORKFLOW_ID?: string;
  GOOGLE_REDIRECT_URI?: string;
  TOKEN_ENCRYPTION_KEY?: string;
  OWNER_BOOTSTRAP_SECRET?: string;
  WORKER_SHARED_SECRET?: string;
  SCHEDULER_SHARED_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GITHUB_DISPATCH_TOKEN?: string;
  GITHUB_SKILLS_TOKEN?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_KEY?: string;
  B2_KEY_ID?: string;
  B2_APP_KEY?: string;
  B2_BUCKET_ID?: string;
  B2_BUCKET_NAME?: string;
  GEMINI_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
}

interface RequestStore {
  pool: Pool;
  app: Express;
}

/**
 * Pure helper converting Cloudflare Worker bindings into a validated AutoTube AppConfig env map.
 * Strictly prohibits SQLite fallback and fails closed if HYPERDRIVE or required secrets are absent.
 */
export function buildWorkerProcessEnv(env: CloudflareApiEnvLike): Record<string, string | undefined> {
  if (!env.HYPERDRIVE?.connectionString) {
    throw new Error('HYPERDRIVE binding is missing. Configure PostgreSQL Hyperdrive before serving production traffic.');
  }
  return {
    NODE_ENV: 'production',
    STORAGE_DRIVER: 'postgres',
    DATABASE_URL: env.HYPERDRIVE.connectionString,
    ALLOWED_ORIGINS: env.ALLOWED_ORIGINS,
    YOUTUBE_LIVE_PUBLISHING_ENABLED: env.YOUTUBE_LIVE_PUBLISHING_ENABLED ?? 'false',
    YOUTUBE_DAILY_QUOTA_LIMIT: env.YOUTUBE_DAILY_QUOTA_LIMIT,
    YOUTUBE_DAILY_UPLOAD_LIMIT: env.YOUTUBE_DAILY_UPLOAD_LIMIT,
    AI_EXTERNAL_PROVIDERS_VERIFIED: env.AI_EXTERNAL_PROVIDERS_VERIFIED ?? 'false',
    GOOGLE_OAUTH_TESTING_MODE: env.GOOGLE_OAUTH_TESTING_MODE ?? 'true',
    MAX_DAILY_WORKER_RUNS: env.MAX_DAILY_WORKER_RUNS,
    MAX_MONTHLY_WORKER_RUNS: env.MAX_MONTHLY_WORKER_RUNS,
    MAX_MONTHLY_WORKER_MINUTES: env.MAX_MONTHLY_WORKER_MINUTES,
    SCHEDULER_DISPATCH_COOLDOWN_SEC: env.SCHEDULER_DISPATCH_COOLDOWN_SEC,
    ARTIFACT_STORAGE_PROVIDER: env.ARTIFACT_STORAGE_PROVIDER ?? 'supabase',
    SUPABASE_BUCKET: env.SUPABASE_BUCKET,
    GITHUB_DISPATCH_OWNER: env.GITHUB_DISPATCH_OWNER,
    GITHUB_DISPATCH_REPO: env.GITHUB_DISPATCH_REPO,
    GITHUB_DISPATCH_WORKFLOW_ID: env.GITHUB_DISPATCH_WORKFLOW_ID,
    GOOGLE_REDIRECT_URI: env.GOOGLE_REDIRECT_URI,
    TOKEN_ENCRYPTION_KEY: env.TOKEN_ENCRYPTION_KEY,
    OWNER_BOOTSTRAP_SECRET: env.OWNER_BOOTSTRAP_SECRET,
    WORKER_SHARED_SECRET: env.WORKER_SHARED_SECRET,
    SCHEDULER_SHARED_SECRET: env.SCHEDULER_SHARED_SECRET,
    GOOGLE_CLIENT_ID: env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: env.GOOGLE_CLIENT_SECRET,
    GITHUB_DISPATCH_TOKEN: env.GITHUB_DISPATCH_TOKEN,
    GITHUB_SKILLS_TOKEN: env.GITHUB_SKILLS_TOKEN,
    SUPABASE_URL: env.SUPABASE_URL,
    SUPABASE_SERVICE_KEY: env.SUPABASE_SERVICE_KEY,
    B2_KEY_ID: env.B2_KEY_ID,
    B2_APP_KEY: env.B2_APP_KEY,
    B2_BUCKET_ID: env.B2_BUCKET_ID,
    B2_BUCKET_NAME: env.B2_BUCKET_NAME,
    GEMINI_API_KEY: env.GEMINI_API_KEY,
    OPENROUTER_API_KEY: env.OPENROUTER_API_KEY
  };
}

export interface CloudflareWorkerHandler<TEnv extends CloudflareApiEnvLike, TCtx extends WorkerExecutionContextLike> {
  fetch(request: Request, env: TEnv, ctx: TCtx): Promise<Response>;
}

/**
 * Wraps AutoTube's real Express application (`createApp`) for Cloudflare Workers using
 * a single `bridgeApp` registered once via `registerBridgeServer` (`cloudflare:node` `httpServerHandler`).
 *
 * - Per-request Hyperdrive `Pool` (`max: 2`) is stored in AsyncLocalStorage and torn down via `ctx.waitUntil`.
 * - Isolate-cached `Express` app preserves in-process rate limiter state and avoids rebuilding routers on every request.
 * - Fails closed with redacted HTTP 503 `WORKER_CONFIGURATION_ERROR` if HYPERDRIVE or required secrets are missing.
 */
export function createCloudflareWorker<
  TEnv extends CloudflareApiEnvLike = CloudflareApiEnvLike,
  TCtx extends WorkerExecutionContextLike = WorkerExecutionContextLike
>(
  registerBridgeServer: (bridgeApp: Express) => {
    fetch: (request: Request, env: TEnv, ctx: TCtx) => Promise<Response>;
  }
): CloudflareWorkerHandler<TEnv, TCtx> {
  const requestStorage = new AsyncLocalStorage<RequestStore>();
  const bridgeApp = express();
  bridgeApp.disable('x-powered-by');
  bridgeApp.use((req, res, next) => {
    const store = requestStorage.getStore();
    if (!store) {
      res.status(503).json({
        error: 'WORKER_CONTEXT_MISSING',
        message: 'Cloudflare Worker request context unavailable'
      });
      return;
    }
    store.app(req, res, next);
  });

  const bridgeHandler = registerBridgeServer(bridgeApp);
  let cachedConfigDigest: string | null = null;
  let cachedApp: Express | null = null;

  function getOrCreateApp(workerEnv: Record<string, string | undefined>): Express {
    const digest = crypto.createHash('sha256').update(JSON.stringify(workerEnv)).digest('hex');
    if (cachedApp && cachedConfigDigest === digest) {
      return cachedApp;
    }
    const config = loadConfig(workerEnv);
    const logger = new StructuredLogger();
    const repo = new PostgresRepository(workerEnv.DATABASE_URL!, {
      skipMigrations: true,
      poolProvider: () => {
        const store = requestStorage.getStore();
        if (!store) {
          throw new Error('PostgresRepository accessed outside active Cloudflare Worker request context');
        }
        return store.pool;
      }
    });
    cachedApp = createApp({ config, repo, logger });
    cachedConfigDigest = digest;
    return cachedApp;
  }

  return {
    async fetch(request: Request, env: TEnv, ctx: TCtx): Promise<Response> {
      let workerEnv: Record<string, string | undefined>;
      let app: Express;
      try {
        workerEnv = buildWorkerProcessEnv(env);
        app = getOrCreateApp(workerEnv);
      } catch (err) {
        const safeMessage = redactString(err instanceof Error ? err.message : 'Worker startup failed');
        return new Response(
          JSON.stringify({
            error: 'WORKER_CONFIGURATION_ERROR',
            message: safeMessage
          }),
          {
            status: 503,
            headers: { 'Content-Type': 'application/json' }
          }
        );
      }

      const requestPool = new Pool({
        connectionString: workerEnv.DATABASE_URL!,
        max: 2,
        idleTimeoutMillis: 5_000,
        connectionTimeoutMillis: 5_000
      });

      try {
        return await requestStorage.run({ pool: requestPool, app }, async () => {
          return await bridgeHandler.fetch(request, env, ctx);
        });
      } finally {
        ctx.waitUntil(requestPool.end().catch(() => undefined));
      }
    }
  };
}
