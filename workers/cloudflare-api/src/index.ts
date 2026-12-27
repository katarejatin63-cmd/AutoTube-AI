import { httpServerHandler } from 'cloudflare:node';
import { createCloudflareWorker } from '../../../packages/api/src/cloudflareAdapter.js';
import type { CloudflareApiEnv, ExecutionContextLike } from '../worker-configuration.js';

const VIRTUAL_PORT = 3000;

/**
 * AutoTube AI Cloud API — Cloudflare Workers Entry Point.
 * Reuses the real Express application (`createApp`) via Cloudflare's `cloudflare:node` `httpServerHandler`.
 * Zero `node:sqlite`, zero FFmpeg, zero `node:child_process`, zero local `.env` loading.
 * Uses Hyperdrive PostgreSQL (`pg >= 8.16.3`) with `skipMigrations: true` and per-request Pool teardown.
 */
export default createCloudflareWorker<CloudflareApiEnv, ExecutionContextLike>((bridgeApp) => {
  bridgeApp.listen(VIRTUAL_PORT);
  return httpServerHandler({ port: VIRTUAL_PORT }) as {
    fetch: (request: Request, env: CloudflareApiEnv, ctx: ExecutionContextLike) => Promise<Response>;
  };
});
