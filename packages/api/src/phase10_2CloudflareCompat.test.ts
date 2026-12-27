import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';
import { PostgresRepository } from './db/postgresRepository.js';
import { createArtifactStorageAdapter, UnconfiguredCloudStorageAdapter } from './storage/artifactStorage.js';

describe('Phase 10.2: Cloudflare Workers Runtime & Hyperdrive Compatibility', () => {
  it('enforces pg >= 8.16.3 required by Cloudflare Hyperdrive', () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf8')) as {
      dependencies: { pg: string };
    };
    const match = pkg.dependencies.pg.match(/(\d+)\.(\d+)\.(\d+)/);
    expect(match).not.toBeNull();
    const [, maj, min, patch] = match!.map(Number) as [number, number, number, number];
    const ok = maj > 8 || (maj === 8 && (min > 16 || (min === 16 && patch >= 3)));
    expect(ok, `Expected pg >= 8.16.3 for Hyperdrive, got ${pkg.dependencies.pg}`).toBe(true);
  });

  it('allows PostgresRepository with skipMigrations=true without touching local filesystem', async () => {
    const repo = new PostgresRepository('postgresql://user:pass@example.com:5432/autotube', {
      max: 2,
      skipMigrations: true
    });
    // Must return immediately without reading migration files from disk
    await expect(repo.initialize()).resolves.toBeUndefined();
    await repo.close();
  });

  it('blocks local_temp artifact storage in production and fails closed cleanly', async () => {
    const config = loadConfig({
      NODE_ENV: 'production',
      STORAGE_DRIVER: 'postgres',
      DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/autotube',
      ALLOWED_ORIGINS: 'https://app.example.com',
      TOKEN_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      OWNER_BOOTSTRAP_SECRET: 'prod-bootstrap-secret-32-chars-min!',
      WORKER_SHARED_SECRET: 'prod-worker-secret-32-chars-minimum',
      SCHEDULER_SHARED_SECRET: 'prod-scheduler-secret-32-chars-min!',
      ARTIFACT_STORAGE_PROVIDER: 'local_temp'
    });
    const repo = new PostgresRepository(config.databaseUrl!, { max: 1, skipMigrations: true });
    const adapter = createArtifactStorageAdapter(config, repo);
    expect(adapter).toBeInstanceOf(UnconfiguredCloudStorageAdapter);
    await expect(
      adapter.putObject({
        category: 'temp_asset',
        objectKey: 'test.txt',
        data: Buffer.from('hi'),
        mimeType: 'text/plain'
      })
    ).rejects.toThrow('CLOUD_STORAGE_NOT_CONFIGURED');
    await repo.close();
  });

  it('forbids SQLite, FFmpeg, and local .env loading inside workers/cloudflare-api and scheduler-cron', () => {
    const stripComments = (src: string) =>
      src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

    const apiEntry = stripComments(
      fs.readFileSync(path.resolve(__dirname, '../../../workers/cloudflare-api/src/index.ts'), 'utf8')
    );
    expect(apiEntry).toContain('httpServerHandler');
    expect(apiEntry).toContain('createCloudflareWorker');
    expect(apiEntry).not.toMatch(/node:sqlite|dotenv|child_process|ffmpeg/i);

    const adapterSrc = stripComments(
      fs.readFileSync(path.resolve(__dirname, './cloudflareAdapter.ts'), 'utf8')
    );
    expect(adapterSrc).toContain('HYPERDRIVE');
    expect(adapterSrc).toContain('AsyncLocalStorage');
    expect(adapterSrc).not.toMatch(/node:sqlite|dotenv|child_process|ffmpeg/i);

    const cronEntry = stripComments(
      fs.readFileSync(path.resolve(__dirname, '../../../workers/scheduler-cron/src/index.ts'), 'utf8')
    );
    expect(cronEntry).toContain('scheduled(');
    expect(cronEntry).toContain("parsed.protocol !== 'https:'");
    expect(cronEntry).toContain('AbortSignal.timeout');
    expect(cronEntry).not.toMatch(/node:sqlite|dotenv|child_process|ffmpeg/i);

    const wranglerJsonc = fs.readFileSync(
      path.resolve(__dirname, '../../../workers/cloudflare-api/wrangler.jsonc'),
      'utf8'
    );
    expect(wranglerJsonc).toContain('"nodejs_compat"');
    expect(wranglerJsonc).toContain('"HYPERDRIVE"');
    expect(wranglerJsonc).not.toContain('r2_buckets');
    expect(wranglerJsonc).not.toMatch(/postgres(ql)?:\/\//i);
  });

  it('fails closed with HTTP 503 when HYPERDRIVE is missing and registers bridge server only once', async () => {
    const { buildWorkerProcessEnv, createCloudflareWorker } = await import('./cloudflareAdapter.js');
    let registerCount = 0;
    const waitUntilPromises: Promise<unknown>[] = [];

    const worker = createCloudflareWorker(() => {
      registerCount += 1;
      return {
        fetch: async () => new Response(JSON.stringify({ ok: true }), { status: 200 })
      };
    });

    const ctx = {
      waitUntil: (p: Promise<unknown>) => {
        waitUntilPromises.push(p);
      }
    };

    const missingRes = await worker.fetch(
      new Request('https://autotube-cloud-api.example.workers.dev/api/health'),
      { ALLOWED_ORIGINS: 'https://app.example.com' },
      ctx
    );
    expect(missingRes.status).toBe(503);
    const missingBody = (await missingRes.json()) as { error: string };
    expect(missingBody.error).toBe('WORKER_CONFIGURATION_ERROR');
    expect(registerCount).toBe(1);

    const validEnv = {
      HYPERDRIVE: { connectionString: 'postgresql://u:p@db.example.com:5432/autotube' },
      ALLOWED_ORIGINS: 'https://app.example.com',
      TOKEN_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      OWNER_BOOTSTRAP_SECRET: 'prod-bootstrap-secret-32-chars-min!',
      WORKER_SHARED_SECRET: 'prod-worker-secret-32-chars-minimum',
      SCHEDULER_SHARED_SECRET: 'prod-scheduler-secret-32-chars-min!'
    };
    const mapped = buildWorkerProcessEnv(validEnv);
    expect(mapped.NODE_ENV).toBe('production');
    expect(mapped.STORAGE_DRIVER).toBe('postgres');
    expect(mapped.YOUTUBE_LIVE_PUBLISHING_ENABLED).toBe('false');
    expect(mapped.AI_EXTERNAL_PROVIDERS_VERIFIED).toBe('false');

    const ok1 = await worker.fetch(
      new Request('https://autotube-cloud-api.example.workers.dev/api/health'),
      validEnv,
      ctx
    );
    const ok2 = await worker.fetch(
      new Request('https://autotube-cloud-api.example.workers.dev/api/health'),
      validEnv,
      ctx
    );
    expect(ok1.status).toBe(200);
    expect(ok2.status).toBe(200);
    expect(registerCount).toBe(1);
    expect(waitUntilPromises.length).toBe(2);
    await Promise.all(waitUntilPromises);
  });

  it('executes scheduler-cron Worker safely against mocked fetch including 429 quota pause', async () => {
    const mod = await import('../../../workers/scheduler-cron/src/index.js');
    const origFetch = globalThis.fetch;
    try {
      // Rejects HTTP URL
      await expect(
        mod.default.scheduled(
          { cron: '*/15 * * * *' },
          { AUTOTUBE_API_URL: 'http://api.example.com', SCHEDULER_SHARED_SECRET: 's'.repeat(32) }
        )
      ).rejects.toThrow('https://');

      // Handles 429 gracefully without retry storm
      let called = '';
      globalThis.fetch = async (url) => {
        called = String(url);
        return new Response(JSON.stringify({ reason: 'zero_cost_quota_exhausted' }), { status: 429 });
      };
      await expect(
        mod.default.scheduled(
          { cron: '*/15 * * * *' },
          { AUTOTUBE_API_URL: 'https://autotube-cloud-api.example.workers.dev', SCHEDULER_SHARED_SECRET: 's'.repeat(32) }
        )
      ).resolves.toBeUndefined();
      expect(called).toBe('https://autotube-cloud-api.example.workers.dev/api/v1/scheduler/tick');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
