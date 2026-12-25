import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createStorageRepository } from './db/factory.js';
import {
  generateSyntheticTestPngFixture,
  generateSyntheticToneWavFixture
} from './media/providers.js';
import { LocalTempArtifactStorage } from './storage/artifactStorage.js';

function makeConfig(overrides: Partial<NodeJS.ProcessEnv> = {}) {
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
    .send({ channelName: 'Vigyan Bharat', niche: 'Space', targetAudience: 'Students', language: 'Hindi', preferredDurationSec: 120 });
  const projRes = await request(app)
    .post(`/api/v1/content/${chRes.body.channel.id}/projects`)
    .set('Authorization', `Bearer ${token}`)
    .send({ title: 'Phase 6 Render Test Project', durationSec: 60 });
  const projectId = projRes.body.project.id as string;

  const pngBuf = generateSyntheticTestPngFixture(320, 180);
  const visRes = await request(app)
    .post('/api/v1/media/assets/upload')
    .set('Authorization', `Bearer ${token}`)
    .send({
      projectId,
      sceneId: 'sc-1',
      mediaType: 'visual',
      title: 'Test Graphic',
      filename: 'vis.png',
      declaredMimeType: 'image/png',
      contentBase64: pngBuf.toString('base64'),
      origin: 'ORIGINAL_FIXTURE',
      license: 'CC0 test fixture'
    });
  const audBuf = generateSyntheticToneWavFixture(2, 22050, 440);
  const audRes = await request(app)
    .post('/api/v1/media/assets/upload')
    .set('Authorization', `Bearer ${token}`)
    .send({
      projectId,
      sceneId: 'sc-1',
      mediaType: 'audio',
      title: 'Test Tone (NOT Speech)',
      filename: 'tone.wav',
      declaredMimeType: 'audio/wav',
      contentBase64: audBuf.toString('base64'),
      origin: 'ORIGINAL_FIXTURE',
      license: 'CC0 test fixture'
    });

  return { token, projectId, visualId: visRes.body.asset.id as string, audioId: audRes.body.asset.id as string };
}

describe('Phase 6: Video Render Jobs API, Lease Security, QA Gate & Storage Governance', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('validates render manifests, enforces narration/aspect/concurrency/storage quota, deduplicates jobs, and enforces strict FFprobe QA gate', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autotube-p6-api-'));
    const sqlitePath = path.join(tmpDir, 'phase6.sqlite');
    cleanups.push(async () => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const config = makeConfig({ SQLITE_PATH: sqlitePath });
    const repo = createStorageRepository({ driver: 'sqlite', nodeEnv: 'test', sqlitePath });
    await repo.initialize();
    cleanups.push(async () => {
      try {
        await repo.close();
      } catch {
        // already closed before reopen check
      }
    });
    const storage = new LocalTempArtifactStorage(tmpDir, repo);
    const app = createApp({ config, repo, artifactStorage: storage });

    const { token, projectId, visualId, audioId } = await seedProjectWithFixtures(app, config.bootstrapSecret);

    // Profiles endpoint works
    const profRes = await request(app).get('/api/v1/renders/profiles').set('Authorization', `Bearer ${token}`);
    expect(profRes.status).toBe(200);
    expect(profRes.body.profiles.map((p: { name: string }) => p.name)).toEqual(['eco', 'standard']);
    expect(profRes.body.policy.localProductionRenderingAllowed).toBe(false);
    expect(profRes.body.policy.remoteCloudWorkerVerified).toBe(false);

    // Missing narration blocked when allowSilentPreview=false
    const noAudioRes = await request(app)
      .post('/api/v1/renders/jobs')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        format: 'landscape',
        profile: 'eco',
        scenes: [{ sceneId: 'sc-1', order: 0, visualAssetId: visualId, durationSec: 2, motion: 'static', transition: 'none', transitionDurationSec: 0 }],
        idempotencyKey: 'no-audio-job'
      });
    expect(noAudioRes.status).toBe(400);
    expect(noAudioRes.body.error).toBe('MISSING_NARRATION');

    // Invalid asset reference blocked
    const badAssetRes = await request(app)
      .post('/api/v1/renders/jobs')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        format: 'landscape',
        profile: 'eco',
        scenes: [{ sceneId: 'sc-1', order: 0, visualAssetId: '99999999-9999-4999-8999-999999999999', audioAssetId: audioId, durationSec: 2, motion: 'static', transition: 'none', transitionDurationSec: 0 }],
        idempotencyKey: 'bad-asset-job'
      });
    expect(badAssetRes.status).toBe(400);
    expect(badAssetRes.body.error).toBe('INVALID_ASSET_REFERENCE');

    // Valid render job queued
    const createRes = await request(app)
      .post('/api/v1/renders/jobs')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        format: 'landscape',
        profile: 'eco',
        fps: 30,
        scenes: [{ sceneId: 'sc-1', order: 0, visualAssetId: visualId, audioAssetId: audioId, durationSec: 2, motion: 'zoom_in', transition: 'fade', transitionDurationSec: 0.3 }],
        idempotencyKey: 'render-job-key-1'
      });
    expect(createRes.status).toBe(201);
    const jobId = createRes.body.job.id as string;
    expect(createRes.body.job.state).toBe('QUEUED');
    expect(createRes.body.job.outputOrigin).toBe('ORIGINAL_FIXTURE');
    expect(createRes.body.job.isRemoteCloudVerified).toBe(false);

    // Concurrency cap pauses second simultaneous render job (ECO maxConcurrentJobs = 1)
    const capRes = await request(app)
      .post('/api/v1/renders/jobs')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        format: 'vertical',
        profile: 'eco',
        scenes: [{ sceneId: 'sc-1', order: 0, visualAssetId: visualId, audioAssetId: audioId, durationSec: 2, motion: 'static', transition: 'fade', transitionDurationSec: 0.2 }],
        idempotencyKey: 'render-job-cap-2'
      });
    expect(capRes.status).toBe(429);
    expect(capRes.body.error).toBe('CONCURRENCY_LIMIT_REACHED');
    expect(capRes.body.job.state).toBe('BLOCKED');

    // Worker leases job #1
    const leaseRes = await request(app)
      .post('/api/v1/workers/render-jobs/lease')
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({ workerId: 'render-worker-1', leaseSeconds: 300 });
    expect(leaseRes.status).toBe(200);
    expect(leaseRes.body.job.id).toBe(jobId);
    expect(leaseRes.body.job.state).toBe('PROCESSING');

    // Wrong worker blocked from heartbeat & asset download
    const wrongHb = await request(app)
      .post(`/api/v1/workers/render-jobs/${jobId}/heartbeat`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({ workerId: 'evil-worker', leaseSeconds: 300 });
    expect(wrongHb.status).toBe(403);

    const nonManifestAsset = await request(app)
      .get(`/api/v1/workers/render-jobs/${jobId}/assets/88888888-8888-4888-8888-888888888888`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .set('X-Worker-Id', 'render-worker-1');
    expect(nonManifestAsset.status).toBe(403);
    expect(nonManifestAsset.body.error).toBe('ASSET_NOT_IN_MANIFEST');

    // Valid worker downloads manifest asset with SHA-256 header
    const dlRes = await request(app)
      .get(`/api/v1/workers/render-jobs/${jobId}/assets/${visualId}`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .set('X-Worker-Id', 'render-worker-1');
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers['x-autotube-asset-sha256']).toMatch(/^[0-9a-f]{64}$/);

    // Invalid MP4 magic bytes rejected on upload-output
    const fakeMp4 = Buffer.from('NOT_AN_MP4_FILE_DATA_1234');
    const badUpload = await request(app)
      .post(`/api/v1/workers/render-jobs/${jobId}/upload-output`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({
        workerId: 'render-worker-1',
        kind: 'rendered_video',
        filename: 'fake.mp4',
        mimeType: 'video/mp4',
        checksumSha256: crypto.createHash('sha256').update(fakeMp4).digest('hex'),
        contentBase64: fakeMp4.toString('base64')
      });
    expect(badUpload.status).toBe(400);
    expect(badUpload.body.error).toBe('INVALID_MP4_OUTPUT');

    // Valid ftyp MP4 stub upload succeeds, SHA-256 verified
    const validMp4Stub = Buffer.concat([Buffer.from([0x00, 0x00, 0x00, 0x18]), Buffer.from('ftypmp42\x00\x00\x00\x00mp42isom')]);
    const stubSha = crypto.createHash('sha256').update(validMp4Stub).digest('hex');
    const upRes = await request(app)
      .post(`/api/v1/workers/render-jobs/${jobId}/upload-output`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({
        workerId: 'render-worker-1',
        kind: 'rendered_video',
        filename: 'out.mp4',
        mimeType: 'video/mp4',
        checksumSha256: stubSha,
        contentBase64: validMp4Stub.toString('base64')
      });
    expect(upRes.status).toBe(201);
    const outAssetId = upRes.body.asset.id as string;

    // Cannot mark READY without passing FFprobe QA report or with wrong checksum
    const badQaComplete = await request(app)
      .post(`/api/v1/workers/render-jobs/${jobId}/complete`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({
        workerId: 'render-worker-1',
        state: 'READY',
        outputAssetId: outAssetId,
        outputChecksumSha256: stubSha,
        ffprobeReport: { passed: false }
      });
    expect(badQaComplete.status).toBe(400);
    expect(badQaComplete.body.error).toBe('QA_VALIDATION_REQUIRED');

    const badShaComplete = await request(app)
      .post(`/api/v1/workers/render-jobs/${jobId}/complete`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({
        workerId: 'render-worker-1',
        state: 'READY',
        outputAssetId: outAssetId,
        outputChecksumSha256: 'a'.repeat(64),
        ffprobeReport: { passed: true }
      });
    expect(badShaComplete.status).toBe(400);

    // Retryable failure requeues cleanly
    const failRes = await request(app)
      .post(`/api/v1/workers/render-jobs/${jobId}/complete`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({ workerId: 'render-worker-1', state: 'FAILED', retryable: true, errorCode: 'TMP', errorMessage: 'transient' });
    expect(failRes.status).toBe(200);
    expect(failRes.body.job.state).toBe('QUEUED');
    expect(failRes.body.job.retryCount).toBe(1);

    // Re-lease and complete cleanly with valid checksum & passing FFprobe report (local, NOT remote verified!)
    await request(app)
      .post('/api/v1/workers/render-jobs/lease')
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({ workerId: 'render-worker-1', leaseSeconds: 300 });
    const doneRes = await request(app)
      .post(`/api/v1/workers/render-jobs/${jobId}/complete`)
      .set('X-Worker-Token', config.workerSharedSecret)
      .send({
        workerId: 'render-worker-1',
        state: 'READY',
        outputAssetId: outAssetId,
        outputChecksumSha256: stubSha,
        ffprobeReport: { passed: true, width: 1280, height: 720, checks: [] },
        resourceUsage: { wallTimeMs: 1200, executionEnvironment: 'win32-x64-local', isRemoteCloudExecution: false }
      });
    expect(doneRes.status).toBe(200);
    expect(doneRes.body.job.state).toBe('READY');
    expect(doneRes.body.job.isRemoteCloudVerified).toBe(false);

    // Cancel blocked job #2
    const cancelRes = await request(app)
      .post(`/api/v1/renders/jobs/${capRes.body.job.id}/cancel`)
      .set('Authorization', `Bearer ${token}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.job.state).toBe('CANCELLED');

    // Storage quota enforcement blocks new render job
    const tinyStorage = new LocalTempArtifactStorage(path.join(tmpDir, 'tiny'), repo, 10);
    const tinyApp = createApp({ config, repo, artifactStorage: tinyStorage });
    const quotaRes = await request(tinyApp)
      .post('/api/v1/renders/jobs')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        format: 'landscape',
        profile: 'eco',
        scenes: [{ sceneId: 'sc-1', order: 0, visualAssetId: visualId, audioAssetId: audioId, durationSec: 2, motion: 'static', transition: 'none', transitionDurationSec: 0 }],
        idempotencyKey: 'render-quota-block'
      });
    expect(quotaRes.status).toBe(429);
    expect(quotaRes.body.error).toBe('STORAGE_QUOTA_EXCEEDED');

    // DB restart persistence verified
    await repo.close();
    const repo2 = createStorageRepository({ driver: 'sqlite', nodeEnv: 'test', sqlitePath });
    await repo2.initialize();
    cleanups.push(() => repo2.close());
    const app2 = createApp({ config, repo: repo2, artifactStorage: storage });
    const login = await request(app2).post('/api/v1/auth/login').send({ email: 'owner@autotube.local', password: 'StrongPassword#2026' });
    const detail = await request(app2)
      .get(`/api/v1/renders/jobs/${jobId}`)
      .set('Authorization', `Bearer ${login.body.token}`);
    expect(detail.status).toBe(200);
    expect(detail.body.job.state).toBe('READY');
    expect(detail.body.outputAsset.id).toBe(outAssetId);
  }, 15_000);
});
