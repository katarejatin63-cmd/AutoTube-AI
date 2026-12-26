import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import {
  YOUTUBE_READONLY_SCOPE,
  YOUTUBE_UPLOAD_SCOPE,
  YoutubeMetadataSchema
} from '@autotube/shared';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createStorageRepository } from './db/factory.js';
import { type FetchLike } from './integrations/googleYouTubeService.js';
import { convertScheduleToUtcIso } from './integrations/youtubeUploadProvider.js';
import { generateSyntheticTestPngFixture } from './media/providers.js';
import { StructuredLogger } from './security/logger.js';
import { LocalTempArtifactStorage } from './storage/artifactStorage.js';

function makePhase7Config(overrides: Partial<NodeJS.ProcessEnv> = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    STORAGE_DRIVER: 'sqlite',
    SQLITE_PATH: overrides.SQLITE_PATH ?? ':memory:',
    ALLOWED_ORIGINS: 'http://localhost:5173',
    OWNER_BOOTSTRAP_SECRET: 'test-bootstrap-secret-32-chars-min',
    WORKER_SHARED_SECRET: 'test-worker-secret-32-chars-minimum',
    SCHEDULER_SHARED_SECRET: 'test-scheduler-secret-32-chars-min',
    TOKEN_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    GOOGLE_CLIENT_ID: 'mock-client-id.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'mock-google-client-secret-top-secret',
    GOOGLE_REDIRECT_URI: 'http://127.0.0.1:4000/api/v1/youtube/oauth/callback',
    YOUTUBE_LIVE_PUBLISHING_ENABLED: 'true',
    YOUTUBE_DAILY_QUOTA_LIMIT: '9000',
    YOUTUBE_DAILY_UPLOAD_LIMIT: '10',
    RATE_LIMIT_MAX_REQUESTS: '1000',
    AUTH_RATE_LIMIT_MAX_REQUESTS: '100',
    ...overrides
  });
}

function jsonResp(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers }
  });
}

async function seedConnectedReadyRender(params: {
  fetchImpl: FetchLike;
  envOverrides?: Partial<NodeJS.ProcessEnv>;
  tmpDir: string;
  includeUploadScope?: boolean;
}) {
  const logLines: string[] = [];
  const logger = new StructuredLogger((line) => logLines.push(line));
  const config = makePhase7Config(params.envOverrides);
  const repo = createStorageRepository({ driver: 'sqlite', nodeEnv: 'test', sqlitePath: ':memory:' });
  await repo.initialize();
  const storage = new LocalTempArtifactStorage(params.tmpDir, repo);
  const app = createApp({ config, repo, logger, fetchImpl: params.fetchImpl, artifactStorage: storage });

  const boot = await request(app)
    .post('/api/v1/auth/bootstrap')
    .set('X-Bootstrap-Token', config.bootstrapSecret)
    .send({ email: 'owner@autotube.local', password: 'StrongPassword#2026' });
  const token = boot.body.token as string;
  const userId = boot.body.user.id as string;

  const chRes = await request(app)
    .post('/api/v1/channels')
    .set('Authorization', `Bearer ${token}`)
    .send({
      channelName: 'Vigyan Bharat Hindi',
      niche: 'Physics',
      targetAudience: 'Students',
      language: 'Hindi',
      preferredDurationSec: 120
    });
  const channelId = chRes.body.channel.id as string;

  // Run OAuth flow with upload scope
  const startRes = await request(app)
    .post('/api/v1/youtube/oauth/start')
    .set('Authorization', `Bearer ${token}`)
    .send({
      channelProfileId: channelId,
      forceConsent: true,
      includeUploadScope: params.includeUploadScope ?? true
    });
  const authUrl = new URL(startRes.body.authorizationUrl as string);
  const state = authUrl.searchParams.get('state')!;
  await request(app).get('/api/v1/youtube/oauth/callback').query({ state, code: 'auth-code-p7' });

  // Create project + valid visual/audio + READY FFmpeg render job
  const projRes = await request(app)
    .post(`/api/v1/content/${channelId}/projects`)
    .set('Authorization', `Bearer ${token}`)
    .send({ title: 'Aditya L1 Mission Explained', durationSec: 60 });
  const projectId = projRes.body.project.id as string;

  const pngBuf = generateSyntheticTestPngFixture(640, 360);
  const visRes = await request(app)
    .post('/api/v1/media/assets/upload')
    .set('Authorization', `Bearer ${token}`)
    .send({
      projectId,
      sceneId: 'sc-1',
      mediaType: 'visual',
      title: 'Poster Thumb',
      filename: 'thumb.png',
      declaredMimeType: 'image/png',
      contentBase64: pngBuf.toString('base64'),
      origin: 'ORIGINAL_FIXTURE',
      license: 'CC0 fixture'
    });
  const thumbAssetId = visRes.body.asset.id as string;

  const renderRes = await request(app)
    .post('/api/v1/renders/jobs')
    .set('Authorization', `Bearer ${token}`)
    .send({
      projectId,
      format: 'landscape',
      profile: 'eco',
      scenes: [
        {
          sceneId: 'sc-1',
          order: 0,
          visualAssetId: thumbAssetId,
          durationSec: 3,
          motion: 'static',
          transition: 'none',
          transitionDurationSec: 0
        }
      ],
      audio: { allowSilentPreview: true, backgroundMusicVolume: 0, normalizeLoudness: false, targetLufs: -16, fadeInSec: 0, fadeOutSec: 0 },
      idempotencyKey: `render-${Date.now()}-${Math.random()}`
    });
  const renderJobId = renderRes.body.job.id as string;

  // Claim & upload >512 KB valid MP4 stub so multi-chunk resumable uploads execute cleanly
  await request(app)
    .post('/api/v1/workers/render-jobs/lease')
    .set('X-Worker-Token', config.workerSharedSecret)
    .send({ workerId: 'render-w1', leaseSeconds: 300 });

  const mp4Buf = Buffer.concat([
    Buffer.from([0x00, 0x00, 0x00, 0x18]),
    Buffer.from('ftypmp42\x00\x00\x00\x00mp42isom'),
    Buffer.alloc(600 * 1024, 0xaa)
  ]);
  const mp4Sha = crypto.createHash('sha256').update(mp4Buf).digest('hex');
  const upOut = await request(app)
    .post(`/api/v1/workers/render-jobs/${renderJobId}/upload-output`)
    .set('X-Worker-Token', config.workerSharedSecret)
    .send({
      workerId: 'render-w1',
      kind: 'rendered_video',
      filename: 'rendered.mp4',
      mimeType: 'video/mp4',
      checksumSha256: mp4Sha,
      contentBase64: mp4Buf.toString('base64')
    });
  const outputAssetId = upOut.body.asset.id as string;

  await request(app)
    .post(`/api/v1/workers/render-jobs/${renderJobId}/complete`)
    .set('X-Worker-Token', config.workerSharedSecret)
    .send({
      workerId: 'render-w1',
      state: 'READY',
      outputAssetId,
      thumbnailAssetId: thumbAssetId,
      outputChecksumSha256: mp4Sha,
      ffprobeReport: { passed: true, width: 1280, height: 720, checks: [] },
      resourceUsage: { wallTimeMs: 400, executionEnvironment: 'test-local', isRemoteCloudExecution: false }
    });

  await request(app)
    .put('/api/v1/privacy/consent')
    .set('Authorization', `Bearer ${token}`)
    .send({
      channelId,
      youtubeTosAccepted: true,
      googlePrivacyAccepted: true,
      appPrivacyAccepted: true,
      dataScopeAcknowledged: true,
      singleOwnerPersonalAppAcknowledged: true,
      requestedScopes: [YOUTUBE_READONLY_SCOPE, YOUTUBE_UPLOAD_SCOPE],
      uploadPermissionGranted: true,
      publishingMode: 'approval',
      defaultVisibility: 'private',
      scheduledPublishingAcknowledged: true,
      retentionDays: 90
    });

  return { app, repo, config, storage, token, userId, channelId, projectId, renderJobId, outputAssetId, outputObjectKey: upOut.body.asset.objectKey as string, thumbAssetId, mp4Buf, logLines };
}

describe('Phase 7: YouTube Upload, Scheduling & Automation Engine (Mocked Google API)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('validates incremental youtube.upload OAuth scope, rejects missing upload scope, handles expired & revoked refresh tokens', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autotube-p7-oauth-'));
    cleanups.push(async () => fs.rmSync(tmpDir, { recursive: true, force: true }));

    let returnScope = YOUTUBE_READONLY_SCOPE; // First callback omits youtube.upload intentionally
    let refreshMode: 'ok' | 'revoked' = 'ok';
    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      if (url === 'https://oauth2.googleapis.com/token') {
        const bodyStr = init?.body ? init.body.toString() : '';
        if (bodyStr.includes('grant_type=refresh_token')) {
          if (refreshMode === 'revoked') {
            return jsonResp(400, { error: 'invalid_grant' });
          }
          return jsonResp(200, {
            access_token: 'ya29.refreshed_upload_token',
            expires_in: 3600,
            scope: `${YOUTUBE_READONLY_SCOPE} ${YOUTUBE_UPLOAD_SCOPE}`
          });
        }
        return jsonResp(200, {
          access_token: 'ya29.initial_token',
          expires_in: 3600,
          refresh_token: '1//mock_refresh_secret_77',
          scope: returnScope
        });
      }
      if (url.startsWith('https://oauth2.googleapis.com/revoke')) {
        return jsonResp(200, {});
      }
      if (url.startsWith('https://www.googleapis.com/youtube/v3/channels')) {
        return jsonResp(200, {
          items: [{ id: 'UC_P7_CHANNEL_1', snippet: { title: 'Vigyan Official' }, statistics: { subscriberCount: '500' } }]
        });
      }
      return jsonResp(404, {});
    };

    const ctx = await seedConnectedReadyRender({ fetchImpl: mockFetch, tmpDir, includeUploadScope: false });
    cleanups.push(() => ctx.repo.close());

    // Read-only OAuth succeeded, so creating an upload job sees MISSING youtube.upload scope
    const createJob = await request(ctx.app)
      .post('/api/v1/publishing/jobs')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({
        renderJobId: ctx.renderJobId,
        publishingMode: 'approval',
        metadata: { title: 'Scope Test Video', description: 'Desc', tags: ['science'], categoryId: '27', defaultLanguage: 'hi', privacyStatus: 'private', timezone: 'Asia/Kolkata', madeForKids: false },
        idempotencyKey: 'p7-scope-check-1'
      });
    expect(createJob.status).toBe(201);
    const checkCodes = new Map<string, boolean>(
      (createJob.body.preconditionReport.checks as Array<{ code: string; passed: boolean }>).map((c) => [c.code, c.passed])
    );
    expect(checkCodes.get('UPLOAD_SCOPE_GRANTED')).toBe(false);

    // Request incremental upload scope, but simulate user denying upload scope
    const startUp = await request(ctx.app)
      .post('/api/v1/youtube/oauth/start')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ channelProfileId: ctx.channelId, includeUploadScope: true });
    expect(startUp.body.requestedScopes).toContain(YOUTUBE_UPLOAD_SCOPE);
    const denyState = new URL(startUp.body.authorizationUrl as string).searchParams.get('state')!;
    const deniedCb = await request(ctx.app).get('/api/v1/youtube/oauth/callback').query({ state: denyState, code: 'c1' });
    expect(deniedCb.status).toBe(403);

    // Now simulate granting both readonly + upload scopes
    returnScope = `${YOUTUBE_READONLY_SCOPE} ${YOUTUBE_UPLOAD_SCOPE}`;
    const startOk = await request(ctx.app)
      .post('/api/v1/youtube/oauth/start')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ channelProfileId: ctx.channelId, includeUploadScope: true });
    const okState = new URL(startOk.body.authorizationUrl as string).searchParams.get('state')!;
    const okCb = await request(ctx.app).get('/api/v1/youtube/oauth/callback').query({ state: okState, code: 'c2' });
    expect(okCb.status).toBe(200);

    // Revoked refresh token moves channel to REAUTHORIZATION_REQUIRED and blocks upload cleanly
    refreshMode = 'revoked';
    const verifyRevoked = await request(ctx.app)
      .post(`/api/v1/youtube/channels/${ctx.channelId}/verify`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ forceRefresh: true });
    expect(verifyRevoked.status).toBe(401);
    expect(verifyRevoked.body.error).toBe('REAUTHORIZATION_REQUIRED');
  });

  it('validates metadata limits, timezone scheduling, duplicate schedule conflicts, renders/checksum guards & Approval enforcement', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autotube-p7-meta-'));
    cleanups.push(async () => fs.rmSync(tmpDir, { recursive: true, force: true }));

    // Metadata schema rejects title > 100, angle brackets, tags > 500 chars, publishAt != private
    expect(YoutubeMetadataSchema.safeParse({ title: 'a'.repeat(101), privacyStatus: 'private' }).success).toBe(false);
    expect(YoutubeMetadataSchema.safeParse({ title: 'Bad <script> Title', privacyStatus: 'private' }).success).toBe(false);
    expect(YoutubeMetadataSchema.safeParse({ title: 'Valid', description: 'अ'.repeat(2000), privacyStatus: 'private' }).success).toBe(false);
    expect(YoutubeMetadataSchema.safeParse({ title: 'Valid', tags: ['a'.repeat(99), 'b'.repeat(99), 'c'.repeat(99), 'd'.repeat(99), 'e'.repeat(99), 'f'.repeat(10)], privacyStatus: 'private' }).success).toBe(false);
    expect(YoutubeMetadataSchema.safeParse({ title: 'Valid', privacyStatus: 'public', publishAt: '2027-01-01T12:00:00Z' }).success).toBe(false);

    // Timezone conversion (Asia/Kolkata UTC+05:30 -> UTC) + invalid calendar date rejection
    expect(convertScheduleToUtcIso('2027-12-30', '18:00', 'Asia/Kolkata')).toBe('2027-12-30T12:30:00.000Z');
    expect(() => convertScheduleToUtcIso('2027-02-30', '12:00', 'UTC')).toThrow();
    expect(() => convertScheduleToUtcIso('2020-01-01', '12:00', 'UTC')).toThrow();

    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url === 'https://oauth2.googleapis.com/token') {
        return jsonResp(200, { access_token: 'ya29.tok', expires_in: 3600, refresh_token: '1//ref', scope: `${YOUTUBE_READONLY_SCOPE} ${YOUTUBE_UPLOAD_SCOPE}` });
      }
      if (url.startsWith('https://www.googleapis.com/youtube/v3/channels')) {
        return jsonResp(200, { items: [{ id: 'UC_META_CH', snippet: { title: 'Ch' } }] });
      }
      return jsonResp(200, {});
    };

    const ctx = await seedConnectedReadyRender({ fetchImpl: mockFetch, tmpDir });
    cleanups.push(() => ctx.repo.close());

    // Cannot create upload job for a non-READY render job
    const unreadyRender = await request(ctx.app)
      .post('/api/v1/renders/jobs')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({
        projectId: ctx.projectId,
        format: 'landscape',
        profile: 'eco',
        scenes: [{ sceneId: 'sc-1', order: 0, visualAssetId: ctx.thumbAssetId, durationSec: 2, motion: 'static', transition: 'none', transitionDurationSec: 0 }],
        audio: { allowSilentPreview: true, backgroundMusicVolume: 0, normalizeLoudness: false, targetLufs: -16, fadeInSec: 0, fadeOutSec: 0 },
        idempotencyKey: 'not-ready-render'
      });
    const badCreate = await request(ctx.app)
      .post('/api/v1/publishing/jobs')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({
        renderJobId: unreadyRender.body.job.id,
        publishingMode: 'approval',
        metadata: { title: 'Not Ready', privacyStatus: 'private' },
        idempotencyKey: 'p7-unready-fail'
      });
    expect(badCreate.status).toBe(400);
    expect(badCreate.body.error).toBe('RENDER_NOT_READY');

    // Create upload job in Approval Mode -> WAITING_FOR_APPROVAL; cannot upload-now without approval!
    const job1 = await request(ctx.app)
      .post('/api/v1/publishing/jobs')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({
        renderJobId: ctx.renderJobId,
        publishingMode: 'approval',
        metadata: { title: 'Approval Gate Test', privacyStatus: 'private', tags: ['physics'] },
        idempotencyKey: 'p7-approval-1'
      });
    expect(job1.status).toBe(201);
    expect(job1.body.job.state).toBe('WAITING_FOR_APPROVAL');
    const job1Id = job1.body.job.id as string;

    const unapprovedUpload = await request(ctx.app)
      .post(`/api/v1/publishing/jobs/${job1Id}/upload-now`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({});
    expect(unapprovedUpload.status).toBe(403);
    expect(unapprovedUpload.body.error).toBe('APPROVAL_REQUIRED');

    // Update metadata revision cleanly + schedule future IST time
    const revRes = await request(ctx.app)
      .patch(`/api/v1/publishing/jobs/${job1Id}/metadata`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ metadata: { title: 'Approval Gate Revised', description: 'Hindi science video', tags: ['physics', 'hindi'], privacyStatus: 'private' } });
    expect(revRes.status).toBe(200);
    expect(revRes.body.job.metadataRevision).toBe(2);

    const schedRes = await request(ctx.app)
      .post(`/api/v1/publishing/jobs/${job1Id}/schedule`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ scheduledDate: '2027-12-30', scheduledTime: '18:00', timezone: 'Asia/Kolkata' });
    expect(schedRes.status).toBe(200);
    expect(schedRes.body.schedule.scheduledUtcAt).toBe('2027-12-30T12:30:00.000Z');

    // Duplicate schedule within 5 mins on same channel rejected (409)
    const job2 = await request(ctx.app)
      .post('/api/v1/publishing/jobs')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ renderJobId: ctx.renderJobId, publishingMode: 'approval', metadata: { title: 'Job 2', privacyStatus: 'private' }, idempotencyKey: 'p7-approval-2' });
    const dupSched = await request(ctx.app)
      .post(`/api/v1/publishing/jobs/${job2.body.job.id}/schedule`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ scheduledDate: '2027-12-30', scheduledTime: '18:02', timezone: 'Asia/Kolkata' });
    expect(dupSched.status).toBe(409);
    expect(dupSched.body.error).toBe('DUPLICATE_SCHEDULE_WINDOW');

    // Corrupting MP4 on storage causes CHECKSUM_VERIFIED precondition failure
    fs.writeFileSync(path.join(tmpDir, ctx.outputObjectKey), Buffer.from('corrupt-mp4'));
    await request(ctx.app)
      .post(`/api/v1/publishing/jobs/${job1Id}/approve`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ confirmedSummary: true });
    const corruptCheck = await request(ctx.app).get(`/api/v1/publishing/jobs/${job1Id}`).set('Authorization', `Bearer ${ctx.token}`);
    expect(corruptCheck.body.preconditionReport.eligible).toBe(false);
    expect(corruptCheck.body.preconditionReport.blockingReasons.some((r: string) => r.includes('CHECKSUM_VERIFIED'))).toBe(true);
  });

  it('executes chunked resumable upload, survives HTTP 503 interruption without duplicate video creation, sets thumbnail, verifies SCHEDULED status & redacts secrets', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autotube-p7-resumable-'));
    cleanups.push(async () => fs.rmSync(tmpDir, { recursive: true, force: true }));

    let videosInsertInitCount = 0;
    let putChunkCalls = 0;
    let thumbUploaded = false;
    let failSecondChunk = true;
    const resumableSecretUri = 'https://youtube.googleapis.com/upload/youtube/v3/videos?upload_id=TOP_SECRET_SESSION_999';

    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      if (url === 'https://oauth2.googleapis.com/token') {
        return jsonResp(200, {
          access_token: 'ya29.upload_live_secret_token',
          expires_in: 3600,
          refresh_token: '1//refresh_upload_secret',
          scope: `${YOUTUBE_READONLY_SCOPE} ${YOUTUBE_UPLOAD_SCOPE}`
        });
      }
      if (url.startsWith('https://www.googleapis.com/youtube/v3/channels')) {
        return jsonResp(200, { items: [{ id: 'UC_RESUMABLE_1', snippet: { title: 'Vigyan Official' } }] });
      }
      if (url.startsWith('https://youtube.googleapis.com/upload/youtube/v3/videos?uploadType=resumable')) {
        videosInsertInitCount++;
        return new Response(null, { status: 200, headers: { Location: resumableSecretUri } });
      }
      if (url === resumableSecretUri) {
        const hdrs = (init?.headers ?? {}) as Record<string, string>;
        const range = hdrs['Content-Range'] ?? '';
        if (range.startsWith('bytes */')) {
          // Resumable probe returns bytes uploaded so far
          return new Response(null, { status: 308, headers: { Range: `bytes=0-${262144 - 1}` } });
        }
        putChunkCalls++;
        if (putChunkCalls === 1) {
          return new Response(null, { status: 308, headers: { Range: `bytes=0-${262144 - 1}` } });
        }
        if (failSecondChunk && putChunkCalls === 2) {
          return new Response('Transient 503', { status: 503 });
        }
        if (range.endsWith(`/${init?.headers ? (hdrs['Content-Range']!.split('/')[1]!) : ''}`) && range.includes('-' + String(Number(range.split('/')[1]) - 1))) {
          return jsonResp(200, { id: 'YT_VID_987654' });
        }
        const total = Number(range.split('/')[1]);
        const end = Number(range.split('bytes ')[1]!.split('-')[1]!.split('/')[0]);
        return new Response(null, { status: 308, headers: { Range: `bytes=0-${end}` } });
      }
      if (url.startsWith('https://youtube.googleapis.com/upload/youtube/v3/thumbnails/set')) {
        thumbUploaded = true;
        return jsonResp(200, { items: [{ default: { url: 'https://i.ytimg.com/thumb.jpg' } }] });
      }
      if (url.startsWith('https://www.googleapis.com/youtube/v3/videos?part=status')) {
        return jsonResp(200, {
          items: [
            {
              id: 'YT_VID_987654',
              status: { uploadStatus: 'processed', privacyStatus: 'private', publishAt: '2027-12-30T12:30:00.000Z' },
              processingDetails: { processingStatus: 'succeeded' }
            }
          ]
        });
      }
      return jsonResp(404, {});
    };

    const ctx = await seedConnectedReadyRender({ fetchImpl: mockFetch, tmpDir });
    cleanups.push(() => ctx.repo.close());

    const created = await request(ctx.app)
      .post('/api/v1/publishing/jobs')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({
        renderJobId: ctx.renderJobId,
        publishingMode: 'approval',
        metadata: {
          title: 'Resumable Hindi Science Upload',
          description: 'Full resumable test',
          tags: ['science'],
          privacyStatus: 'private',
          publishAt: '2027-12-30T12:30:00.000Z',
          timezone: 'Asia/Kolkata',
          playlistId: 'PL1234567890'
        },
        idempotencyKey: 'p7-resumable-idemp-1'
      });
    const jobId = created.body.job.id as string;

    // Duplicate idempotencyKey returns existing job cleanly without duplication
    const dupCreate = await request(ctx.app)
      .post('/api/v1/publishing/jobs')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({
        renderJobId: ctx.renderJobId,
        publishingMode: 'approval',
        metadata: { title: 'Resumable Hindi Science Upload', privacyStatus: 'private' },
        idempotencyKey: 'p7-resumable-idemp-1'
      });
    expect(dupCreate.status).toBe(200);
    expect(dupCreate.body.deduplicated).toBe(true);

    // Owner approves -> QUEUED -> Worker claims lease & uploads with 256 KB chunks -> chunk 2 interrupts cleanly!
    await request(ctx.app)
      .post(`/api/v1/publishing/jobs/${jobId}/approve`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ confirmedSummary: true });
    // Set chunkSize = 262144 for multi-chunk test without changing metadata after approval
    await ctx.repo.transitionYoutubeUploadJob(jobId, 'QUEUED', { actor: 'test', chunkSizeBytes: 262_144 });

    const lease1 = await request(ctx.app)
      .post('/api/v1/workers/upload-jobs/lease')
      .set('X-Worker-Token', ctx.config.workerSharedSecret)
      .send({ workerId: 'yt-worker-1', leaseSeconds: 300 });
    expect(lease1.status).toBe(200);
    expect(lease1.body.job.id).toBe(jobId);

    // Wrong worker rejected
    const wrongWorker = await request(ctx.app)
      .post(`/api/v1/workers/upload-jobs/${jobId}/process`)
      .set('X-Worker-Token', ctx.config.workerSharedSecret)
      .send({ workerId: 'evil-worker', leaseSeconds: 300 });
    expect(wrongWorker.status).toBe(403);

    const run1 = await request(ctx.app)
      .post(`/api/v1/workers/upload-jobs/${jobId}/process`)
      .set('X-Worker-Token', ctx.config.workerSharedSecret)
      .send({ workerId: 'yt-worker-1', leaseSeconds: 300 });
    expect(run1.status).toBe(200);
    expect(run1.body.job.state).toBe('UPLOAD_INTERRUPTED');
    expect(run1.body.job.hasResumableSession).toBe(true);
    expect(run1.body.job.bytesUploaded).toBe(262_144);
    expect(videosInsertInitCount).toBe(1);

    // Retry resumes existing encrypted session without calling videos.insert again!
    failSecondChunk = false;
    await request(ctx.app).post(`/api/v1/publishing/jobs/${jobId}/retry`).set('Authorization', `Bearer ${ctx.token}`).send({});
    const lease2 = await request(ctx.app)
      .post('/api/v1/workers/upload-jobs/lease')
      .set('X-Worker-Token', ctx.config.workerSharedSecret)
      .send({ workerId: 'yt-worker-2', leaseSeconds: 300 });
    expect(lease2.body.job.state).toBe('UPLOAD_RESUMING');

    const run2 = await request(ctx.app)
      .post(`/api/v1/workers/upload-jobs/${jobId}/process`)
      .set('X-Worker-Token', ctx.config.workerSharedSecret)
      .send({ workerId: 'yt-worker-2', leaseSeconds: 300 });
    expect(run2.status).toBe(200);
    expect(run2.body.job.state).toBe('SCHEDULED');
    expect(run2.body.job.youtubeVideoId).toBe('YT_VID_987654');
    expect(run2.body.job.isLiveYoutubeVerified).toBe(true);
    expect(videosInsertInitCount).toBe(1); // Zero duplicate videos created!
    expect(thumbUploaded).toBe(true);

    const detail = await request(ctx.app)
      .get(`/api/v1/publishing/jobs/${jobId}`)
      .set('Authorization', `Bearer ${ctx.token}`);
    expect(detail.body.schedule.publicationState).toBe('scheduled_on_youtube');
    expect(detail.body.attempts.length).toBe(2);
    expect(detail.body.job.verificationEvidence.playlistWarning).toContain('PLAYLIST_SCOPE_NOT_GRANTED');

    // Secret redaction check across API responses and logs
    const serialized = JSON.stringify(detail.body) + ctx.logLines.join('\n');
    expect(serialized).not.toContain('TOP_SECRET_SESSION_999');
    expect(serialized).not.toContain('ya29.upload_live_secret_token');
    expect(serialized).not.toContain('1//refresh_upload_secret');
  });

  it('enforces Autopilot permission boundaries, daily/weekly caps, quota exhaustion, dev public block & emergency Pause Autopilot', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autotube-p7-autopilot-'));
    cleanups.push(async () => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url === 'https://oauth2.googleapis.com/token') {
        return jsonResp(200, {
          access_token: 'ya29.auto',
          expires_in: 3600,
          refresh_token: '1//auto',
          scope: `${YOUTUBE_READONLY_SCOPE} ${YOUTUBE_UPLOAD_SCOPE}`
        });
      }
      if (url.startsWith('https://www.googleapis.com/youtube/v3/channels')) {
        return jsonResp(200, { items: [{ id: 'UC_AUTO_1', snippet: { title: 'Auto Ch' } }] });
      }
      return jsonResp(200, {});
    };

    const ctx = await seedConnectedReadyRender({
      fetchImpl: mockFetch,
      tmpDir,
      envOverrides: { NODE_ENV: 'development', YOUTUBE_DAILY_UPLOAD_LIMIT: '1' }
    });
    cleanups.push(() => ctx.repo.close());

    // Cannot enable Autopilot policy while channel is in Approval Mode
    const failEnable = await request(ctx.app)
      .put(`/api/v1/publishing/autopilot/${ctx.channelId}`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ enabled: true, maxVideosPerDay: 1, maxVideosPerWeek: 3, allowedTopics: ['Aditya'], permittedWindows: [] });
    expect(failEnable.status).toBe(409);

    // Switch channel to autopilot & enable bounded policy
    await request(ctx.app)
      .patch(`/api/v1/channels/${ctx.channelId}`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ publishingMode: 'autopilot' });
    const enableOk = await request(ctx.app)
      .put(`/api/v1/publishing/autopilot/${ctx.channelId}`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({
        enabled: true,
        maxVideosPerDay: 1,
        maxVideosPerWeek: 3,
        permittedWindows: [],
        defaultLanguage: 'hi',
        allowedTopics: ['Aditya'],
        defaultVisibility: 'private',
        failureBehavior: 'pause_autopilot',
        approvalExceptions: { requireManualForPublic: true, requireManualForNewTopics: true, maxAutoPublishDurationSec: 600 }
      });
    expect(enableOk.status).toBe(200);
    await request(ctx.app).post(`/api/v1/channels/${ctx.channelId}/automation/resume`).set('Authorization', `Bearer ${ctx.token}`).send({});

    // Disallowed topic blocked
    const wrongTopic = await request(ctx.app)
      .post('/api/v1/publishing/jobs')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({
        renderJobId: ctx.renderJobId,
        publishingMode: 'autopilot',
        metadata: { title: 'Unapproved Crypto Topic', privacyStatus: 'private' },
        idempotencyKey: 'auto-wrong-topic'
      });
    expect(wrongTopic.status).toBe(403);
    expect(wrongTopic.body.error).toBe('AUTOPILOT_NOT_AUTHORIZED');

    // Allowed topic succeeds -> QUEUED
    const autoOk = await request(ctx.app)
      .post('/api/v1/publishing/jobs')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({
        renderJobId: ctx.renderJobId,
        publishingMode: 'autopilot',
        metadata: { title: 'Aditya L1 Science Update', privacyStatus: 'private' },
        idempotencyKey: 'auto-ok-1'
      });
    expect(autoOk.status).toBe(201);
    expect(autoOk.body.job.state).toBe('QUEUED');

    // Second Autopilot video same day hits maxVideosPerDay = 1
    const autoCap = await request(ctx.app)
      .post('/api/v1/publishing/jobs')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({
        renderJobId: ctx.renderJobId,
        publishingMode: 'autopilot',
        metadata: { title: 'Aditya Second Same Day', privacyStatus: 'private' },
        idempotencyKey: 'auto-cap-2'
      });
    expect(autoCap.status).toBe(403);

    // Public immediate publishing blocked in NODE_ENV=development even in approval mode
    const devPub = await request(ctx.app)
      .post('/api/v1/publishing/jobs')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({
        renderJobId: ctx.renderJobId,
        publishingMode: 'approval',
        metadata: { title: 'Dev Public Attempt', privacyStatus: 'public' },
        idempotencyKey: 'dev-pub-1'
      });
    expect(devPub.body.preconditionReport.blockingReasons.some((r: string) => r.includes('NODE_ENV=development'))).toBe(true);

    // Quota exhaustion blocks uploads when daily upload limit (1) is used
    await ctx.repo.recordApiQuotaUsage({ provider: 'youtube_videos_insert_bucket', operation: 'videos.insert.resumable_init', units: 1 });
    const quotaRes = await request(ctx.app).get('/api/v1/publishing/quota').set('Authorization', `Bearer ${ctx.token}`);
    expect(quotaRes.body.quota.quotaExhausted).toBe(true);

    // Emergency Pause Autopilot immediately disables Autopilot & pauses channel
    const pauseRes = await request(ctx.app)
      .post(`/api/v1/publishing/autopilot/${ctx.channelId}/pause`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ reason: 'Owner emergency pause' });
    expect(pauseRes.status).toBe(200);
    expect(pauseRes.body.policy.enabled).toBe(false);
    expect(pauseRes.body.channel.automationActive).toBe(false);
  });
});
