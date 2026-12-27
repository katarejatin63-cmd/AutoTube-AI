export interface HyperdriveBinding {
  readonly connectionString: string;
}

export interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException?(): void;
}

/**
 * Typed Cloudflare Workers bindings for AutoTube AI Cloud API.
 * All secret values MUST be provisioned via `wrangler secret put <NAME>` — never in wrangler.jsonc.
 */
export interface CloudflareApiEnv {
  // Hyperdrive binding connecting to external PostgreSQL (migrations 001-011)
  HYPERDRIVE?: HyperdriveBinding;

  // Non-secret runtime vars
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

  // Encrypted Cloudflare Secrets (`wrangler secret put`)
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
