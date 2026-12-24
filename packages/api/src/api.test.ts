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

function makeTestConfig(overrides: Partial<NodeJS.ProcessEnv> = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    STORAGE_DRIVER: 'sqlite',
    SQLITE_PATH: ':memory:',
    ALLOWED_ORIGINS: 'http://localhost:5173',
    WORKER_SHARED_SECRET: 'test-worker-secret-32-chars-minimum',
    TOKEN_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    RATE_LIMIT_MAX_REQUESTS: '200',
    AUTH_RATE_LIMIT_MAX_REQUESTS: '5',
    ...overrides
  });
}

describe('AutoTube Cloud API & AutoTube Shield (Phase 1)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('AT-02 & AT-32: reports healthy DB when connected and degraded 503 when DB fails', async () => {
    const repo = createStorageRepository({ driver: 'sqlite', sqlitePath: ':memory:' });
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

  it('AT-03 & AT-27: authenticates owner securely, revokes logout, and redacts credentials from logs', async () => {
    const logLines: string[] = [];
    const logger = new StructuredLogger((line) => logLines.push(line));
    const repo = createStorageRepository({ driver: 'sqlite', sqlitePath: ':memory:' });
    await repo.initialize();
    cleanups.push(() => repo.close());

    const app = createApp({ config: makeTestConfig(), repo, logger });

    const bootstrapRes = await request(app)
      .post('/api/v1/auth/bootstrap')
      .send({ email: 'owner@autotube.local', password: 'StrongPassword#2026', displayName: 'Owner' });
    expect(bootstrapRes.status).toBe(201);
    const token = bootstrapRes.body.token as string;
    expect(token.length).toBeGreaterThan(20);

    // Second bootstrap attempt is blocked with 409
    const secondBootstrap = await request(app)
      .post('/api/v1/auth/bootstrap')
      .send({ email: 'attacker@evil.local', password: 'StrongPassword#2026' });
    expect(secondBootstrap.status).toBe(409);

    // Invalid login fails
    const badLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@autotube.local', password: 'WrongPassword!' });
    expect(badLogin.status).toBe(401);

    // Valid login succeeds
    const goodLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@autotube.local', password: 'StrongPassword#2026' });
    expect(goodLogin.status).toBe(200);
    const loginToken = goodLogin.body.token as string;

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe('owner@autotube.local');

    // Logout revokes token
    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${loginToken}`);
    expect(logoutRes.status).toBe(200);

    const afterLogout = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginToken}`);
    expect(afterLogout.status).toBe(401);

    // Log redaction check even if a secret is accidentally passed into logger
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
    const repo1 = createStorageRepository({ driver: 'sqlite', sqlitePath: dbFile });
    await repo1.initialize();
    const app1 = createApp({ config, repo: repo1 });

    const boot = await request(app1)
      .post('/api/v1/auth/bootstrap')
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

    // Close DB cleanly to simulate API restart
    await repo1.close();

    const repo2 = createStorageRepository({ driver: 'sqlite', sqlitePath: dbFile });
    await repo2.initialize();
    cleanups.push(() => repo2.close());
    const app2 = createApp({ config, repo: repo2 });

    const fetched = await request(app2)
      .get(`/api/v1/channels/${channelId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(fetched.status).toBe(200);
    expect(fetched.body.channel.channelName).toBe('Vigyan Cosmos Hindi');
    expect(fetched.body.channel.language).toBe('Hindi');
    expect(fetched.body.channel.connectionStatus).toBe('disconnected');
  });

  it('AT-26: AutoTube Shield blocks unauthorized access, CORS spoofing, bad worker tokens, and enforces rate limits', async () => {
    const repo = createStorageRepository({ driver: 'sqlite', sqlitePath: ':memory:' });
    await repo.initialize();
    cleanups.push(() => repo.close());

    const config = makeTestConfig({ AUTH_RATE_LIMIT_MAX_REQUESTS: '2' });
    const app = createApp({ config, repo });

    // Bootstrap owner first before exhausting auth rate limit from this test IP
    const boot = await request(app)
      .post('/api/v1/auth/bootstrap')
      .send({ email: 'owner@autotube.local', password: 'StrongPassword#2026' });
    expect(boot.status).toBe(201);

    // Unauthenticated API access rejected
    const unauth = await request(app).get('/api/v1/channels');
    expect(unauth.status).toBe(401);

    // Unlisted CORS origin blocked
    const corsBlocked = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil-phishing-site.example');
    expect(corsBlocked.status).toBe(403);
    expect(corsBlocked.body.error).toBe('CORS_ORIGIN_BLOCKED');

    // Invalid worker token blocked
    const badWorker = await request(app)
      .post('/api/v1/workers/heartbeat')
      .set('X-Worker-Token', 'wrong-secret')
      .send({ workerId: 'w-1', environment: 'linux', capabilities: [] });
    expect(badWorker.status).toBe(403);

    // Auth rate limit triggers after max requests (bootstrap counted as 1; 2 logins hit cap)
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
    expect(eventTypes).toContain('AUTH_RATE_LIMIT_EXCEEDED');
  });

  it('supports task deduplication, worker leases, automation pause, and AES-256-GCM secret vaulting', async () => {
    const keyHex = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const sealed = encryptSecret('oauth_refresh_token_demo', keyHex);
    expect(sealed).not.toContain('oauth_refresh_token_demo');
    expect(decryptSecret(sealed, keyHex)).toBe('oauth_refresh_token_demo');

    const repo = createStorageRepository({ driver: 'sqlite', sqlitePath: ':memory:' });
    await repo.initialize();
    cleanups.push(() => repo.close());
    const config = makeTestConfig();
    const app = createApp({ config, repo });

    const boot = await request(app)
      .post('/api/v1/auth/bootstrap')
      .send({ email: 'owner@autotube.local', password: 'StrongPassword#2026' });
    const token = boot.body.token as string;

    const chan = await request(app)
      .post('/api/v1/channels')
      .set('Authorization', `Bearer ${token}`)
      .send({
        channelName: 'Tech Atlas',
        niche: 'Technology',
        targetAudience: 'Developers',
        publishingMode: 'autopilot'
      });
    const channelId = chan.body.channel.id as string;

    // Autopilot cannot activate while YouTube OAuth is disconnected
    const blockedResume = await request(app)
      .post(`/api/v1/channels/${channelId}/automation/resume`)
      .set('Authorization', `Bearer ${token}`);
    expect(blockedResume.status).toBe(409);

    // Pause works cleanly
    const paused = await request(app)
      .post(`/api/v1/channels/${channelId}/automation/pause`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: 'Owner manual halt' });
    expect(paused.status).toBe(200);
    expect(paused.body.channel.automationActive).toBe(false);

    // Task creation + idempotency key deduplication
    const t1 = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${token}`)
      .send({
        channelId,
        objective: 'Verify cloud FFmpeg worker capability',
        triggerSource: 'system_probe',
        idempotencyKey: 'probe-12345',
        resourceReqs: { requiresFfmpeg: true, maxDurationSec: 30 }
      });
    expect(t1.status).toBe(201);

    const t1Dup = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${token}`)
      .send({
        channelId,
        objective: 'Verify cloud FFmpeg worker capability',
        triggerSource: 'system_probe',
        idempotencyKey: 'probe-12345'
      });
    expect(t1Dup.status).toBe(200);
    expect(t1Dup.body.deduplicated).toBe(true);
    expect(t1Dup.body.task.id).toBe(t1.body.task.id);

    // Worker registers heartbeat, claims task, completes it
    const hb = await request(app)
      .post('/api/v1/workers/heartbeat')
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({
        workerId: 'gha-ubuntu-1',
        environment: 'github-actions-linux',
        ffmpegVersion: 'ffmpeg version 6.1.1',
        capabilities: ['ffmpeg', 'ffprobe']
      });
    expect(hb.status).toBe(200);

    const leased = await request(app)
      .post('/api/v1/workers/lease')
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({ workerId: 'gha-ubuntu-1' });
    expect(leased.status).toBe(200);
    expect(leased.body.task.state).toBe('RUNNING');

    const completed = await request(app)
      .post(`/api/v1/workers/tasks/${t1.body.task.id}/complete`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({
        workerId: 'gha-ubuntu-1',
        status: 'ANALYZED',
        verificationEvidence: { probePassed: true }
      });
    expect(completed.status).toBe(200);
    expect(completed.body.task.state).toBe('ANALYZED');
  });
});
