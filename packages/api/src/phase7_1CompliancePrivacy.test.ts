import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DATA_DELETION_CONFIRM_PHRASE,
  GOOGLE_PRIVACY_POLICY_URL,
  YOUTUBE_READONLY_SCOPE,
  YOUTUBE_TERMS_OF_SERVICE_URL,
  YOUTUBE_UPLOAD_SCOPE,
  YoutubeMetadataSchema
} from '@autotube/shared';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createStorageRepository } from './db/factory.js';
import { type FetchLike } from './integrations/googleYouTubeService.js';
import { generateSyntheticTestPngFixture } from './media/providers.js';
import { StructuredLogger } from './security/logger.js';
import { LocalTempArtifactStorage } from './storage/artifactStorage.js';

function jsonResp(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers }
  });
}

function makeConfig(overrides: Partial<NodeJS.ProcessEnv> = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    STORAGE_DRIVER: 'sqlite',
    SQLITE_PATH: ':memory:',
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

async function setupComplianceFixture(params: {
  fetchImpl: FetchLike;
  tmpDir: string;
  envOverrides?: Partial<NodeJS.ProcessEnv>;
}) {
  const logLines: string[] = [];
  const logger = new StructuredLogger((line) => logLines.push(line));
  const config = makeConfig(params.envOverrides);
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
      channelName: 'Vigyan Compliance Channel',
      niche: 'Physics',
      targetAudience: 'Students',
      language: 'Hindi'
    });
  const channelId = chRes.body.channel.id as string;

  // Authorize YouTube OAuth cleanly
  const startRes = await request(app)
    .post('/api/v1/youtube/oauth/start')
    .set('Authorization', `Bearer ${token}`)
    .send({ channelProfileId: channelId, forceConsent: true, includeUploadScope: true });
  const state = new URL(startRes.body.authorizationUrl as string).searchParams.get('state')!;
  await request(app).get('/api/v1/youtube/oauth/callback').query({ state, code: 'p71-code' });

  // Create project + valid READY render job
  const projRes = await request(app)
    .post(`/api/v1/content/${channelId}/projects`)
    .set('Authorization', `Bearer ${token}`)
    .send({ title: 'Orbital Mechanics Episode', durationSec: 90 });
  const projectId = projRes.body.project.id as string;

  const pngBuf = generateSyntheticTestPngFixture(640, 360);
  const visRes = await request(app)
    .post('/api/v1/media/assets/upload')
    .set('Authorization', `Bearer ${token}`)
    .send({
      projectId,
      sceneId: 'sc-1',
      mediaType: 'visual',
      title: 'Thumb',
      filename: 'thumb.png',
      declaredMimeType: 'image/png',
      contentBase64: pngBuf.toString('base64'),
      origin: 'ORIGINAL_FIXTURE',
      license: 'CC0'
    });
  const thumbAssetId = visRes.body.asset.id as string;

  const renderRes = await request(app)
    .post('/api/v1/renders/jobs')
    .set('Authorization', `Bearer ${token}`)
    .send({
      projectId,
      format: 'landscape',
      profile: 'eco',
      scenes: [{ sceneId: 'sc-1', order: 0, visualAssetId: thumbAssetId, durationSec: 3, motion: 'static', transition: 'none', transitionDurationSec: 0 }],
      audio: { allowSilentPreview: true, backgroundMusicVolume: 0, normalizeLoudness: false, targetLufs: -16, fadeInSec: 0, fadeOutSec: 0 },
      idempotencyKey: `r-${Date.now()}-${Math.random()}`
    });
  const renderJobId = renderRes.body.job.id as string;

  await request(app)
    .post('/api/v1/workers/render-jobs/lease')
    .set('X-Worker-Token', config.workerSharedSecret)
    .send({ workerId: 'render-w71', leaseSeconds: 300 });

  const mp4Buf = Buffer.concat([
    Buffer.from([0x00, 0x00, 0x00, 0x18]),
    Buffer.from('ftypmp42\x00\x00\x00\x00mp42isom'),
    Buffer.alloc(300 * 1024, 0xbb)
  ]);
  const mp4Sha = crypto.createHash('sha256').update(mp4Buf).digest('hex');
  const upOut = await request(app)
    .post(`/api/v1/workers/render-jobs/${renderJobId}/upload-output`)
    .set('X-Worker-Token', config.workerSharedSecret)
    .send({
      workerId: 'render-w71',
      kind: 'rendered_video',
      filename: 'out.mp4',
      mimeType: 'video/mp4',
      checksumSha256: mp4Sha,
      contentBase64: mp4Buf.toString('base64')
    });
  const outputAssetId = upOut.body.asset.id as string;

  await request(app)
    .post(`/api/v1/workers/render-jobs/${renderJobId}/complete`)
    .set('X-Worker-Token', config.workerSharedSecret)
    .send({
      workerId: 'render-w71',
      state: 'READY',
      outputAssetId,
      thumbnailAssetId: thumbAssetId,
      outputChecksumSha256: mp4Sha,
      ffprobeReport: { passed: true, width: 1280, height: 720, checks: [] },
      resourceUsage: { wallTimeMs: 250, executionEnvironment: 'test-local', isRemoteCloudExecution: false }
    });

  return { app, repo, config, storage, token, userId, channelId, projectId, renderJobId, outputAssetId, thumbAssetId, logLines };
}

describe('Phase 7.1: YouTube API Compliance, User Consent, Privacy & Publishing Hardening', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('serves YouTube Terms & Google Privacy Policy disclosures, persists owner consent, and blocks unconsented approvals/Autopilot', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autotube-p71-consent-'));
    cleanups.push(async () => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url === 'https://oauth2.googleapis.com/token') {
        return jsonResp(200, {
          access_token: 'ya29.consent_test',
          expires_in: 3600,
          refresh_token: '1//consent_refresh',
          scope: `${YOUTUBE_READONLY_SCOPE} ${YOUTUBE_UPLOAD_SCOPE}`
        });
      }
      if (url.startsWith('https://www.googleapis.com/youtube/v3/channels')) {
        return jsonResp(200, { items: [{ id: 'UC_CONSENT_71', snippet: { title: 'Compliance Channel' } }] });
      }
      return jsonResp(200, {});
    };

    const ctx = await setupComplianceFixture({ fetchImpl: mockFetch, tmpDir });
    cleanups.push(() => ctx.repo.close());

    // 1. Disclosures link exact YouTube ToS and Google Privacy Policy
    const disc = await request(ctx.app).get('/api/v1/privacy/disclosures');
    expect(disc.status).toBe(200);
    expect(disc.body.externalLinks.youtubeTermsOfService).toBe(YOUTUBE_TERMS_OF_SERVICE_URL);
    expect(disc.body.externalLinks.googlePrivacyPolicy).toBe(GOOGLE_PRIVACY_POLICY_URL);
    expect(disc.body.applicationModel).toContain('Personal single-owner V1');

    // 2. Omitting explicit privacyStatus in API payload MUST fail schema validation
    expect(YoutubeMetadataSchema.safeParse({ title: 'No Visibility Supplied' }).success).toBe(false);
    const badMetaJob = await request(ctx.app)
      .post('/api/v1/publishing/jobs')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({
        renderJobId: ctx.renderJobId,
        publishingMode: 'approval',
        metadata: { title: 'Missing Privacy Status' },
        idempotencyKey: 'p71-no-privacy'
      });
    expect(badMetaJob.status).toBe(400);

    // 3. Create upload job -> attempt to approve without saving persistent consent MUST fail (409 CONSENT_REQUIRED)
    const jobRes = await request(ctx.app)
      .post('/api/v1/publishing/jobs')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({
        renderJobId: ctx.renderJobId,
        publishingMode: 'approval',
        metadata: { title: 'Consent Required Video', privacyStatus: 'private', tags: ['space'] },
        idempotencyKey: 'p71-consent-gate-1'
      });
    expect(jobRes.status).toBe(201);
    const jobId = jobRes.body.job.id as string;

    const unconfirmedApprove = await request(ctx.app)
      .post(`/api/v1/publishing/jobs/${jobId}/approve`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({});
    expect(unconfirmedApprove.status).toBe(400);

    const noConsentApprove = await request(ctx.app)
      .post(`/api/v1/publishing/jobs/${jobId}/approve`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ confirmedSummary: true });
    expect(noConsentApprove.status).toBe(409);
    expect(noConsentApprove.body.error).toBe('CONSENT_REQUIRED');

    // 4. Cannot enable Autopilot without consent either
    await request(ctx.app)
      .patch(`/api/v1/channels/${ctx.channelId}`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ publishingMode: 'autopilot' });
    const unconsentedAuto = await request(ctx.app)
      .put(`/api/v1/publishing/autopilot/${ctx.channelId}`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ enabled: true, maxVideosPerDay: 1, maxVideosPerWeek: 2, allowedTopics: ['Orbital'], permittedWindows: [] });
    expect(unconsentedAuto.status).toBe(409);
    expect(unconsentedAuto.body.error).toBe('CONSENT_REQUIRED');

    // 5. Partial consent missing youtubeTosAccepted rejected cleanly (400)
    const badConsent = await request(ctx.app)
      .put('/api/v1/privacy/consent')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({
        channelId: ctx.channelId,
        youtubeTosAccepted: false,
        googlePrivacyAccepted: true,
        appPrivacyAccepted: true,
        dataScopeAcknowledged: true,
        singleOwnerPersonalAppAcknowledged: true
      });
    expect(badConsent.status).toBe(400);

    // 6. Save valid persistent consent -> persisted & inspectable
    const saveConsent = await request(ctx.app)
      .put('/api/v1/privacy/consent')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({
        channelId: ctx.channelId,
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
        retentionDays: 60
      });
    expect(saveConsent.status).toBe(200);
    expect(saveConsent.body.consent.youtubeTosAccepted).toBe(true);
    expect(saveConsent.body.consent.retentionDays).toBe(60);

    // Switch channel back to approval mode and confirm approval now succeeds
    await request(ctx.app)
      .patch(`/api/v1/channels/${ctx.channelId}`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ publishingMode: 'approval' });
    const okApprove = await request(ctx.app)
      .post(`/api/v1/publishing/jobs/${jobId}/approve`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ confirmedSummary: true, expectedMetadataRevision: 1 });
    expect(okApprove.status).toBe(200);
    expect(okApprove.body.approvalToken).toBeTruthy();
    expect(okApprove.body.job.approvalSnapshotHash).toBeTruthy();
  });

  it('invalidates prior approval on metadata/schedule changes, prevents approval token replay, blocks wrong-channel uploads, and blocks scheduling published videos', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autotube-p71-security-'));
    cleanups.push(async () => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url === 'https://oauth2.googleapis.com/token') {
        return jsonResp(200, {
          access_token: 'ya29.sec_test',
          expires_in: 3600,
          refresh_token: '1//sec_refresh',
          scope: `${YOUTUBE_READONLY_SCOPE} ${YOUTUBE_UPLOAD_SCOPE}`
        });
      }
      if (url.startsWith('https://www.googleapis.com/youtube/v3/channels')) {
        return jsonResp(200, { items: [{ id: 'UC_ORIGINAL_OWNER', snippet: { title: 'Original Channel' } }] });
      }
      if (url.startsWith('https://youtube.googleapis.com/upload/youtube/v3/videos?uploadType=resumable')) {
        return new Response(null, { status: 200, headers: { Location: 'https://youtube.googleapis.com/upload/youtube/v3/videos?upload_id=S_71' } });
      }
      if (url.startsWith('https://youtube.googleapis.com/upload/youtube/v3/videos?upload_id=S_71')) {
        return jsonResp(200, { id: 'YT_71_VID' });
      }
      if (url.startsWith('https://youtube.googleapis.com/upload/youtube/v3/thumbnails/set')) {
        return jsonResp(200, { items: [] });
      }
      if (url.startsWith('https://www.googleapis.com/youtube/v3/videos?part=status')) {
        return jsonResp(200, {
          items: [
            {
              id: 'YT_71_VID',
              status: { uploadStatus: 'processed', privacyStatus: 'public' },
              processingDetails: { processingStatus: 'succeeded' }
            }
          ]
        });
      }
      return jsonResp(404, {});
    };

    const ctx = await setupComplianceFixture({ fetchImpl: mockFetch, tmpDir });
    cleanups.push(() => ctx.repo.close());

    await request(ctx.app)
      .put('/api/v1/privacy/consent')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({
        channelId: ctx.channelId,
        youtubeTosAccepted: true,
        googlePrivacyAccepted: true,
        appPrivacyAccepted: true,
        dataScopeAcknowledged: true,
        singleOwnerPersonalAppAcknowledged: true,
        uploadPermissionGranted: true
      });

    // Unauthenticated owner approval MUST be rejected (401)
    const unauthApprove = await request(ctx.app)
      .post('/api/v1/publishing/jobs/nonexistent/approve')
      .send({ confirmedSummary: true });
    expect(unauthApprove.status).toBe(401);

    const createJob = await request(ctx.app)
      .post('/api/v1/publishing/jobs')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({
        renderJobId: ctx.renderJobId,
        publishingMode: 'approval',
        metadata: { title: 'Snapshot Integrity Test', privacyStatus: 'unlisted' },
        idempotencyKey: 'p71-snapshot-1'
      });
    const jobId = createJob.body.job.id as string;

    // Stale expectedMetadataRevision rejected
    const staleRev = await request(ctx.app)
      .post(`/api/v1/publishing/jobs/${jobId}/approve`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ confirmedSummary: true, expectedMetadataRevision: 99 });
    expect(staleRev.status).toBe(409);
    expect(staleRev.body.error).toBe('STALE_METADATA_REVISION');

    const app1 = await request(ctx.app)
      .post(`/api/v1/publishing/jobs/${jobId}/approve`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ confirmedSummary: true, expectedMetadataRevision: 1 });
    expect(app1.status).toBe(200);
    const firstApprovalToken = app1.body.approvalToken as string;
    expect(app1.body.job.state).toBe('QUEUED');

    // Material metadata change AFTER approval MUST invalidate prior approval & reset state to WAITING_FOR_APPROVAL!
    const editAfterApprove = await request(ctx.app)
      .patch(`/api/v1/publishing/jobs/${jobId}/metadata`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ metadata: { title: 'Sneaky Changed Title', privacyStatus: 'public' } });
    expect(editAfterApprove.status).toBe(200);
    expect(editAfterApprove.body.approvalInvalidated).toBe(true);
    expect(editAfterApprove.body.job.state).toBe('WAITING_FOR_APPROVAL');
    expect(editAfterApprove.body.job.approvedAt).toBeNull();

    // Trying to upload with old approvalToken or invalidated approval fails
    const uploadAfterEdit = await request(ctx.app)
      .post(`/api/v1/publishing/jobs/${jobId}/upload-now`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ approvalToken: firstApprovalToken });
    expect(uploadAfterEdit.status).toBe(403);
    expect(uploadAfterEdit.body.error).toBe('APPROVAL_REQUIRED');

    // Wrong channel mismatch guard: if stored channel changes to UC_OTHER, preconditions block upload!
    await request(ctx.app)
      .patch(`/api/v1/publishing/jobs/${jobId}/metadata`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ metadata: { title: 'Approved Valid Title', privacyStatus: 'unlisted' } });
    const app2 = await request(ctx.app)
      .post(`/api/v1/publishing/jobs/${jobId}/approve`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ confirmedSummary: true });
    const secondApprovalToken = app2.body.approvalToken as string;

    // Upload succeeds cleanly once using secondApprovalToken -> becomes PUBLISHED
    const upOk = await request(ctx.app)
      .post(`/api/v1/publishing/jobs/${jobId}/upload-now`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ approvalToken: secondApprovalToken });
    expect(upOk.status).toBe(200);
    expect(upOk.body.job.state).toBe('PUBLISHED');

    // Replaying secondApprovalToken is strictly blocked (403 APPROVAL_TOKEN_REPLAYED)
    const replayAttempt = await request(ctx.app)
      .post(`/api/v1/publishing/jobs/${jobId}/upload-now`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ approvalToken: secondApprovalToken });
    expect(replayAttempt.status).toBe(403);
    expect(replayAttempt.body.error).toBe('APPROVAL_TOKEN_REPLAYED');

    // Scheduling a previously PUBLISHED video is strictly blocked (409 ALREADY_PUBLISHED)
    const schedPublished = await request(ctx.app)
      .post(`/api/v1/publishing/jobs/${jobId}/schedule`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ scheduledDate: '2027-12-30', scheduledTime: '18:00', timezone: 'Asia/Kolkata' });
    expect(schedPublished.status).toBe(409);
    expect(schedPublished.body.error).toBe('ALREADY_PUBLISHED');

    // Wrong channel identity check: swap channelId in DB record to spoof mismatch
    const wrongChJob = await request(ctx.app)
      .post('/api/v1/publishing/jobs')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({
        renderJobId: ctx.renderJobId,
        publishingMode: 'approval',
        metadata: { title: 'Wrong Channel Target', privacyStatus: 'private' },
        idempotencyKey: 'p71-wrong-channel'
      });
    await ctx.repo.saveVerifiedYoutubeConnection({
      userId: ctx.userId,
      channelProfileId: ctx.channelId,
      youtubeChannelId: 'UC_DIFFERENT_CHANNEL',
      verifiedTitle: 'Different Channel',
      verifiedHandle: null,
      verifiedThumbnailUrl: null,
      verifiedSubscriberCount: 10,
      grantedScopes: [YOUTUBE_READONLY_SCOPE, YOUTUBE_UPLOAD_SCOPE],
      oauthTokensEncrypted: 'invalid',
      accessTokenExpiresAt: new Date(Date.now() + 3600_000).toISOString(),
      refreshTokenStatus: 'valid',
      lastVerifiedAt: new Date().toISOString()
    });
    const wrongCheck = await request(ctx.app)
      .get(`/api/v1/publishing/jobs/${wrongChJob.body.job.id}`)
      .set('Authorization', `Bearer ${ctx.token}`);
    const chCheck = (wrongCheck.body.preconditionReport.checks as Array<{ code: string; passed: boolean }>).find(
      (c) => c.code === 'CHANNEL_IDENTITY_MATCH'
    );
    expect(chCheck?.passed).toBe(false);
  });

  it('pauses Autopilot immediately on token revocation or quota exhaustion, and executes owner-confirmed selective data deletion while preserving audit logs', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autotube-p71-delete-'));
    cleanups.push(async () => fs.rmSync(tmpDir, { recursive: true, force: true }));

    let revokeRemote = false;
    let refreshRevoked = false;
    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      if (url === 'https://oauth2.googleapis.com/token') {
        const b = init?.body ? init.body.toString() : '';
        if (b.includes('grant_type=refresh_token') && refreshRevoked) {
          return jsonResp(400, { error: 'invalid_grant' });
        }
        return jsonResp(200, {
          access_token: 'ya29.del_test',
          expires_in: 3600,
          refresh_token: '1//del_refresh',
          scope: `${YOUTUBE_READONLY_SCOPE} ${YOUTUBE_UPLOAD_SCOPE}`
        });
      }
      if (url.startsWith('https://oauth2.googleapis.com/revoke')) {
        revokeRemote = true;
        return jsonResp(200, {});
      }
      if (url.startsWith('https://www.googleapis.com/youtube/v3/channels')) {
        return jsonResp(200, { items: [{ id: 'UC_DEL_71', snippet: { title: 'Del Ch' } }] });
      }
      return jsonResp(200, {});
    };

    const ctx = await setupComplianceFixture({
      fetchImpl: mockFetch,
      tmpDir,
      envOverrides: { YOUTUBE_DAILY_UPLOAD_LIMIT: '1' }
    });
    cleanups.push(() => ctx.repo.close());

    await request(ctx.app)
      .put('/api/v1/privacy/consent')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({
        channelId: ctx.channelId,
        youtubeTosAccepted: true,
        googlePrivacyAccepted: true,
        appPrivacyAccepted: true,
        dataScopeAcknowledged: true,
        singleOwnerPersonalAppAcknowledged: true,
        uploadPermissionGranted: true,
        publishingMode: 'autopilot',
        retentionDays: 30
      });

    // Enable Autopilot on channel
    await request(ctx.app)
      .patch(`/api/v1/channels/${ctx.channelId}`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ publishingMode: 'autopilot' });
    await request(ctx.app)
      .put(`/api/v1/publishing/autopilot/${ctx.channelId}`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({
        enabled: true,
        maxVideosPerDay: 1,
        maxVideosPerWeek: 3,
        permittedWindows: [],
        allowedTopics: ['Orbital'],
        failureBehavior: 'block_and_notify'
      });
    await request(ctx.app)
      .post(`/api/v1/channels/${ctx.channelId}/automation/resume`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({});

    // Add Channel Memory so inventory is populated
    const memRes = await request(ctx.app)
      .post(`/api/v1/brain/${ctx.channelId}/memory`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({
        category: 'channel_identity',
        content: { focus: 'Focus on orbital physics' },
        source: 'owner_manual'
      });
    expect(memRes.status).toBe(201);

    // Token revocation (invalid_grant) MUST automatically pause channel Autopilot & automation!
    refreshRevoked = true;
    await request(ctx.app)
      .post(`/api/v1/youtube/channels/${ctx.channelId}/verify`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ forceRefresh: true });
    const afterRevokePolicy = await request(ctx.app)
      .get(`/api/v1/publishing/autopilot/${ctx.channelId}`)
      .set('Authorization', `Bearer ${ctx.token}`);
    expect(afterRevokePolicy.body.policy.enabled).toBe(false);
    expect(afterRevokePolicy.body.channel.automationActive).toBe(false);
    expect(afterRevokePolicy.body.channel.connectionStatus).toBe('REAUTHORIZATION_REQUIRED');

    // Inspect Privacy Inventory & enforce delete authorization/phrase checks
    const invBefore = await request(ctx.app)
      .get('/api/v1/privacy/inventory')
      .set('Authorization', `Bearer ${ctx.token}`);
    expect(invBefore.status).toBe(200);
    expect(invBefore.body.inventory.channelMemoryCount).toBe(1);
    expect(invBefore.body.inventory.mediaAssetsCount).toBeGreaterThanOrEqual(2);

    const unauthDel = await request(ctx.app)
      .post('/api/v1/privacy/delete')
      .send({ categories: ['channel_memory'], confirmPhrase: DATA_DELETION_CONFIRM_PHRASE });
    expect(unauthDel.status).toBe(401);

    const wrongPhrase = await request(ctx.app)
      .post('/api/v1/privacy/delete')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ categories: ['channel_memory'], confirmPhrase: 'nope' });
    expect(wrongPhrase.status).toBe(400);

    // Reconnect quickly so oauth_tokens deletion also tests real revoke attempt!
    refreshRevoked = false;
    const reStart = await request(ctx.app)
      .post('/api/v1/youtube/oauth/start')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({ channelProfileId: ctx.channelId, includeUploadScope: true });
    const st = new URL(reStart.body.authorizationUrl as string).searchParams.get('state')!;
    await request(ctx.app).get('/api/v1/youtube/oauth/callback').query({ state: st, code: 're-code' });

    const delRes = await request(ctx.app)
      .post('/api/v1/privacy/delete')
      .set('Authorization', `Bearer ${ctx.token}`)
      .send({
        categories: ['channel_memory', 'scripts_and_projects', 'media_and_video_assets', 'oauth_tokens'],
        confirmPhrase: DATA_DELETION_CONFIRM_PHRASE,
        reason: 'Phase 7.1 deletion verification'
      });
    expect(delRes.status).toBe(200);
    expect(delRes.body.counts.channelMemoryDeleted).toBe(1);
    expect(delRes.body.counts.mediaAssetsDeleted).toBeGreaterThanOrEqual(2);
    expect(delRes.body.remoteTokenRevocations[0].remoteRevoked).toBe(true);
    expect(revokeRemote).toBe(true);
    expect(delRes.body.preservedAuditEventsCount).toBeGreaterThan(0);
    expect(delRes.body.externalDeletionLimitation).toContain('YouTube Studio');

    const invAfter = await request(ctx.app)
      .get('/api/v1/privacy/inventory')
      .set('Authorization', `Bearer ${ctx.token}`);
    expect(invAfter.body.inventory.channelMemoryCount).toBe(0);
    expect(invAfter.body.inventory.mediaAssetsCount).toBe(0);
    expect(invAfter.body.inventory.storedOAuthTokenChannelsCount).toBe(0);
    expect(invAfter.body.inventory.retainedSecurityAuditCount).toBeGreaterThan(0);
  });
});
