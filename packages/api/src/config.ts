import crypto from 'node:crypto';

export interface AppConfig {
  port: number;
  nodeEnv: 'development' | 'test' | 'production';
  storageDriver: 'postgres' | 'sqlite';
  databaseUrl: string | undefined;
  sqlitePath: string;
  tokenEncryptionKey: string;
  workerSharedSecret: string;
  allowedOrigins: string[];
  rateLimitWindowMs: number;
  rateLimitMaxRequests: number;
  authRateLimitMaxRequests: number;
  sessionTtlHours: number;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv =
    env.NODE_ENV === 'production' ? 'production' : env.NODE_ENV === 'test' ? 'test' : 'development';
  const storageDriver = env.STORAGE_DRIVER === 'postgres' ? 'postgres' : 'sqlite';

  if (nodeEnv === 'production') {
    if (storageDriver !== 'postgres' || !env.DATABASE_URL) {
      throw new Error('Production requires STORAGE_DRIVER=postgres and a valid DATABASE_URL');
    }
    if (!env.TOKEN_ENCRYPTION_KEY || !/^[0-9a-fA-F]{64}$/.test(env.TOKEN_ENCRYPTION_KEY)) {
      throw new Error('Production requires a 64-hex-char TOKEN_ENCRYPTION_KEY');
    }
    if (!env.WORKER_SHARED_SECRET || env.WORKER_SHARED_SECRET.length < 32) {
      throw new Error('Production requires WORKER_SHARED_SECRET of at least 32 characters');
    }
  }

  const allowedOrigins = (
    env.ALLOWED_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173'
  )
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    port: parsePositiveInt(env.PORT, 4000),
    nodeEnv,
    storageDriver,
    databaseUrl: env.DATABASE_URL,
    sqlitePath: env.SQLITE_PATH ?? './data/autotube-dev.sqlite',
    tokenEncryptionKey:
      env.TOKEN_ENCRYPTION_KEY && /^[0-9a-fA-F]{64}$/.test(env.TOKEN_ENCRYPTION_KEY)
        ? env.TOKEN_ENCRYPTION_KEY
        : crypto.randomBytes(32).toString('hex'),
    workerSharedSecret:
      env.WORKER_SHARED_SECRET && env.WORKER_SHARED_SECRET.length >= 16
        ? env.WORKER_SHARED_SECRET
        : 'autotube-local-dev-worker-secret-change-in-prod',
    allowedOrigins,
    rateLimitWindowMs: parsePositiveInt(env.RATE_LIMIT_WINDOW_MS, 60_000),
    rateLimitMaxRequests: parsePositiveInt(env.RATE_LIMIT_MAX_REQUESTS, 120),
    authRateLimitMaxRequests: parsePositiveInt(env.AUTH_RATE_LIMIT_MAX_REQUESTS, 15),
    sessionTtlHours: parsePositiveInt(env.SESSION_TTL_HOURS, 168)
  };
}
