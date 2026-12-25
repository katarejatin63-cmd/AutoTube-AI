import crypto from 'node:crypto';

export type RuntimeEnvironment = 'development' | 'test' | 'production';

export interface AppConfig {
  port: number;
  host: string;
  nodeEnv: RuntimeEnvironment;
  trustProxy: number | false;
  storageDriver: 'postgres' | 'sqlite';
  databaseUrl: string | undefined;
  sqlitePath: string;
  tokenEncryptionKey: string;
  bootstrapSecret: string;
  workerSharedSecret: string;
  schedulerSharedSecret: string;
  allowedOrigins: string[];
  rateLimitWindowMs: number;
  rateLimitMaxRequests: number;
  authRateLimitMaxRequests: number;
  sessionTtlHours: number;
  maxDailyWorkerRuns: number;
  maxMonthlyWorkerRuns: number;
  maxMonthlyWorkerMinutes: number;
  schedulerDispatchCooldownSec: number;
  googleOAuth: {
    clientId: string | null;
    clientSecret: string | null;
    redirectUri: string | null;
    testingMode: boolean;
  };
  youtubeDailyQuotaLimit: number;
  youtubeDailyUploadLimit: number;
  youtubeLivePublishingEnabled: boolean;
  githubDispatch: {
    owner: string | null;
    repo: string | null;
    workflowId: string;
    token: string | null;
  };
  githubSkillsToken: string | null;
  ai: {
    defaultProvider: 'auto' | 'gemini' | 'openrouter' | 'none';
    externalProvidersEnabled: boolean;
    geminiApiKey: string | null;
    geminiModel: string | null;
    geminiFreeTierConfirmed: boolean;
    openRouterApiKey: string | null;
    openRouterModel: string | null;
    dailyRequestLimit: number;
    monthlyRequestLimit: number;
    maxInputChars: number;
    maxOutputTokens: number;
    maxJobTokens: number;
    requestTimeoutMs: number;
    maxRetries: number;
  };
  artifactStorage: {
    provider: 'local_temp' | 'supabase' | 'backblaze_b2';
    localRoot: string;
    supabaseUrl: string | null;
    supabaseServiceKey: string | null;
    supabaseBucket: string;
    b2KeyId: string | null;
    b2AppKey: string | null;
    b2BucketId: string | null;
    b2BucketName: string | null;
    maxTotalBytes: number;
  };
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function validatePostgresUrl(rawUrl: string | undefined): string {
  if (!rawUrl || rawUrl.trim().length === 0) {
    throw new Error('DATABASE_URL is required when running outside explicit development/test or with postgres driver');
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL');
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('DATABASE_URL must use postgres:// or postgresql:// protocol');
  }
  return rawUrl.trim();
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const rawEnv = env.NODE_ENV?.trim();
  const isExplicitDevOrTest = rawEnv === 'development' || rawEnv === 'test';
  const nodeEnv: RuntimeEnvironment =
    rawEnv === 'development' ? 'development' : rawEnv === 'test' ? 'test' : 'production';

  let storageDriver: 'postgres' | 'sqlite';
  if (!isExplicitDevOrTest) {
    if (env.STORAGE_DRIVER && env.STORAGE_DRIVER !== 'postgres') {
      throw new Error(
        `SQLite is permitted only in explicit NODE_ENV=development or NODE_ENV=test (current NODE_ENV=${rawEnv ?? 'unset'}, STORAGE_DRIVER=${env.STORAGE_DRIVER})`
      );
    }
    storageDriver = 'postgres';
  } else {
    storageDriver = env.STORAGE_DRIVER === 'sqlite' ? 'sqlite' : env.STORAGE_DRIVER === 'postgres' ? 'postgres' : 'sqlite';
  }

  let databaseUrl: string | undefined = env.DATABASE_URL?.trim();
  if (storageDriver === 'postgres') {
    databaseUrl = validatePostgresUrl(databaseUrl);
  }

  if (nodeEnv === 'production') {
    if (!env.TOKEN_ENCRYPTION_KEY || !/^[0-9a-fA-F]{64}$/.test(env.TOKEN_ENCRYPTION_KEY)) {
      throw new Error('Production requires a 64-hex-char TOKEN_ENCRYPTION_KEY');
    }
    if (!env.OWNER_BOOTSTRAP_SECRET || env.OWNER_BOOTSTRAP_SECRET.length < 32) {
      throw new Error('Production requires OWNER_BOOTSTRAP_SECRET of at least 32 characters');
    }
    if (!env.WORKER_SHARED_SECRET || env.WORKER_SHARED_SECRET.length < 32) {
      throw new Error('Production requires WORKER_SHARED_SECRET of at least 32 characters');
    }
    if (!env.SCHEDULER_SHARED_SECRET || env.SCHEDULER_SHARED_SECRET.length < 32) {
      throw new Error('Production requires SCHEDULER_SHARED_SECRET of at least 32 characters');
    }
  }

  const defaultOrigins = isExplicitDevOrTest ? 'http://localhost:5173,http://127.0.0.1:5173' : '';
  const allowedOrigins = (env.ALLOWED_ORIGINS ?? defaultOrigins)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (allowedOrigins.includes('*')) {
    throw new Error('ALLOWED_ORIGINS must never contain wildcard "*" under AutoTube Shield policy');
  }

  const providerRaw = env.ARTIFACT_STORAGE_PROVIDER;
  const storageProvider: AppConfig['artifactStorage']['provider'] =
    providerRaw === 'backblaze_b2'
      ? 'backblaze_b2'
      : providerRaw === 'supabase'
      ? 'supabase'
      : 'local_temp';

  return {
    port: parsePositiveInt(env.PORT, 4000),
    host: env.HOST?.trim() || (nodeEnv === 'production' ? '0.0.0.0' : '127.0.0.1'),
    nodeEnv,
    trustProxy: nodeEnv === 'production' ? 1 : false,
    storageDriver,
    databaseUrl,
    sqlitePath: env.SQLITE_PATH ?? './data/autotube-dev.sqlite',
    tokenEncryptionKey:
      env.TOKEN_ENCRYPTION_KEY && /^[0-9a-fA-F]{64}$/.test(env.TOKEN_ENCRYPTION_KEY)
        ? env.TOKEN_ENCRYPTION_KEY
        : crypto.randomBytes(32).toString('hex'),
    bootstrapSecret:
      env.OWNER_BOOTSTRAP_SECRET && env.OWNER_BOOTSTRAP_SECRET.length >= 16
        ? env.OWNER_BOOTSTRAP_SECRET
        : 'autotube-local-dev-bootstrap-secret-only',
    workerSharedSecret:
      env.WORKER_SHARED_SECRET && env.WORKER_SHARED_SECRET.length >= 16
        ? env.WORKER_SHARED_SECRET
        : 'autotube-local-dev-worker-secret-change-in-prod',
    schedulerSharedSecret:
      env.SCHEDULER_SHARED_SECRET && env.SCHEDULER_SHARED_SECRET.length >= 16
        ? env.SCHEDULER_SHARED_SECRET
        : 'autotube-local-dev-scheduler-secret-change-in-prod',
    allowedOrigins,
    rateLimitWindowMs: parsePositiveInt(env.RATE_LIMIT_WINDOW_MS, 60_000),
    rateLimitMaxRequests: parsePositiveInt(env.RATE_LIMIT_MAX_REQUESTS, 120),
    authRateLimitMaxRequests: parsePositiveInt(env.AUTH_RATE_LIMIT_MAX_REQUESTS, 15),
    sessionTtlHours: parsePositiveInt(env.SESSION_TTL_HOURS, 168),
    maxDailyWorkerRuns: parsePositiveInt(env.MAX_DAILY_WORKER_RUNS, 12),
    maxMonthlyWorkerRuns: parsePositiveInt(env.MAX_MONTHLY_WORKER_RUNS, 100),
    maxMonthlyWorkerMinutes: parsePositiveInt(env.MAX_MONTHLY_WORKER_MINUTES, 1500),
    schedulerDispatchCooldownSec: parsePositiveInt(env.SCHEDULER_DISPATCH_COOLDOWN_SEC, 600),
    googleOAuth: {
      clientId: env.GOOGLE_CLIENT_ID?.trim() || null,
      clientSecret: env.GOOGLE_CLIENT_SECRET?.trim() || null,
      redirectUri: env.GOOGLE_REDIRECT_URI?.trim() || null,
      testingMode: env.GOOGLE_OAUTH_TESTING_MODE !== 'false'
    },
    youtubeDailyQuotaLimit: parsePositiveInt(env.YOUTUBE_DAILY_QUOTA_LIMIT, 9000),
    youtubeDailyUploadLimit: Math.min(parsePositiveInt(env.YOUTUBE_DAILY_UPLOAD_LIMIT, 10), 100),
    youtubeLivePublishingEnabled: env.YOUTUBE_LIVE_PUBLISHING_ENABLED === 'true',
    githubDispatch: {
      owner: env.GITHUB_OWNER?.trim() || null,
      repo: env.GITHUB_REPO?.trim() || null,
      workflowId: env.GITHUB_WORKFLOW_ID?.trim() || 'cloud-worker.yml',
      token: env.GITHUB_DISPATCH_TOKEN?.trim() || null
    },
    githubSkillsToken: env.GITHUB_SKILLS_TOKEN?.trim() || null,
    ai: {
      defaultProvider:
        env.AI_DEFAULT_PROVIDER === 'gemini' ||
        env.AI_DEFAULT_PROVIDER === 'openrouter' ||
        env.AI_DEFAULT_PROVIDER === 'none'
          ? env.AI_DEFAULT_PROVIDER
          : 'auto',
      // Adapters remain modular but disabled by default until a provider is independently verified eligible and compliant.
      externalProvidersEnabled: env.AI_EXTERNAL_PROVIDERS_VERIFIED === 'true',
      geminiApiKey: env.GEMINI_API_KEY?.trim() || null,
      geminiModel: env.GEMINI_MODEL?.trim() || null,
      geminiFreeTierConfirmed: env.GEMINI_FREE_TIER_CONFIRMED === 'true',
      openRouterApiKey: env.OPENROUTER_API_KEY?.trim() || null,
      openRouterModel: env.OPENROUTER_MODEL?.trim() || null,
      dailyRequestLimit: parsePositiveInt(env.AI_DAILY_REQUEST_LIMIT, 40),
      monthlyRequestLimit: parsePositiveInt(env.AI_MONTHLY_REQUEST_LIMIT, 600),
      maxInputChars: parsePositiveInt(env.AI_MAX_INPUT_CHARS, 24_000),
      maxOutputTokens: parsePositiveInt(env.AI_MAX_OUTPUT_TOKENS, 2048),
      maxJobTokens: parsePositiveInt(env.AI_MAX_JOB_TOKENS, 8192),
      requestTimeoutMs: parsePositiveInt(env.AI_REQUEST_TIMEOUT_MS, 30_000),
      maxRetries: Math.min(Math.max(Number.parseInt(env.AI_MAX_RETRIES ?? '2', 10) || 2, 0), 3)
    },
    artifactStorage: {
      provider: storageProvider,
      localRoot: env.LOCAL_STORAGE_ROOT?.trim() || './data/artifacts',
      supabaseUrl: env.SUPABASE_URL?.trim() || null,
      supabaseServiceKey: env.SUPABASE_SERVICE_ROLE_KEY?.trim() || null,
      supabaseBucket: env.SUPABASE_STORAGE_BUCKET?.trim() || 'autotube-assets',
      b2KeyId: env.B2_KEY_ID?.trim() || null,
      b2AppKey: env.B2_APPLICATION_KEY?.trim() || null,
      b2BucketId: env.B2_BUCKET_ID?.trim() || null,
      b2BucketName: env.B2_BUCKET_NAME?.trim() || null,
      maxTotalBytes: parsePositiveInt(env.STORAGE_MAX_TOTAL_BYTES, 900 * 1024 * 1024)
    }
  };
}
