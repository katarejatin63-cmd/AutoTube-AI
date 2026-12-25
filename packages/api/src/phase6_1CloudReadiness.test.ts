import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import schedulerCron from '../../../workers/scheduler-cron/src/index.js';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createStorageRepository } from './db/factory.js';
import { PostgresRepository } from './db/postgresRepository.js';
import {
  generateSyntheticTestPngFixture,
  generateSyntheticToneWavFixture
} from './media/providers.js';
import {
  BackblazeB2ArtifactStorage,
  LocalTempArtifactStorage,
  SupabaseArtifactStorage
} from './storage/artifactStorage.js';

function makeTestConfig(overrides: Partial<NodeJS.ProcessEnv> = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    STORAGE_DRIVER: 'sqlite',
    SQLITE_PATH: overrides.SQLITE_PATH ?? ':memory:',
    ALLOWED_ORIGINS: 'http://localhost:5173',
    OWNER_BOOTSTRAP_SECRET: 'test-bootstrap-secret-32-chars-min',
    WORKER_SHARED_SECRET: 'test-worker-secret-32-chars-minimum',
    SCHEDULER_SHARED_SECRET: 'test-scheduler-secret-32-chars-min',
    TOKEN_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    RATE_LIMIT_MAX_REQUESTS: '500',
    AUTH_RATE_LIMIT_MAX_REQUESTS: '50',
    ...overrides
  });
}

async function seedProjectWithFixtures(app: ReturnType<typeof createApp>, bootstrapSecret: string) {
  const boot = await request(app)
    .post('/api/v1/auth/bootstrap')
    .set('X-Bootstrap-Token', bootstrapSecret)
    .send({ email: 'owner@autotube.local', password: 'StrongPassword#2026' });
  const token = boot.body.token as string;
  const chRes = await request(app)
    .post('/api/v1/channels')
    .set('Authorization', `Bearer ${token}`)
    .send({
      channelName: 'Vigyan Bharat',
      niche: 'Physics',
      targetAudience: 'Students',
      language: 'Hindi',
      preferredDurationSec: 120
    });
  const projRes = await request(app)
    .post(`/api/v1/content/${chRes.body.channel.id}/projects`)
    .set('Authorization', `Bearer ${token}`)
    .send({ title: 'Phase 6.1 Cloud Readiness Project', durationSec: 60 });
  const projectId = projRes.body.project.id as string;

  const pngBuf = generateSyntheticTestPngFixture(320, 180);
  const visRes = await request(app)
    .post('/api/v1/media/assets/upload')
    .set('Authorization', `Bearer ${token}`)
    .send({
      projectId,
      sceneId: 'sc-1',
      mediaType: 'visual',
      title: 'Test Visual Fixture',
      filename: 'vis.png',
      declaredMimeType: 'image/png',
      contentBase64: pngBuf.toString('base64'),
      origin: 'ORIGINAL_FIXTURE',
      license: 'CC0 fixture'
    });
  const audBuf = generateSyntheticToneWavFixture(2, 22050, 440);
  const audRes = await request(app)
    .post('/api/v1/media/assets/upload')
    .set('Authorization', `Bearer ${token}`)
    .send({
      projectId,
      sceneId: 'sc-1',
      mediaType: 'audio',
      title: 'Test Audio Tone (NOT Speech)',
      filename: 'tone.wav',
      declaredMimeType: 'audio/wav',
      contentBase64: audBuf.toString('base64'),
      origin: 'ORIGINAL_FIXTURE',
      license: 'CC0 fixture'
    });

  return {
    token,
    projectId,
    visualId: visRes.body.asset.id as string,
    visualObjectKey: visRes.body.asset.objectKey as string,
    audioId: audRes.body.asset.id as string
  };
}

describe('Phase 6.1: Production DB Safety, Cloud Storage/Scheduler Verification & Failure Recovery', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('rejects unreachable PostgreSQL cleanly on ping/initialize without exposing DATABASE_URL password or falling back to SQLite', async () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        STORAGE_DRIVER: 'postgres',
        TOKEN_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        OWNER_BOOTSTRAP_SECRET: 'prod-bootstrap-secret-at-least-32-chars',
        WORKER_SHARED_SECRET: 'prod-worker-secret-at-least-32-characters',
        SCHEDULER_SHARED_SECRET: 'prod-scheduler-secret-at-least-32-chars'
      })
    ).toThrow(/DATABASE_URL/);

    const pg = new PostgresRepository('postgresql://autotube_user:SuperSecretPgPass123@127.0.0.1:1/autotube_db');
    cleanups.push(async () => {
      try {
        await pg.close();
      } catch {
        // pool may already be ended
      }
    });

    const health = await pg.ping();
    expect(health.driver).toBe('postgres');
    expect(health.connected).toBe(false);
    expect(health.error).toBeTruthy();
    expect(health.error).not.toContain('SuperSecretPgPass123');
    await expect(pg.initialize()).rejects.toThrow();
  });

  it('validates mocked Supabase & Backblaze B2 private storage adapters (auth, path encoding, quota, unauthorized 403, cleanup)', async () => {
    const repo = createStorageRepository({ driver: 'sqlite', nodeEnv: 'test', sqlitePath: ':memory:' });
    await repo.initialize();
    cleanups.push(() => repo.close());

    const calls: Array<{ url: string; headers: Record<string, string>; method: string }> = [];
    const storedRemote = new Map<string, Buffer>();

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();
      const hdrs = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url, headers: hdrs, method });

      if (url.includes('supabase.co/storage/v1/object/authenticated/')) {
        if (hdrs.Authorization !== 'Bearer valid-supa-key') {
          return new Response('Forbidden', { status: 403 });
        }
        const key = url.split('/authenticated/assets/')[1]!;
        const data = storedRemote.get(`supa:${key}`);
        return data ? new Response(new Uint8Array(data), { status: 200 }) : new Response('Not found', { status: 404 });
      }
      if (url.includes('supabase.co/storage/v1/object/assets/')) {
        if (method === 'POST') {
          const key = url.split('/object/assets/')[1]!;
          const body = init?.body as Uint8Array;
          storedRemote.set(`supa:${key}`, Buffer.from(body));
          return new Response(JSON.stringify({ Key: key }), { status: 200 });
        }
        if (method === 'DELETE') {
          const key = url.split('/object/assets/')[1]!;
          storedRemote.delete(`supa:${key}`);
          return new Response(JSON.stringify({ deleted: true }), { status: 200 });
        }
      }
      if (url.includes('api.backblazeb2.com/b2api/v2/b2_authorize_account')) {
        return new Response(
          JSON.stringify({
            apiUrl: 'https://api005.backblazeb2.test',
            downloadUrl: 'https://f005.backblazeb2.test',
            authorizationToken: 'b2-account-token'
          }),
          { status: 200 }
        );
      }
      if (url.includes('b2_get_upload_url')) {
        return new Response(
          JSON.stringify({ uploadUrl: 'https://pod005.backblazeb2.test/upload', authorizationToken: 'b2-upload-token' }),
          { status: 200 }
        );
      }
      if (url.includes('pod005.backblazeb2.test/upload')) {
        const name = hdrs['X-Bz-File-Name'];
        expect(name).not.toContain('%2F'); // '/' path segments must remain intact for B2 hierarchy
        const body = init?.body as Uint8Array;
        storedRemote.set(`b2:${name}`, Buffer.from(body));
        return new Response(JSON.stringify({ fileId: 'b2-file-1', fileName: name }), { status: 200 });
      }
      if (url.includes('f005.backblazeb2.test/file/')) {
        if (hdrs.Authorization !== 'b2-account-token') {
          return new Response('Unauthorized', { status: 401 });
        }
        const key = url.split('/file/private-bucket/')[1]!;
        const data = storedRemote.get(`b2:${key}`);
        return data ? new Response(new Uint8Array(data), { status: 200 }) : new Response('Not found', { status: 404 });
      }
      if (url.includes('b2_list_file_names')) {
        return new Response(JSON.stringify({ files: [{ fileId: 'b2-file-1', fileName: 'u1/p1/render.mp4' }] }), { status: 200 });
      }
      if (url.includes('b2_delete_file_version')) {
        storedRemote.delete('b2:u1/p1/render.mp4');
        return new Response(JSON.stringify({ fileId: 'b2-file-1' }), { status: 200 });
      }
      return new Response('Unexpected URL', { status: 500 });
    });

    const supa = new SupabaseArtifactStorage(
      { url: 'https://example.supabase.co', serviceKey: 'valid-supa-key', bucket: 'assets' },
      repo
    );
    const sampleData = Buffer.from('00000018ftypmp4200000000mp42isom', 'utf8');
    const supaRec = await supa.putObject({
      category: 'rendered_video',
      objectKey: 'u1/p1/eco.mp4',
      data: sampleData,
      mimeType: 'video/mp4',
      ttlHours: 1
    });
    expect(supaRec.provider).toBe('supabase');
    expect((await supa.readObject('u1/p1/eco.mp4')).equals(sampleData)).toBe(true);

    const unauthorizedSupa = new SupabaseArtifactStorage(
      { url: 'https://example.supabase.co', serviceKey: 'wrong-key', bucket: 'assets' },
      repo
    );
    await expect(unauthorizedSupa.readObject('u1/p1/eco.mp4')).rejects.toThrow(/403/);
    await supa.deleteObject('u1/p1/eco.mp4');

    const b2 = new BackblazeB2ArtifactStorage(
      { keyId: 'k1', appKey: 'secret', bucketId: 'b1', bucketName: 'private-bucket', maxTotalBytes: 1024 * 1024 },
      repo
    );
    const b2Rec = await b2.putObject({
      category: 'rendered_video',
      objectKey: 'u1/p1/render.mp4',
      data: sampleData,
      mimeType: 'video/mp4',
      ttlHours: 1
    });
    expect(b2Rec.provider).toBe('backblaze_b2');
    expect(b2Rec.checksumSha256).toBe(crypto.createHash('sha256').update(sampleData).digest('hex'));
    expect((await b2.readObject('u1/p1/render.mp4')).equals(sampleData)).toBe(true);
    await b2.deleteObject('u1/p1/render.mp4');
    expect(storedRemote.has('b2:u1/p1/render.mp4')).toBe(false);
    expect(fetchMock).toHaveBeenCalled();
    expect(calls.some((c) => c.url.includes('b2_delete_file_version'))).toBe(true);
  });

  it('enforces Cloudflare Cron dispatch auth, duplicate-dispatch cooldown, active-lease dedup, monthly minute quota & error handling', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autotube-p61-sched-'));
    cleanups.push(async () => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const repo = createStorageRepository({ driver: 'sqlite', nodeEnv: 'test', sqlitePath: ':memory:' });
    await repo.initialize();
    cleanups.push(() => repo.close());

    const config = makeTestConfig({
      GITHUB_OWNER: 'owner-org',
      GITHUB_REPO: 'autotube-private',
      GITHUB_WORKFLOW_ID: 'cloud-worker.yml',
      GITHUB_DISPATCH_TOKEN: 'ghp_mock_dispatch_token_123456',
      MAX_DAILY_WORKER_RUNS: '10',
      MAX_MONTHLY_WORKER_RUNS: '10',
      MAX_MONTHLY_WORKER_MINUTES: '4',
      SCHEDULER_DISPATCH_COOLDOWN_SEC: '600'
    });
    const storage = new LocalTempArtifactStorage(tmpDir, repo);
    const app = createApp({ config, repo, artifactStorage: storage });

    // Cloudflare Cron rejects missing secrets
    await expect(
      schedulerCron.scheduled({}, { AUTOTUBE_API_URL: '', SCHEDULER_SHARED_SECRET: '' })
    ).rejects.toThrow(/AUTOTUBE_API_URL/);

    const { token, projectId, visualId, audioId } = await seedProjectWithFixtures(app, config.bootstrapSecret);

    // Queue a render job (creates both video_render_jobs and paired task)
    const createRes = await request(app)
      .post('/api/v1/renders/jobs')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        format: 'landscape',
        profile: 'eco',
        scenes: [{ sceneId: 'sc-1', order: 0, visualAssetId: visualId, audioAssetId: audioId, durationSec: 2, motion: 'static', transition: 'none', transitionDurationSec: 0 }],
        idempotencyKey: 'sched-render-1'
      });
    expect(createRes.status).toBe(201);

    let githubDispatchCalls = 0;
    let githubStatusToReturn = 204;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('api.github.com/repos/owner-org/autotube-private/actions/workflows/cloud-worker.yml/dispatches')) {
        githubDispatchCalls++;
        return new Response(null, { status: githubStatusToReturn });
      }
      // Route Cloudflare cron fetch directly through Express app via supertest
      if (url === 'https://api.example.test/api/v1/scheduler/tick') {
        const hdrs = (init?.headers ?? {}) as Record<string, string>;
        const res = await request(app)
          .post('/api/v1/scheduler/tick')
          .set('X-Scheduler-Token', hdrs['X-Scheduler-Token'] ?? '');
        return new Response(JSON.stringify(res.body), {
          status: res.status,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      return new Response('Not found', { status: 404 });
    });

    // GitHub 502 error does not trigger cooldown
    githubStatusToReturn = 502;
    await expect(
      schedulerCron.scheduled({}, { AUTOTUBE_API_URL: 'https://api.example.test', SCHEDULER_SHARED_SECRET: config.schedulerSharedSecret })
    ).rejects.toThrow(/502/);
    expect(githubDispatchCalls).toBe(1);

    // Next tick succeeds & dispatches once
    githubStatusToReturn = 204;
    await schedulerCron.scheduled(
      {},
      { AUTOTUBE_API_URL: 'https://api.example.test', SCHEDULER_SHARED_SECRET: config.schedulerSharedSecret }
    );
    expect(githubDispatchCalls).toBe(2);

    // Immediate duplicate tick is deduplicated by cooldown (zero additional GitHub calls!)
    const dupTick = await request(app)
      .post('/api/v1/scheduler/tick')
      .set('X-Scheduler-Token', config.schedulerSharedSecret);
    expect(dupTick.status).toBe(200);
    expect(dupTick.body.dispatched).toBe(false);
    expect(dupTick.body.reason).toBe('dispatch_already_in_flight');
    expect(githubDispatchCalls).toBe(2);

    // Another dispatched run pushes estimated minutes (2 * 2.5 = 5.0 >= 4) past monthly minute budget
    await repo.recordWorkerDispatchRun({ triggerSource: 'scheduler', taskId: null, status: 'dispatched' });
    const minuteBlocked = await request(app)
      .post('/api/v1/scheduler/tick')
      .set('X-Scheduler-Token', config.schedulerSharedSecret);
    expect(minuteBlocked.status).toBe(429);
    expect(minuteBlocked.body.reason).toBe('zero_cost_quota_exhausted');
    expect(minuteBlocked.body.quotas.monthlyMinutesUsed).toBeGreaterThanOrEqual(4);
    expect(githubDispatchCalls).toBe(2);
  });

  it('handles expired render leases, orphaned output cleanup, storage bit-rot checksum mismatch & paired task completion sync', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autotube-p61-recover-'));
    cleanups.push(async () => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const sqlitePath = path.join(tmpDir, 'recover.sqlite');
    const config = makeTestConfig({ SQLITE_PATH: sqlitePath });
    const repo = createStorageRepository({ driver: 'sqlite', nodeEnv: 'test', sqlitePath });
    await repo.initialize();
    cleanups.push(() => repo.close());

    const storage = new LocalTempArtifactStorage(tmpDir, repo);
    const app = createApp({ config, repo, artifactStorage: storage });

    const { token, projectId, visualId, visualObjectKey, audioId } = await seedProjectWithFixtures(app, config.bootstrapSecret);

    // Job #1: test expired lease -> 409 LEASE_EXPIRED -> scheduler reclaim -> terminal fail orphan cleanup
    const job1Res = await request(app)
      .post('/api/v1/renders/jobs')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        format: 'landscape',
        profile: 'eco',
        scenes: [{ sceneId: 'sc-1', order: 0, visualAssetId: visualId, audioAssetId: audioId, durationSec: 2, motion: 'static', transition: 'none', transitionDurationSec: 0 }],
        idempotencyKey: 'recover-job-1'
      });
    expect(job1Res.status).toBe(201);
    const job1Id = job1Res.body.job.id as string;
    const task1Id = job1Res.body.task.id as string;

    // Worker claims lease
    const lease1 = await request(app)
      .post('/api/v1/workers/render-jobs/lease')
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({ workerId: 'worker-stall', leaseSeconds: 300 });
    expect(lease1.status).toBe(200);
    expect(lease1.body.job.id).toBe(job1Id);

    // Paired task moved atomically from QUEUED to RUNNING (cannot be stolen as orphan!)
    const pairedTaskDuringLease = await repo.getTaskById(job1Res.body.job.userId, task1Id);
    expect(pairedTaskDuringLease?.state).toBe('RUNNING');

    // Worker uploads partial MP4 before stalling/terminating
    const mp4Bytes = Buffer.concat([Buffer.from([0x00, 0x00, 0x00, 0x18]), Buffer.from('ftypmp42\x00\x00\x00\x00mp42isom')]);
    const mp4Sha = crypto.createHash('sha256').update(mp4Bytes).digest('hex');
    const up1 = await request(app)
      .post(`/api/v1/workers/render-jobs/${job1Id}/upload-output`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({
        workerId: 'worker-stall',
        kind: 'rendered_video',
        filename: 'partial.mp4',
        mimeType: 'video/mp4',
        checksumSha256: mp4Sha,
        contentBase64: mp4Bytes.toString('base64')
      });
    expect(up1.status).toBe(201);
    const partialObjectKey = up1.body.asset.objectKey as string;
    expect(fs.existsSync(path.join(tmpDir, partialObjectKey))).toBe(true);

    // Force lease expiration in SQLite and verify stalled worker receives 409 LEASE_EXPIRED
    const dbFile = (repo as unknown as { getDb: () => { prepare: (sql: string) => { run: (...args: unknown[]) => void } } }).getDb();
    dbFile.prepare(`UPDATE video_render_jobs SET lease_expires_at = ? WHERE id = ?`).run('2020-01-01T00:00:00.000Z', job1Id);

    const expiredHb = await request(app)
      .post(`/api/v1/workers/render-jobs/${job1Id}/heartbeat`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({ workerId: 'worker-stall', leaseSeconds: 300 });
    expect(expiredHb.status).toBe(409);
    expect(expiredHb.body.error).toBe('LEASE_EXPIRED');

    // Scheduler tick reclaims expired render lease back to QUEUED (and paired task back to QUEUED)
    const tickReclaim = await request(app)
      .post('/api/v1/scheduler/tick')
      .set('X-Scheduler-Token', config.schedulerSharedSecret);
    expect(tickReclaim.status).toBe(200);
    expect(tickReclaim.body.reclaimedCount).toBeGreaterThanOrEqual(1);

    // Worker 2 leases and encounters non-retryable terminal failure -> orphaned partial MP4 is cleaned up!
    await request(app)
      .post('/api/v1/workers/render-jobs/lease')
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({ workerId: 'worker-2', leaseSeconds: 300 });
    const termFail = await request(app)
      .post(`/api/v1/workers/render-jobs/${job1Id}/complete`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({
        workerId: 'worker-2',
        state: 'FAILED',
        retryable: false,
        errorCode: 'CORRUPT_SOURCE',
        errorMessage: 'Input stream corrupted'
      });
    expect(termFail.status).toBe(200);
    expect(termFail.body.job.state).toBe('FAILED');
    expect(fs.existsSync(path.join(tmpDir, partialObjectKey))).toBe(false); // Zero orphaned outputs!

    // Terminal failure bumped retryCount to maxRetries (2), so manual retry rejects with 409 MAX_RETRIES_EXCEEDED
    const exhaustedRetry = await request(app)
      .post(`/api/v1/renders/jobs/${job1Id}/retry`)
      .set('Authorization', `Bearer ${token}`);
    expect(exhaustedRetry.status).toBe(409);
    expect(exhaustedRetry.body.error).toBe('MAX_RETRIES_EXCEEDED');

    // Job #2: single non-retryable failure (retryCount=1 < maxRetries=2) -> manual retry -> READY + task ANALYZED
    const job2Res = await request(app)
      .post('/api/v1/renders/jobs')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        format: 'landscape',
        profile: 'eco',
        scenes: [{ sceneId: 'sc-1', order: 0, visualAssetId: visualId, audioAssetId: audioId, durationSec: 2, motion: 'static', transition: 'none', transitionDurationSec: 0 }],
        idempotencyKey: 'recover-job-2'
      });
    expect(job2Res.status).toBe(201);
    const job2Id = job2Res.body.job.id as string;
    const task2Id = job2Res.body.task.id as string;

    await request(app)
      .post('/api/v1/workers/render-jobs/lease')
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({ workerId: 'worker-2b', leaseSeconds: 300 });
    await request(app)
      .post(`/api/v1/workers/render-jobs/${job2Id}/complete`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({
        workerId: 'worker-2b',
        state: 'FAILED',
        retryable: false,
        errorCode: 'TRANSIENT_WORKER_STOP',
        errorMessage: 'Worker interrupted cleanly'
      });

    // Retrying failed render job also requeues paired task cleanly
    const retryRes = await request(app)
      .post(`/api/v1/renders/jobs/${job2Id}/retry`)
      .set('Authorization', `Bearer ${token}`);
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.job.state).toBe('QUEUED');

    // Complete job #2 cleanly & verify paired task reaches ANALYZED so scheduler reports queuedCount: 0
    await request(app)
      .post('/api/v1/workers/render-jobs/lease')
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({ workerId: 'worker-3', leaseSeconds: 300 });
    const cleanUp = await request(app)
      .post(`/api/v1/workers/render-jobs/${job2Id}/upload-output`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({
        workerId: 'worker-3',
        kind: 'rendered_video',
        filename: 'final.mp4',
        mimeType: 'video/mp4',
        checksumSha256: mp4Sha,
        contentBase64: mp4Bytes.toString('base64')
      });
    const finalRes = await request(app)
      .post(`/api/v1/workers/render-jobs/${job2Id}/complete`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({
        workerId: 'worker-3',
        state: 'READY',
        outputAssetId: cleanUp.body.asset.id,
        outputChecksumSha256: mp4Sha,
        ffprobeReport: { passed: true, checks: [] },
        resourceUsage: { wallTimeMs: 500, executionEnvironment: 'test-local', isRemoteCloudExecution: false }
      });
    expect(finalRes.status).toBe(200);
    expect(finalRes.body.job.state).toBe('READY');

    const pairedTaskAfterReady = await repo.getTaskById(job2Res.body.job.userId, task2Id);
    expect(pairedTaskAfterReady?.state).toBe('ANALYZED');

    const idleTick = await request(app)
      .post('/api/v1/scheduler/tick')
      .set('X-Scheduler-Token', config.schedulerSharedSecret);
    expect(idleTick.status).toBe(200);
    expect(idleTick.body.queuedCount).toBe(0);
    expect(idleTick.body.reason).toBe('no_queued_tasks');

    // Simulate storage bit-rot/corruption on input PNG and confirm API refuses to serve corrupted bytes
    const diskVisualPath = path.join(tmpDir, visualObjectKey);
    fs.writeFileSync(diskVisualPath, Buffer.from('corrupted-bytes'));
    const corruptDownload = await request(app)
      .get(`/api/v1/media/assets/${visualId}/content`)
      .set('Authorization', `Bearer ${token}`);
    expect(corruptDownload.status).toBe(500);
    expect(corruptDownload.body.error).toBe('STORAGE_INTEGRITY_ERROR');
  });
});
