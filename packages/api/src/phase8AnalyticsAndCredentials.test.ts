import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  DATA_DELETION_CONFIRM_PHRASE,
  INTEGRATION_CATALOGUE,
  YOUTUBE_ANALYTICS_SCOPE,
  YOUTUBE_READONLY_SCOPE,
  isAllowlistedOfficialUrl,
  validateIntegrationCatalogue
} from '@autotube/shared';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createStorageRepository } from './db/factory.js';
import { CredentialVaultService } from './integrations/credentialVault.js';
import type { FetchLike } from './integrations/googleYouTubeService.js';
import { decryptSecretWithKeyring } from './security/crypto.js';
import { StructuredLogger } from './security/logger.js';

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
    YOUTUBE_DAILY_QUOTA_LIMIT: '9000',
    YOUTUBE_DAILY_UPLOAD_LIMIT: '10',
    RATE_LIMIT_MAX_REQUESTS: '1000',
    AUTH_RATE_LIMIT_MAX_REQUESTS: '100',
    ...overrides
  });
}

async function setupHarness(params: {
  fetchImpl: FetchLike;
  envOverrides?: Partial<NodeJS.ProcessEnv>;
}) {
  const logLines: string[] = [];
  const logger = new StructuredLogger((line) => logLines.push(line));
  const config = makeConfig(params.envOverrides);
  const repo = createStorageRepository({ driver: 'sqlite', nodeEnv: 'test', sqlitePath: ':memory:' });
  await repo.initialize();
  const app = createApp({ config, repo, logger, fetchImpl: params.fetchImpl });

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
      channelName: 'Vigyan Analytics Channel',
      niche: 'Science and Physics',
      targetAudience: 'Students',
      language: 'Hindi'
    });
  const channelId = chRes.body.channel.id as string;

  return { app, config, repo, logger, logLines, token, userId, channelId };
}

describe('Phase 8: Analytics Intelligence Engine', () => {
  it('blocks analytics sync when yt-analytics.readonly scope is missing', async () => {
    const fetchImpl: FetchLike = async () => jsonResp(500, { error: 'unexpected' });
    const h = await setupHarness({ fetchImpl });

    const res = await request(h.app)
      .post(`/api/v1/analytics/${h.channelId}/sync`)
      .set('Authorization', `Bearer ${h.token}`)
      .send({ startDate: '2026-11-01', endDate: '2026-11-28' });

    expect(res.status).toBe(409);
    expect(res.body.syncJob.state).toBe('BLOCKED');
    expect(res.body.syncJob.errorCode).toBe('MISSING_ANALYTICS_SCOPE');
    expect(res.body.summary.hasAnalyticsScope).toBe(false);
    expect(res.body.summary.latestSnapshot).toBeNull();
  });

  it('syncs reports.query + videos.list + retention honestly (null impressions/CTR), deduplicates, generates deterministic insights, confirms to Channel Brain, and deletes cleanly', async () => {
    let reportCalls = 0;
    const fetchImpl: FetchLike = async (url) => {
      const u = String(url);
      if (u.includes('oauth2.googleapis.com/token')) {
        return jsonResp(200, {
          access_token: 'ya29.mock-analytics-token',
          refresh_token: '1//mock-refresh-token-p8',
          expires_in: 3600,
          scope: `${YOUTUBE_READONLY_SCOPE} ${YOUTUBE_ANALYTICS_SCOPE}`
        });
      }
      if (u.includes('youtube/v3/channels')) {
        return jsonResp(200, {
          items: [{ id: 'UC_PHASE8_MOCK_001', snippet: { title: 'Vigyan Analytics Channel', customUrl: '@vigyanp8' } }]
        });
      }
      if (u.includes('youtubeanalytics.googleapis.com/v2/reports')) {
        reportCalls++;
        const parsed = new URL(u);
        const dims = parsed.searchParams.get('dimensions');
        if (!dims) {
          return jsonResp(200, {
            columnHeaders: [
              { name: 'views' },
              { name: 'estimatedMinutesWatched' },
              { name: 'averageViewDuration' },
              { name: 'subscribersGained' },
              { name: 'subscribersLost' },
              { name: 'likes' },
              { name: 'comments' },
              { name: 'shares' }
            ],
            rows: [[1240, 3100, 150, 42, 3, 180, 29, 14]]
          });
        }
        if (dims === 'day') {
          return jsonResp(200, {
            columnHeaders: [
              { name: 'day' },
              { name: 'views' },
              { name: 'estimatedMinutesWatched' },
              { name: 'subscribersGained' }
            ],
            rows: [
              ['2026-11-26', 400, 1000, 12],
              ['2026-11-27', 840, 2100, 30]
            ]
          });
        }
        if (dims === 'video') {
          return jsonResp(200, {
            columnHeaders: [
              { name: 'video' },
              { name: 'views' },
              { name: 'estimatedMinutesWatched' },
              { name: 'averageViewDuration' },
              { name: 'subscribersGained' },
              { name: 'likes' },
              { name: 'comments' },
              { name: 'shares' }
            ],
            rows: [
              ['vidA', 600, 1500, 160, 20, 90, 15, 7],
              ['vidB', 420, 1050, 145, 14, 60, 10, 5],
              ['vidC', 220, 550, 120, 8, 30, 4, 2]
            ]
          });
        }
        if (dims === 'elapsedVideoTimeRatio') {
          return jsonResp(200, {
            columnHeaders: [
              { name: 'elapsedVideoTimeRatio' },
              { name: 'audienceWatchRatio' },
              { name: 'relativeRetentionPerformance' }
            ],
            rows: [
              [0.1, 0.92, 0.6],
              [0.5, 0.61, 0.55],
              [0.9, 0.38, 0.5]
            ]
          });
        }
      }
      if (u.includes('youtube/v3/videos')) {
        return jsonResp(200, {
          items: [
            { id: 'vidA', snippet: { title: 'Black Holes Explained', publishedAt: '2026-11-10T10:00:00Z', tags: ['astrophysics'] } },
            { id: 'vidB', snippet: { title: 'Quantum Tunneling Basics', publishedAt: '2026-11-15T10:00:00Z', tags: ['astrophysics'] } },
            { id: 'vidC', snippet: { title: 'Newton Laws Revision', publishedAt: '2026-11-20T10:00:00Z', tags: ['mechanics'] } }
          ]
        });
      }
      return jsonResp(404, { error: `unhandled ${u}` });
    };

    const h = await setupHarness({ fetchImpl });

    // Incremental OAuth requesting yt-analytics.readonly
    const startRes = await request(h.app)
      .post('/api/v1/youtube/oauth/start')
      .set('Authorization', `Bearer ${h.token}`)
      .send({ channelProfileId: h.channelId, forceConsent: true, includeAnalyticsScope: true });
    expect(startRes.status).toBe(200);
    expect(startRes.body.requestedScopes).toContain(YOUTUBE_ANALYTICS_SCOPE);

    const state = new URL(startRes.body.authorizationUrl as string).searchParams.get('state')!;
    const cbRes = await request(h.app)
      .get('/api/v1/youtube/oauth/callback')
      .query({ state, code: 'p8-analytics-code' });
    expect(cbRes.status).toBe(200);

    // First sync
    const sync1 = await request(h.app)
      .post(`/api/v1/analytics/${h.channelId}/sync`)
      .set('Authorization', `Bearer ${h.token}`)
      .send({
        startDate: '2026-11-01',
        endDate: '2026-11-28',
        includeRetentionForVideoIds: ['vidA'],
        incremental: true
      });
    expect(sync1.status).toBe(200);
    expect(sync1.body.deduplicated).toBe(false);
    expect(sync1.body.syncJob.state).toBe('COMPLETED');
    expect(sync1.body.summary.latestSnapshot.views).toBe(1240);
    // Honest null handling: impressions & CTR must NOT be fabricated as 0
    expect(sync1.body.summary.latestSnapshot.impressions).toBeNull();
    expect(sync1.body.summary.latestSnapshot.impressionCtr).toBeNull();
    expect(sync1.body.summary.videos).toHaveLength(3);
    expect(sync1.body.summary.dailyHistory.length).toBeGreaterThanOrEqual(6);

    // Retention curve check
    const retRes = await request(h.app)
      .get(`/api/v1/analytics/${h.channelId}/videos/vidA/retention`)
      .set('Authorization', `Bearer ${h.token}`);
    expect(retRes.status).toBe(200);
    expect(retRes.body.retentionCurve).toHaveLength(3);

    // Idempotent duplicate sync prevention
    const callsBeforeDup = reportCalls;
    const sync2 = await request(h.app)
      .post(`/api/v1/analytics/${h.channelId}/sync`)
      .set('Authorization', `Bearer ${h.token}`)
      .send({ startDate: '2026-11-01', endDate: '2026-11-28', incremental: true });
    expect(sync2.status).toBe(200);
    expect(sync2.body.deduplicated).toBe(true);
    expect(reportCalls).toBe(callsBeforeDup);

    // Deterministic insights with >= 3 videos
    const insRes = await request(h.app)
      .post(`/api/v1/analytics/${h.channelId}/insights/generate`)
      .set('Authorization', `Bearer ${h.token}`)
      .send({});
    expect(insRes.status).toBe(201);
    expect(insRes.body.insights.length).toBeGreaterThanOrEqual(1);
    const firstInsight = insRes.body.insights[0];
    expect(firstInsight.isDeterministic).toBe(true);
    expect(firstInsight.sampleSize).toBe(3);
    expect(firstInsight.confidenceLabel).not.toBe('insufficient_sample');
    expect(firstInsight.correlationWarning.toLowerCase()).toContain('correlation');

    // Confirm insight -> persists to Channel Brain memory
    const confirmRes = await request(h.app)
      .post(`/api/v1/analytics/${h.channelId}/insights/${firstInsight.id}/confirm`)
      .set('Authorization', `Bearer ${h.token}`)
      .send({ confirmToChannelBrain: true });
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.insight.status).toBe('confirmed');
    expect(confirmRes.body.memory?.source).toBe('verified_analytics_confirmed');

    // Owner data deletion removes analytics data cleanly
    const delRes = await request(h.app)
      .post('/api/v1/privacy/delete')
      .set('Authorization', `Bearer ${h.token}`)
      .send({
        categories: ['analytics_data'],
        confirmPhrase: DATA_DELETION_CONFIRM_PHRASE,
        reason: 'Phase 8 retention test'
      });
    expect(delRes.status).toBe(200);

    const afterOv = await request(h.app)
      .get(`/api/v1/analytics/${h.channelId}/overview`)
      .set('Authorization', `Bearer ${h.token}`);
    expect(afterOv.body.latestSnapshot).toBeNull();
    expect(afterOv.body.videos).toHaveLength(0);
    expect(afterOv.body.insights).toHaveLength(0);
  });

  it('pauses safely on HTTP 429 quota exhaustion and flags insufficient sample when < 3 videos', async () => {
    const fetchImpl: FetchLike = async (url) => {
      const u = String(url);
      if (u.includes('oauth2.googleapis.com/token')) {
        return jsonResp(200, {
          access_token: 'ya29.mock-429-token',
          refresh_token: '1//mock-refresh-429',
          expires_in: 3600,
          scope: `${YOUTUBE_READONLY_SCOPE} ${YOUTUBE_ANALYTICS_SCOPE}`
        });
      }
      if (u.includes('youtube/v3/channels')) {
        return jsonResp(200, { items: [{ id: 'UC_429_TEST', snippet: { title: 'Quota Test' } }] });
      }
      if (u.includes('youtubeanalytics.googleapis.com/v2/reports')) {
        return jsonResp(429, { error: { message: 'Quota exceeded' } });
      }
      return jsonResp(404, {});
    };

    const h = await setupHarness({ fetchImpl });
    const startRes = await request(h.app)
      .post('/api/v1/youtube/oauth/start')
      .set('Authorization', `Bearer ${h.token}`)
      .send({ channelProfileId: h.channelId, forceConsent: true, includeAnalyticsScope: true });
    const state = new URL(startRes.body.authorizationUrl as string).searchParams.get('state')!;
    await request(h.app).get('/api/v1/youtube/oauth/callback').query({ state, code: 'p8-429' });

    const syncRes = await request(h.app)
      .post(`/api/v1/analytics/${h.channelId}/sync`)
      .set('Authorization', `Bearer ${h.token}`)
      .send({ startDate: '2026-11-01', endDate: '2026-11-28' });
    expect(syncRes.status).toBe(409);
    expect(syncRes.body.syncJob.state).toBe('BLOCKED');
    expect(syncRes.body.syncJob.errorCode).toBe('QUOTA_EXHAUSTED');

    // < 3 videos insight threshold
    const insRes = await request(h.app)
      .post(`/api/v1/analytics/${h.channelId}/insights/generate`)
      .set('Authorization', `Bearer ${h.token}`)
      .send({});
    expect(insRes.status).toBe(201);
    expect(insRes.body.insights[0].confidenceLabel).toBe('insufficient_sample');
    expect(insRes.body.insights[0].isDeterministic).toBe(true);
  });
});

describe('Phase 8: Integrations & Credential Center, Vault & Failover Engine', () => {
  it('validates allowlisted official catalogue URLs and rejects untrusted/non-HTTPS/userinfo URLs', () => {
    expect(validateIntegrationCatalogue(INTEGRATION_CATALOGUE)).toEqual({ valid: true, errors: [] });
    expect(isAllowlistedOfficialUrl('https://console.cloud.google.com/apis/credentials')).toBe(true);
    expect(isAllowlistedOfficialUrl('http://console.cloud.google.com/apis/credentials')).toBe(false);
    expect(isAllowlistedOfficialUrl('https://user:pass@github.com/settings/tokens')).toBe(false);
    expect(isAllowlistedOfficialUrl('https://evil-phishing.example.com/keys')).toBe(false);
  });

  it('enforces owner auth, protects infrastructure secrets, and blocks PAID/UNKNOWN providers', async () => {
    const h = await setupHarness({ fetchImpl: async () => jsonResp(200, {}) });

    // Unauthenticated rejected
    expect((await request(h.app).get('/api/v1/integrations/vault')).status).toBe(401);
    expect((await request(h.app).get(`/api/v1/analytics/${h.channelId}/overview`)).status).toBe(401);

    // Infrastructure env keys protected
    for (const key of ['DATABASE_URL', 'TOKEN_ENCRYPTION_KEY', 'postgres_database', 'cloud_workers_dispatch']) {
      const r = await request(h.app)
        .post(`/api/v1/integrations/vault/${key}`)
        .set('Authorization', `Bearer ${h.token}`)
        .send({ apiKey: 'should-never-be-stored-123456' });
      expect(r.status).toBe(403);
      expect(r.body.error).toBe('INFRASTRUCTURE_SECRET_PROTECTED');
    }

    // PAID & UNKNOWN blocked
    for (const id of ['commercial_paid_tts', 'unknown_price_external_provider']) {
      const r = await request(h.app)
        .post(`/api/v1/integrations/vault/${id}`)
        .set('Authorization', `Bearer ${h.token}`)
        .send({ apiKey: 'blocked-secret-value-123456' });
      expect(r.status).toBe(403);
      expect(r.body.error).toBe('COST_POLICY_BLOCKED');
    }
  });

  it('encrypts secrets at rest (v2 AES-256-GCM), never leaks plaintext, supports JSON upload validation, optimistic concurrency, disconnect, and delete', async () => {
    const rawGhSecret = 'ghp_TestSecretToken_PHASE8_9876543210XYZ';
    const rawClientSecret = 'GOCSPX-TestOAuthClientSecretPhase8Value';
    const h = await setupHarness({ fetchImpl: async () => jsonResp(200, {}) });

    // Store GitHub token
    const storeRes = await request(h.app)
      .post('/api/v1/integrations/vault/github_skills_token')
      .set('Authorization', `Bearer ${h.token}`)
      .send({ apiKey: rawGhSecret });
    expect(storeRes.status).toBe(201);
    expect(storeRes.body.credential.maskedIdentifier).toContain('••••');
    expect(JSON.stringify(storeRes.body)).not.toContain(rawGhSecret);

    // Check encrypted payload directly in DB is v2:k1: ciphertext without plaintext
    const dbRow = await h.repo.getIntegrationCredentialWithSecret(h.userId, 'github_skills_token');
    expect(dbRow?.encryptedPayload.startsWith('v2:k1:')).toBe(true);
    expect(dbRow?.encryptedPayload).not.toContain(rawGhSecret);

    // GET /vault returns zero plaintext secrets
    const vaultRes = await request(h.app)
      .get('/api/v1/integrations/vault')
      .set('Authorization', `Bearer ${h.token}`);
    expect(vaultRes.status).toBe(200);
    expect(JSON.stringify(vaultRes.body)).not.toContain(rawGhSecret);
    expect(vaultRes.body.infrastructure.length).toBeGreaterThanOrEqual(6);

    // Zero secret leakage in structured logs
    expect(h.logLines.join('\n')).not.toContain(rawGhSecret);

    // Optimistic concurrency conflict
    const conflictRes = await request(h.app)
      .put('/api/v1/integrations/vault/github_skills_token')
      .set('Authorization', `Bearer ${h.token}`)
      .send({ apiKey: 'ghp_AnotherToken_1234567890', expectedVersionNumber: 99 });
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.error).toBe('CONCURRENT_MODIFICATION');

    // Valid google_oauth_client_json upload
    const oauthJson = JSON.stringify({
      installed: {
        client_id: '1234567890-abc.apps.googleusercontent.com',
        client_secret: rawClientSecret,
        redirect_uris: ['http://127.0.0.1:4000/api/v1/youtube/oauth/callback']
      }
    });
    const upOAuth = await request(h.app)
      .post('/api/v1/integrations/vault/google_youtube_oauth/upload')
      .set('Authorization', `Bearer ${h.token}`)
      .send({
        filename: 'client_secret.json',
        format: 'google_oauth_client_json',
        contentBase64: Buffer.from(oauthJson, 'utf8').toString('base64')
      });
    expect(upOAuth.status).toBe(201);
    expect(upOAuth.body.rawFileRetained).toBe(false);
    expect(JSON.stringify(upOAuth.body)).not.toContain(rawClientSecret);

    // Valid service_api_key_json upload
    const apiJson = JSON.stringify({ apiKey: 'ghp_JsonUploadedSecret_987654321' });
    const upKey = await request(h.app)
      .post('/api/v1/integrations/vault/github_skills_token/upload')
      .set('Authorization', `Bearer ${h.token}`)
      .send({
        filename: 'github_token.json',
        format: 'service_api_key_json',
        contentBase64: Buffer.from(apiJson, 'utf8').toString('base64')
      });
    expect(upKey.status).toBe(201);

    // Reject dangerous / invalid files (.zip, .env, .sh, binary, refresh_token, unexpected fields)
    const badUploads = [
      { filename: 'secrets.zip', format: 'service_api_key_json', content: 'PK\x03\x04fakezip', code: 'UNSUPPORTED_CREDENTIAL_FILE_EXTENSION' },
      { filename: '.env', format: 'service_api_key_json', content: 'FOO=bar', code: 'UNSUPPORTED_CREDENTIAL_FILE_EXTENSION' },
      { filename: 'run.sh', format: 'service_api_key_json', content: 'echo hi', code: 'UNSUPPORTED_CREDENTIAL_FILE_EXTENSION' },
      { filename: 'bin.json', format: 'service_api_key_json', content: '\x00\x01\x02', code: 'BINARY_FILE_REJECTED' },
      { filename: 'refresh.json', format: 'google_oauth_client_json', content: JSON.stringify({ refresh_token: '1//bad' }), code: 'OAUTH_FLOW_REQUIRED' },
      { filename: 'extra.json', format: 'service_api_key_json', content: JSON.stringify({ apiKey: 'valid-key-1234', evil: true }), code: 'UNEXPECTED_CREDENTIAL_FIELDS' }
    ];
    for (const bad of badUploads) {
      const target = bad.format === 'google_oauth_client_json' ? 'google_youtube_oauth' : 'github_skills_token';
      const r = await request(h.app)
        .post(`/api/v1/integrations/vault/${target}/upload`)
        .set('Authorization', `Bearer ${h.token}`)
        .send({
          filename: bad.filename,
          format: bad.format,
          contentBase64: Buffer.from(bad.content, 'binary').toString('base64')
        });
      expect(r.status).toBe(400);
      expect(r.body.error).toBe(bad.code);
    }

    // Disconnect & Delete
    const disc = await request(h.app)
      .post('/api/v1/integrations/vault/github_skills_token/disconnect')
      .set('Authorization', `Bearer ${h.token}`);
    expect(disc.status).toBe(200);
    const del = await request(h.app)
      .delete('/api/v1/integrations/vault/google_youtube_oauth')
      .set('Authorization', `Bearer ${h.token}`);
    expect(del.status).toBe(200);
    expect((await h.repo.listIntegrationCredentials(h.userId))).toHaveLength(0);
  });

  it('probes GitHub/OpenRouter health, flags EXPIRED credentials, enforces compliance gate, and rotates vault keys', async () => {
    let ghStatus = 200;
    let ghRemaining = '4999';
    let orStatus = 200;

    const fetchImpl: FetchLike = async (url) => {
      const u = String(url);
      if (u.includes('api.github.com/rate_limit')) {
        return jsonResp(ghStatus, {}, { 'x-ratelimit-remaining': ghRemaining });
      }
      if (u.includes('openrouter.ai/api/v1/auth/key')) {
        return jsonResp(orStatus, { data: { label: 'free' } });
      }
      return jsonResp(404, {});
    };

    // Default AI compliance gate OFF -> OpenRouter BLOCKED_BY_POLICY
    const hBlocked = await setupHarness({ fetchImpl, envOverrides: { AI_EXTERNAL_PROVIDERS_VERIFIED: 'false' } });
    await request(hBlocked.app)
      .post('/api/v1/integrations/vault/openrouter_free')
      .set('Authorization', `Bearer ${hBlocked.token}`)
      .send({ apiKey: 'sk-or-v1-test-free-key-123456' });
    const blockedVerify = await request(hBlocked.app)
      .post('/api/v1/integrations/vault/openrouter_free/verify')
      .set('Authorization', `Bearer ${hBlocked.token}`);
    expect(blockedVerify.body.credential.healthState).toBe('BLOCKED_BY_POLICY');

    // Now test GitHub probes + OpenRouter probes (when enabled in isolated test) + expiration + key rotation
    const h = await setupHarness({ fetchImpl, envOverrides: { AI_EXTERNAL_PROVIDERS_VERIFIED: 'true' } });
    await request(h.app)
      .post('/api/v1/integrations/vault/github_skills_token')
      .set('Authorization', `Bearer ${h.token}`)
      .send({ apiKey: 'ghp_HealthProbeToken_1234567890' });

    expect(
      (await request(h.app).post('/api/v1/integrations/vault/github_skills_token/verify').set('Authorization', `Bearer ${h.token}`)).body.credential.healthState
    ).toBe('CONNECTED');

    ghStatus = 401;
    expect(
      (await request(h.app).post('/api/v1/integrations/vault/github_skills_token/verify').set('Authorization', `Bearer ${h.token}`)).body.credential.healthState
    ).toBe('INVALID_CREDENTIAL');

    ghStatus = 403;
    ghRemaining = '0';
    expect(
      (await request(h.app).post('/api/v1/integrations/vault/github_skills_token/verify').set('Authorization', `Bearer ${h.token}`)).body.credential.healthState
    ).toBe('QUOTA_EXHAUSTED');

    // OpenRouter 402 -> BLOCKED_BY_POLICY
    await request(h.app)
      .post('/api/v1/integrations/vault/openrouter_free')
      .set('Authorization', `Bearer ${h.token}`)
      .send({ apiKey: 'sk-or-v1-test-402-key-123456' });
    orStatus = 402;
    expect(
      (await request(h.app).post('/api/v1/integrations/vault/openrouter_free/verify').set('Authorization', `Bearer ${h.token}`)).body.credential.healthState
    ).toBe('BLOCKED_BY_POLICY');

    // Expired credential detection
    await request(h.app)
      .put('/api/v1/integrations/vault/github_skills_token')
      .set('Authorization', `Bearer ${h.token}`)
      .send({ apiKey: 'ghp_ExpiredToken_1234567890', expiresAt: '2020-01-01T00:00:00Z' });
    expect(
      (await request(h.app).post('/api/v1/integrations/vault/github_skills_token/verify').set('Authorization', `Bearer ${h.token}`)).body.credential.healthState
    ).toBe('EXPIRED');

    // Vault master key rotation & recovery check
    const newKeyHex = crypto.randomBytes(32).toString('hex');
    const rotRes = await request(h.app)
      .post('/api/v1/integrations/vault/rotate-key')
      .set('Authorization', `Bearer ${h.token}`)
      .send({ newKeyHex, newKeyVersion: 'k2' });
    expect(rotRes.status).toBe(200);
    expect(rotRes.body.rotatedCount).toBe(2);
    expect(rotRes.body.failedIds).toHaveLength(0);

    const rotatedRow = await h.repo.getIntegrationCredentialWithSecret(h.userId, 'github_skills_token');
    expect(rotatedRow?.encryptedPayload.startsWith('v2:k2:')).toBe(true);
    const dec = decryptSecretWithKeyring(rotatedRow!.encryptedPayload, newKeyHex, new Map([['k2', newKeyHex]]));
    expect(JSON.parse(dec.plaintext).apiKey).toBe('ghp_ExpiredToken_1234567890');

    // Direct CredentialVaultService smoke check
    const vaultCheck = new CredentialVaultService({ config: h.config, repo: h.repo, logger: h.logger, fetchImpl });
    expect(vaultCheck).toBeTruthy();
  });

  it('enforces ₹0 automatic failover, rejects PAID/UNKNOWN policy entries, pauses safely without fallback, and reports dependency map', async () => {
    const h = await setupHarness({
      fetchImpl: async (url) => {
        if (String(url).includes('api.github.com/rate_limit')) return jsonResp(200, {}, { 'x-ratelimit-remaining': '500' });
        return jsonResp(200, {});
      },
      envOverrides: { AI_EXTERNAL_PROVIDERS_VERIFIED: 'true' }
    });

    // Reject PAID & UNKNOWN in selection policy
    const badPolicy = await request(h.app)
      .put('/api/v1/integrations/selection/voice_generation')
      .set('Authorization', `Bearer ${h.token}`)
      .send({
        primaryProviderId: 'commercial_paid_tts',
        automaticFailover: true
      });
    expect(badPolicy.status).toBe(403);

    // Store two approved free AI providers
    await request(h.app)
      .post('/api/v1/integrations/vault/openrouter_free')
      .set('Authorization', `Bearer ${h.token}`)
      .send({ apiKey: 'sk-or-v1-primary-free-123456' });
    await request(h.app)
      .post('/api/v1/integrations/vault/gemini_free_tier')
      .set('Authorization', `Bearer ${h.token}`)
      .send({ apiKey: 'AIzaSyMockGeminiFreeKey_123456' });

    const savePolicy = await request(h.app)
      .put('/api/v1/integrations/selection/ai_script_generation')
      .set('Authorization', `Bearer ${h.token}`)
      .send({
        primaryProviderId: 'openrouter_free',
        backupProviders: ['gemini_free_tier'],
        allowedProviders: ['openrouter_free', 'gemini_free_tier'],
        automaticFailover: true,
        privacyRequirement: 'standard_free_tier'
      });
    expect(savePolicy.status).toBe(200);

    // Normal resolution picks primary
    const res1 = await request(h.app)
      .post('/api/v1/integrations/selection/ai_script_generation/resolve')
      .set('Authorization', `Bearer ${h.token}`)
      .send({ reason: 'Initial check' });
    expect(res1.status).toBe(200);
    expect(res1.body.selectedProviderId).toBe('openrouter_free');

    // Primary skipped -> automatic failover to backup free provider
    const res2 = await request(h.app)
      .post('/api/v1/integrations/selection/ai_script_generation/resolve')
      .set('Authorization', `Bearer ${h.token}`)
      .send({ reason: 'Simulated primary outage', forceSkipProviderIds: ['openrouter_free'] });
    expect(res2.status).toBe(200);
    expect(res2.body.selectedProviderId).toBe('gemini_free_tier');
    expect(res2.body.switched).toBe(true);

    // Both skipped -> safely pauses with 409 and null provider
    const res3 = await request(h.app)
      .post('/api/v1/integrations/selection/ai_script_generation/resolve')
      .set('Authorization', `Bearer ${h.token}`)
      .send({ reason: 'Both providers down', forceSkipProviderIds: ['openrouter_free', 'gemini_free_tier'] });
    expect(res3.status).toBe(409);
    expect(res3.body.selectedProviderId).toBeNull();

    // Feature dependency map & pricing audit endpoints
    const deps = await request(h.app)
      .get('/api/v1/integrations/dependencies')
      .set('Authorization', `Bearer ${h.token}`);
    expect(deps.status).toBe(200);
    expect(deps.body.dependencies.length).toBeGreaterThanOrEqual(9);

    const pricing = await request(h.app)
      .get('/api/v1/integrations/pricing')
      .set('Authorization', `Bearer ${h.token}`);
    expect(pricing.status).toBe(200);
    expect(pricing.body.budgetPolicyInr).toBe(0);
    expect(pricing.body.providers.find((p: { id: string }) => p.id === 'commercial_paid_tts').permittedUnderZeroCostPolicy).toBe(false);
  });
});
