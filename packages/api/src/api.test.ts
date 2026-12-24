import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createStorageRepository } from './db/factory.js';
import { decryptSecret, encryptSecret } from './security/crypto.js';
import { StructuredLogger } from './security/logger.js';
import {
  LocalTempArtifactStorage,
  SUPABASE_FREE_MAX_FILE_BYTES,
  SupabaseArtifactStorage
} from './storage/artifactStorage.js';

function makeTestConfig(overrides: Partial<NodeJS.ProcessEnv> = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    STORAGE_DRIVER: 'sqlite',
    SQLITE_PATH: ':memory:',
    ALLOWED_ORIGINS: 'http://localhost:5173',
    OWNER_BOOTSTRAP_SECRET: 'test-bootstrap-secret-32-chars-min',
    WORKER_SHARED_SECRET: 'test-worker-secret-32-chars-minimum',
    SCHEDULER_SHARED_SECRET: 'test-scheduler-secret-32-chars-min',
    TOKEN_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    RATE_LIMIT_MAX_REQUESTS: '200',
    AUTH_RATE_LIMIT_MAX_REQUESTS: '15',
    ...overrides
  });
}

describe('AutoTube Cloud API & AutoTube Shield (Phase 1 & 1.1)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('enforces production database safety and rejects SQLite or missing secrets outside dev/test', () => {
    expect(() => loadConfig({ NODE_ENV: 'production', STORAGE_DRIVER: 'sqlite' })).toThrow();
    expect(() => loadConfig({ NODE_ENV: 'production', STORAGE_DRIVER: 'postgres' })).toThrow();
    expect(() => loadConfig({ STORAGE_DRIVER: 'sqlite' })).toThrow();
    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        STORAGE_DRIVER: 'postgres',
        DATABASE_URL: 'sqlite://./local.db'
      })
    ).toThrow();
    expect(() => createStorageRepository({ driver: 'sqlite', nodeEnv: 'production' })).toThrow();

    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        STORAGE_DRIVER: 'postgres',
        DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/postgres',
        TOKEN_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        WORKER_SHARED_SECRET: 'prod-worker-secret-at-least-32-characters',
        SCHEDULER_SHARED_SECRET: 'prod-scheduler-secret-at-least-32-chars'
      })
    ).toThrow(/OWNER_BOOTSTRAP_SECRET/);
    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        STORAGE_DRIVER: 'postgres',
        DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/postgres',
        TOKEN_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        OWNER_BOOTSTRAP_SECRET: 'prod-bootstrap-secret-at-least-32-chars',
        WORKER_SHARED_SECRET: 'prod-worker-secret-at-least-32-characters',
        SCHEDULER_SHARED_SECRET: 'prod-scheduler-secret-at-least-32-chars',
        ALLOWED_ORIGINS: '*'
      })
    ).toThrow();

    const validProd = loadConfig({
      NODE_ENV: 'production',
      STORAGE_DRIVER: 'postgres',
      DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/postgres',
      TOKEN_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      OWNER_BOOTSTRAP_SECRET: 'prod-bootstrap-secret-at-least-32-chars',
      WORKER_SHARED_SECRET: 'prod-worker-secret-at-least-32-characters',
      SCHEDULER_SHARED_SECRET: 'prod-scheduler-secret-at-least-32-chars',
      ALLOWED_ORIGINS: 'https://control.autotube.example'
    });
    expect(validProd.storageDriver).toBe('postgres');
    expect(validProd.host).toBe('0.0.0.0');
    expect(validProd.trustProxy).toBe(1);
  });

  it('AT-02 & AT-32: reports healthy DB when connected and degraded 503 when DB fails', async () => {
    const repo = createStorageRepository({ driver: 'sqlite', nodeEnv: 'test', sqlitePath: ':memory:' });
    await repo.initialize();
    const app = createApp({ config: makeTestConfig(), repo });

    const okRes = await request(app).get('/api/health');
    expect(okRes.status).toBe(200);
    expect(okRes.body.status).toBe('ok');
    expect(okRes.body.database.driver).toBe('sqlite-dev');
    expect(okRes.body.database.connected).toBe(true);

    await repo.close();
    const degradedRes = await request(app).get('/api/health');
    expect(degradedRes.status).toBe(503);
    expect(degradedRes.body.status).toBe('degraded');
    expect(degradedRes.body.database.connected).toBe(false);
    expect(degradedRes.body.database.error).toBeTruthy();
  });

  it('AT-03 & AT-27: authenticates owner securely, blocks concurrent bootstrap races, revokes logout, and redacts logs', async () => {
    const logLines: string[] = [];
    const logger = new StructuredLogger((line) => logLines.push(line));
    const repo = createStorageRepository({ driver: 'sqlite', nodeEnv: 'test', sqlitePath: ':memory:' });
    await repo.initialize();
    cleanups.push(() => repo.close());

    const config = makeTestConfig();
    const app = createApp({ config, repo, logger });

    // Unauthorized visitor without provisioning token is blocked before owner exists
    const hijackAttempt = await request(app)
      .post('/api/v1/auth/bootstrap')
      .send({ email: 'attacker@evil.local', password: 'StrongPassword#2026' });
    expect(hijackAttempt.status).toBe(403);
    expect(hijackAttempt.body.error).toBe('UNAUTHORIZED_BOOTSTRAP');

    // Fire 5 simultaneous authorized bootstrap attempts: strictly 1 succeeds (201), 4 conflict (409)
    const raceResults = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        request(app)
          .post('/api/v1/auth/bootstrap')
          .set('X-Bootstrap-Token', config.bootstrapSecret)
          .send({
            email: `owner${idx}@autotube.local`,
            password: 'StrongPassword#2026',
            displayName: `Owner ${idx}`
          })
      )
    );
    const createdResponses = raceResults.filter((r) => r.status === 201);
    const conflictResponses = raceResults.filter((r) => r.status === 409);
    expect(createdResponses.length).toBe(1);
    expect(conflictResponses.length).toBe(4);
    expect(await repo.getUserCount()).toBe(1);

    const winnerEmail = createdResponses[0]!.body.user.email as string;
    const token = createdResponses[0]!.body.token as string;
    expect(token.length).toBeGreaterThan(20);

    // Invalid login fails
    const badLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: winnerEmail, password: 'WrongPassword!' });
    expect(badLogin.status).toBe(401);

    // Valid login succeeds
    const goodLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: winnerEmail, password: 'StrongPassword#2026' });
    expect(goodLogin.status).toBe(200);
    const loginToken = goodLogin.body.token as string;

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe(winnerEmail);

    // Logout revokes token
    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${loginToken}`);
    expect(logoutRes.status).toBe(200);

    const afterLogout = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginToken}`);
    expect(afterLogout.status).toBe(401);

    logger.info('debug_test', {
      authorization: `Bearer ${token}`,
      password: 'StrongPassword#2026',
      refreshToken: 'ya29.secret_oauth_token_value'
    });
    const combinedLogs = logLines.join('\n');
    expect(combinedLogs).not.toContain('StrongPassword#2026');
    expect(combinedLogs).not.toContain(token);
    expect(combinedLogs).not.toContain('ya29.secret_oauth_token_value');
  });

  it('AT-05: persists channel configuration across database/API restarts', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autotube-persist-'));
    const dbFile = path.join(tmpDir, 'test.sqlite');
    cleanups.push(async () => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    const config = makeTestConfig({ SQLITE_PATH: dbFile });
    const repo1 = createStorageRepository({ driver: 'sqlite', nodeEnv: 'test', sqlitePath: dbFile });
    await repo1.initialize();
    const app1 = createApp({ config, repo: repo1 });

    const boot = await request(app1)
      .post('/api/v1/auth/bootstrap')
      .set('X-Bootstrap-Token', config.bootstrapSecret)
      .send({ email: 'owner@autotube.local', password: 'StrongPassword#2026' });
    const token = boot.body.token as string;

    const created = await request(app1)
      .post('/api/v1/channels')
      .set('Authorization', `Bearer ${token}`)
      .send({
        channelName: 'Vigyan Cosmos Hindi',
        niche: 'Science and Physics',
        targetAudience: 'Students',
        language: 'Hindi',
        preferredDurationSec: 480,
        publishingFrequency: '3 videos per week',
        visualStyle: 'Cinematic scientific illustrations',
        voicePreference: 'Natural Hindi narration',
        publishingMode: 'approval'
      });
    expect(created.status).toBe(201);
    const channelId = created.body.channel.id as string;

    await repo1.close();

    const repo2 = createStorageRepository({ driver: 'sqlite', nodeEnv: 'test', sqlitePath: dbFile });
    await repo2.initialize();
    cleanups.push(() => repo2.close());
    const app2 = createApp({ config, repo: repo2 });

    const fetched = await request(app2)
      .get(`/api/v1/channels/${channelId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(fetched.status).toBe(200);
    expect(fetched.body.channel.channelName).toBe('Vigyan Cosmos Hindi');
    expect(fetched.body.channel.language).toBe('Hindi');
    expect(fetched.body.channel.connectionStatus).toBe('DISCONNECTED');
  });

  it('AT-26: AutoTube Shield blocks unauthorized access, CORS spoofing, bad worker/scheduler tokens, and rate limits', async () => {
    const repo = createStorageRepository({ driver: 'sqlite', nodeEnv: 'test', sqlitePath: ':memory:' });
    await repo.initialize();
    cleanups.push(() => repo.close());

    const config = makeTestConfig({ AUTH_RATE_LIMIT_MAX_REQUESTS: '2' });
    const app = createApp({ config, repo });

    const boot = await request(app)
      .post('/api/v1/auth/bootstrap')
      .set('X-Bootstrap-Token', config.bootstrapSecret)
      .send({ email: 'owner@autotube.local', password: 'StrongPassword#2026' });
    expect(boot.status).toBe(201);

    const unauth = await request(app).get('/api/v1/channels');
    expect(unauth.status).toBe(401);

    const corsBlocked = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil-phishing-site.example');
    expect(corsBlocked.status).toBe(403);
    expect(corsBlocked.body.error).toBe('CORS_ORIGIN_BLOCKED');

    const badWorker = await request(app)
      .post('/api/v1/workers/heartbeat')
      .set('X-Worker-Token', 'wrong-secret')
      .send({ workerId: 'w-1', environment: 'linux', capabilities: [] });
    expect(badWorker.status).toBe(403);

    const badScheduler = await request(app)
      .post('/api/v1/scheduler/tick')
      .set('X-Scheduler-Token', 'wrong-scheduler-secret');
    expect(badScheduler.status).toBe(403);

    await request(app).post('/api/v1/auth/login').send({ email: 'a@b.com', password: 'x' });
    const rateLimited = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'a@b.com', password: 'x' });
    expect(rateLimited.status).toBe(429);

    const eventsRes = await request(app)
      .get('/api/v1/shield/events')
      .set('Authorization', `Bearer ${boot.body.token}`);
    expect(eventsRes.status).toBe(200);
    const eventTypes = (eventsRes.body.events as Array<{ eventType: string }>).map((e) => e.eventType);
    expect(eventTypes).toContain('UNAUTHORIZED_API_ACCESS');
    expect(eventTypes).toContain('CORS_ORIGIN_BLOCKED');
    expect(eventTypes).toContain('UNAUTHORIZED_WORKER_ACCESS');
    expect(eventTypes).toContain('UNAUTHORIZED_SCHEDULER_ACCESS');
    expect(eventTypes).toContain('AUTH_RATE_LIMIT_EXCEEDED');
  });

  it('enforces worker lease ownership, timeout recovery, retry limits, and zero-cost scheduler quotas', async () => {
    const repo = createStorageRepository({ driver: 'sqlite', nodeEnv: 'test', sqlitePath: ':memory:' });
    await repo.initialize();
    cleanups.push(() => repo.close());
    const config = makeTestConfig({ MAX_DAILY_WORKER_RUNS: '1' });
    const app = createApp({ config, repo });

    const boot = await request(app)
      .post('/api/v1/auth/bootstrap')
      .set('X-Bootstrap-Token', config.bootstrapSecret)
      .send({ email: 'owner@autotube.local', password: 'StrongPassword#2026' });
    const token = boot.body.token as string;

    // Create task
    const created = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${token}`)
      .send({
        objective: 'Test lease recovery and retry bounds',
        triggerSource: 'system_probe',
        idempotencyKey: 'lease-test-1'
      });
    expect(created.status).toBe(201);
    const taskId = created.body.task.id as string;

    // Worker A leases task
    const leaseA = await request(app)
      .post('/api/v1/workers/lease')
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({ workerId: 'worker-alpha', leaseSeconds: 30 });
    expect(leaseA.status).toBe(200);
    expect(leaseA.body.task.leasedByWorkerId).toBe('worker-alpha');

    // Worker B cannot hijack or complete Worker A's lease
    const hijackHb = await request(app)
      .post(`/api/v1/workers/tasks/${taskId}/heartbeat`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({ workerId: 'worker-beta', leaseSeconds: 60 });
    expect(hijackHb.status).toBe(403);
    expect(hijackHb.body.error).toBe('LEASE_OWNERSHIP_MISMATCH');

    const hijackComplete = await request(app)
      .post(`/api/v1/workers/tasks/${taskId}/complete`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({ workerId: 'worker-beta', status: 'ANALYZED' });
    expect(hijackComplete.status).toBe(403);

    // Worker A fails retryably -> requeued (retryCount = 1)
    const retry1 = await request(app)
      .post(`/api/v1/workers/tasks/${taskId}/complete`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({ workerId: 'worker-alpha', status: 'FAILED', retryable: true, errorInfo: 'Transient error 1' });
    expect(retry1.status).toBe(200);
    expect(retry1.body.task.state).toBe('QUEUED');
    expect(retry1.body.task.retryCount).toBe(1);

    // Simulate lease expiry recovery via reclaimExpiredLeases
    const leaseB = await request(app)
      .post('/api/v1/workers/lease')
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({ workerId: 'worker-beta', leaseSeconds: 30 });
    expect(leaseB.body.task.state).toBe('RUNNING');

    const futureIso = new Date(Date.now() + 120_000).toISOString();
    const reclaimed = await repo.reclaimExpiredLeases(futureIso);
    expect(reclaimed.length).toBe(1);
    expect(reclaimed[0]!.state).toBe('QUEUED');
    expect(reclaimed[0]!.retryCount).toBe(2);

    // Exhaust maxRetries (3) -> final failure moves to FAILED permanently
    await request(app)
      .post('/api/v1/workers/lease')
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({ workerId: 'worker-gamma', leaseSeconds: 30 });
    const retry3 = await request(app)
      .post(`/api/v1/workers/tasks/${taskId}/complete`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({ workerId: 'worker-gamma', status: 'FAILED', retryable: true, errorInfo: 'Transient error 3' });
    expect(retry3.body.task.retryCount).toBe(3);
    expect(retry3.body.task.state).toBe('QUEUED');

    await request(app)
      .post('/api/v1/workers/lease')
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({ workerId: 'worker-delta', leaseSeconds: 30 });
    const terminalFail = await request(app)
      .post(`/api/v1/workers/tasks/${taskId}/complete`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({ workerId: 'worker-delta', status: 'FAILED', retryable: true, errorInfo: 'Exhausted' });
    expect(terminalFail.body.task.state).toBe('FAILED');

    // Scheduler tick when GitHub dispatch not configured reports honestly; enforces daily quota cap
    await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${token}`)
      .send({ objective: 'Queued task', triggerSource: 'system_probe', idempotencyKey: 'sched-test-1' });
    const tickUnconfigured = await request(app)
      .post('/api/v1/scheduler/tick')
      .set('X-Scheduler-Token', config.schedulerSharedSecret);
    expect(tickUnconfigured.status).toBe(200);
    expect(tickUnconfigured.body.dispatched).toBe(false);
    expect(tickUnconfigured.body.reason).toBe('github_dispatch_not_configured');

    await repo.recordWorkerDispatchRun({ triggerSource: 'scheduler', taskId: null, status: 'dispatched' });
    const tickQuotaBlocked = await request(app)
      .post('/api/v1/scheduler/tick')
      .set('X-Scheduler-Token', config.schedulerSharedSecret);
    expect(tickQuotaBlocked.status).toBe(429);
    expect(tickQuotaBlocked.body.reason).toBe('zero_cost_quota_exhausted');
  });

  it('validates storage adapter limits, path safety, cleanup policies, and AES-256-GCM vaulting', async () => {
    const keyHex = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const sealed = encryptSecret('oauth_refresh_token_demo', keyHex);
    expect(sealed).not.toContain('oauth_refresh_token_demo');
    expect(decryptSecret(sealed, keyHex)).toBe('oauth_refresh_token_demo');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autotube-storage-'));
    cleanups.push(async () => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    const repo = createStorageRepository({ driver: 'sqlite', nodeEnv: 'test', sqlitePath: ':memory:' });
    await repo.initialize();
    cleanups.push(() => repo.close());

    // Supabase Free 50 MB single-file upload limit enforced before network calls
    const supa = new SupabaseArtifactStorage(
      { url: 'https://example.supabase.co', serviceKey: 'dummy', bucket: 'assets' },
      repo
    );
    const oversized = Buffer.alloc(SUPABASE_FREE_MAX_FILE_BYTES + 1);
    await expect(
      supa.putObject({
        category: 'rendered_video',
        objectKey: 'videos/too-big.mp4',
        data: oversized,
        mimeType: 'video/mp4'
      })
    ).rejects.toThrow(/50 MB/);

    // LocalTempArtifactStorage enforces path traversal, total quota, and TTL cleanup
    const localStore = new LocalTempArtifactStorage(tmpDir, repo, 2048);
    await expect(
      localStore.putObject({
        category: 'temp_asset',
        objectKey: '../escape.txt',
        data: Buffer.from('bad'),
        mimeType: 'text/plain'
      })
    ).rejects.toThrow(/Unsafe storage object key/);

    const saved = await localStore.putObject({
      category: 'temp_asset',
      objectKey: 'temp/scene1.bmp',
      data: Buffer.alloc(1024, 1),
      mimeType: 'image/bmp',
      ttlHours: 1
    });
    expect(saved.sizeBytes).toBe(1024);

    // Exceeding total quota rejects cleanly
    await expect(
      localStore.putObject({
        category: 'thumbnail',
        objectKey: 'thumbs/overflow.png',
        data: Buffer.alloc(1500, 2),
        mimeType: 'image/png'
      })
    ).rejects.toThrow(/quota exceeded/);

    // Cleanup past TTL deletes file and updates DB record
    const futureIso = new Date(Date.now() + 2 * 3600_000).toISOString();
    const cleanupReport = await localStore.runCleanup(futureIso);
    expect(cleanupReport.deleted).toBe(1);
    expect(fs.existsSync(path.join(tmpDir, 'temp/scene1.bmp'))).toBe(false);
    const afterRecord = await repo.getStorageObjectByKey('temp/scene1.bmp');
    expect(afterRecord?.deletedAt).not.toBeNull();
  });
});
