import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createStorageRepository } from './db/factory.js';
import { YOUTUBE_REQUIRED_SCOPE, type FetchLike } from './integrations/googleYouTubeService.js';
import { decryptSecret } from './security/crypto.js';
import { StructuredLogger } from './security/logger.js';

function makeOAuthTestConfig(overrides: Partial<NodeJS.ProcessEnv> = {}) {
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
    GOOGLE_OAUTH_TESTING_MODE: 'true',
    ...overrides
  });
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

async function setupOwnerAndChannel(fetchImpl?: FetchLike, envOverrides: Partial<NodeJS.ProcessEnv> = {}) {
  const logLines: string[] = [];
  const logger = new StructuredLogger((line) => logLines.push(line));
  const config = makeOAuthTestConfig(envOverrides);
  const repo = createStorageRepository({ driver: 'sqlite', nodeEnv: 'test', sqlitePath: ':memory:' });
  await repo.initialize();
  const app = createApp({ config, repo, logger, fetchImpl });

  const boot = await request(app)
    .post('/api/v1/auth/bootstrap')
    .set('X-Bootstrap-Token', config.bootstrapSecret)
    .send({ email: 'owner@autotube.local', password: 'StrongPassword#2026' });
  const token = boot.body.token as string;

  const chRes = await request(app)
    .post('/api/v1/channels')
    .set('Authorization', `Bearer ${token}`)
    .send({
      channelName: 'Vigyan Cosmos Hindi',
      channelUrl: 'https://youtube.com/@user-entered-unverified',
      niche: 'Science and Physics',
      targetAudience: 'Students',
      language: 'Hindi',
      publishingMode: 'approval'
    });
  const channelId = chRes.body.channel.id as string;

  return { app, repo, config, token, channelId, logLines };
}

describe('Phase 2: Google OAuth 2.0 & YouTube Channel Integration (Mocked Google Provider)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('reports REQUIRES AUTHORIZATION / unconfigured honestly when Google OAuth env vars are absent', async () => {
    const { app, repo, token, channelId } = await setupOwnerAndChannel(undefined, {
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
      GOOGLE_REDIRECT_URI: ''
    });
    cleanups.push(() => repo.close());

    const cfgRes = await request(app)
      .get('/api/v1/youtube/oauth/config-status')
      .set('Authorization', `Bearer ${token}`);
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body.configured).toBe(false);

    const startRes = await request(app)
      .post('/api/v1/youtube/oauth/start')
      .set('Authorization', `Bearer ${token}`)
      .send({ channelProfileId: channelId });
    expect(startRes.status).toBe(503);
    expect(startRes.body.error).toBe('OAUTH_NOT_CONFIGURED');
  });

  it('completes OAuth flow, verifies authoritative YouTube channel ID, encrypts vault, redacts secrets, and prevents state replay', async () => {
    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url === 'https://oauth2.googleapis.com/token') {
        return jsonResponse(200, {
          access_token: 'ya29.mock_access_token_value',
          expires_in: 3600,
          refresh_token: '1//mock_refresh_token_secret',
          scope: YOUTUBE_REQUIRED_SCOPE,
          token_type: 'Bearer'
        });
      }
      if (url.startsWith('https://www.googleapis.com/youtube/v3/channels')) {
        return jsonResponse(200, {
          items: [
            {
              id: 'UC_AUTHORITATIVE_9988',
              snippet: {
                title: 'Vigyan Cosmos Official',
                customUrl: '@vignyancosmos',
                thumbnails: { medium: { url: 'https://yt3.ggpht.com/demo.jpg' } }
              },
              statistics: { subscriberCount: '12400' }
            }
          ]
        });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    };

    const { app, repo, config, token, channelId, logLines } = await setupOwnerAndChannel(mockFetch);
    cleanups.push(() => repo.close());

    const startRes = await request(app)
      .post('/api/v1/youtube/oauth/start')
      .set('Authorization', `Bearer ${token}`)
      .send({ channelProfileId: channelId });
    expect(startRes.status).toBe(200);

    const authUrl = new URL(startRes.body.authorizationUrl as string);
    expect(authUrl.origin).toBe('https://accounts.google.com');
    expect(authUrl.searchParams.get('access_type')).toBe('offline');
    expect(authUrl.searchParams.get('scope')).toBe(YOUTUBE_REQUIRED_SCOPE);
    expect(startRes.body.authorizationUrl).not.toContain('mock-google-client-secret-top-secret');

    const state = authUrl.searchParams.get('state')!;
    expect(state.length).toBeGreaterThanOrEqual(32);

    // Channel should now be AUTHORIZATION_PENDING
    const pendingRes = await request(app)
      .get(`/api/v1/channels/${channelId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(pendingRes.body.channel.connectionStatus).toBe('AUTHORIZATION_PENDING');

    // Simulate Google callback redirect
    const cbRes = await request(app).get(
      `/api/v1/youtube/oauth/callback?code=${encodeURIComponent('4/mock_auth_code_xyz123')}&state=${encodeURIComponent(state)}`
    );
    expect(cbRes.status).toBe(200);
    expect(cbRes.text).toContain('UC_AUTHORITATIVE_9988');
    expect(cbRes.text).not.toContain('1//mock_refresh_token_secret');
    expect(cbRes.text).not.toContain('ya29.mock_access_token_value');

    // Replayed callback with same state MUST fail
    const replayRes = await request(app).get(
      `/api/v1/youtube/oauth/callback?code=4/mock_auth_code_xyz123&state=${encodeURIComponent(state)}`
    );
    expect(replayRes.status).toBe(400);

    // Channel record returned to desktop must have authoritative ID & zero raw tokens
    const chGet = await request(app)
      .get(`/api/v1/channels/${channelId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(chGet.status).toBe(200);
    expect(chGet.body.channel.connectionStatus).toBe('CONNECTED');
    expect(chGet.body.channel.channelId).toBe('UC_AUTHORITATIVE_9988');
    expect(chGet.body.channel.verifiedChannelTitle).toBe('Vigyan Cosmos Official');
    expect(chGet.body.channel.refreshTokenStatus).toBe('valid');
    expect(JSON.stringify(chGet.body)).not.toContain('1//mock_refresh_token_secret');
    expect(JSON.stringify(chGet.body)).not.toContain('ya29.mock_access_token_value');

    // Verify encrypted vault in DB
    const secretRow = await repo.getChannelWithSecrets(chGet.body.channel.userId, channelId);
    expect(secretRow?.oauthTokensEncrypted).toBeTruthy();
    expect(secretRow?.oauthTokensEncrypted).not.toContain('1//mock_refresh_token_secret');
    const decrypted = JSON.parse(
      decryptSecret(secretRow!.oauthTokensEncrypted!, config.tokenEncryptionKey)
    ) as { refreshToken: string; accessToken: string };
    expect(decrypted.refreshToken).toBe('1//mock_refresh_token_secret');

    // Quota incremented by 1 unit
    const cfgRes = await request(app)
      .get('/api/v1/youtube/oauth/config-status')
      .set('Authorization', `Bearer ${token}`);
    expect(cfgRes.body.quota.dailyUnitsUsed).toBe(1);

    // Logs must never contain client secret, access token, refresh token, or auth code
    const allLogs = logLines.join('\n');
    expect(allLogs).not.toContain('mock-google-client-secret-top-secret');
    expect(allLogs).not.toContain('1//mock_refresh_token_secret');
    expect(allLogs).not.toContain('ya29.mock_access_token_value');
    expect(allLogs).not.toContain('4/mock_auth_code_xyz123');
  });

  it('rejects invalid OAuth state, missing code, access_denied, invalid client, missing scope, and missing refresh token', async () => {
    let tokenBehavior: 'invalid_client' | 'missing_scope' | 'missing_refresh' = 'invalid_client';
    let revokedTokens: string[] = [];

    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      if (url === 'https://oauth2.googleapis.com/revoke') {
        revokedTokens.push(String(init?.body ?? ''));
        return jsonResponse(200, {});
      }
      if (url === 'https://oauth2.googleapis.com/token') {
        if (tokenBehavior === 'invalid_client') {
          return jsonResponse(401, { error: 'invalid_client' });
        }
        if (tokenBehavior === 'missing_scope') {
          return jsonResponse(200, {
            access_token: 'ya29.insufficient_scope',
            refresh_token: '1//unused',
            scope: 'openid email'
          });
        }
        return jsonResponse(200, {
          access_token: 'ya29.no_refresh_token',
          scope: YOUTUBE_REQUIRED_SCOPE
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const { app, repo, token, channelId } = await setupOwnerAndChannel(mockFetch);
    cleanups.push(() => repo.close());

    // Invalid state
    const badState = await request(app).get('/api/v1/youtube/oauth/callback?code=abc&state=nonexistentstate123456');
    expect(badState.status).toBe(400);

    // Helper to start fresh OAuth state
    const startFresh = async () => {
      const s = await request(app)
        .post('/api/v1/youtube/oauth/start')
        .set('Authorization', `Bearer ${token}`)
        .send({ channelProfileId: channelId });
      return new URL(s.body.authorizationUrl as string).searchParams.get('state')!;
    };

    // Missing authorization code
    const state1 = await startFresh();
    const noCode = await request(app).get(`/api/v1/youtube/oauth/callback?state=${encodeURIComponent(state1)}`);
    expect(noCode.status).toBe(400);

    // Google access_denied -> PERMISSION_DENIED
    const state2 = await startFresh();
    const denied = await request(app).get(
      `/api/v1/youtube/oauth/callback?error=access_denied&state=${encodeURIComponent(state2)}`
    );
    expect(denied.status).toBe(403);
    const chDenied = await request(app).get(`/api/v1/channels/${channelId}`).set('Authorization', `Bearer ${token}`);
    expect(chDenied.body.channel.connectionStatus).toBe('PERMISSION_DENIED');

    // Invalid client credentials
    tokenBehavior = 'invalid_client';
    const state3 = await startFresh();
    const badClient = await request(app).get(
      `/api/v1/youtube/oauth/callback?code=4/code&state=${encodeURIComponent(state3)}`
    );
    expect(badClient.status).toBe(502);
    const chErr = await request(app).get(`/api/v1/channels/${channelId}`).set('Authorization', `Bearer ${token}`);
    expect(chErr.body.channel.connectionStatus).toBe('ERROR');

    // Missing required scope -> revokes token + PERMISSION_DENIED
    tokenBehavior = 'missing_scope';
    const state4 = await startFresh();
    const badScope = await request(app).get(
      `/api/v1/youtube/oauth/callback?code=4/code&state=${encodeURIComponent(state4)}`
    );
    expect(badScope.status).toBe(403);
    expect(revokedTokens.length).toBe(1);

    // Missing refresh token -> revokes access token + REAUTHORIZATION_REQUIRED
    tokenBehavior = 'missing_refresh';
    const state5 = await startFresh();
    const noRefresh = await request(app).get(
      `/api/v1/youtube/oauth/callback?code=4/code&state=${encodeURIComponent(state5)}`
    );
    expect(noRefresh.status).toBe(400);
    const chReauth = await request(app).get(`/api/v1/channels/${channelId}`).set('Authorization', `Bearer ${token}`);
    expect(chReauth.body.channel.connectionStatus).toBe('REAUTHORIZATION_REQUIRED');
  });

  it('refreshes expired access tokens, handles revoked refresh tokens (invalid_grant), and enforces authorized disconnect', async () => {
    let refreshMode: 'succeed' | 'invalid_grant' = 'succeed';
    let revokeCalled = false;

    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      const bodyStr = String(init?.body ?? '');
      if (url === 'https://oauth2.googleapis.com/token') {
        if (bodyStr.includes('grant_type=authorization_code')) {
          return jsonResponse(200, {
            access_token: 'ya29.short_lived_initial',
            expires_in: 10, // expires within < 60s buffer so verify triggers refresh
            refresh_token: '1//refresh_token_alpha',
            scope: YOUTUBE_REQUIRED_SCOPE
          });
        }
        if (bodyStr.includes('grant_type=refresh_token')) {
          if (refreshMode === 'invalid_grant') {
            return jsonResponse(400, { error: 'invalid_grant' });
          }
          return jsonResponse(200, {
            access_token: 'ya29.refreshed_access_token',
            expires_in: 3600,
            scope: YOUTUBE_REQUIRED_SCOPE
          });
        }
      }
      if (url === 'https://oauth2.googleapis.com/revoke') {
        revokeCalled = true;
        return jsonResponse(200, {});
      }
      if (url.startsWith('https://www.googleapis.com/youtube/v3/channels')) {
        return jsonResponse(200, {
          items: [{ id: 'UC_REFRESH_TEST', snippet: { title: 'Physics Lab' } }]
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const { app, repo, token, channelId } = await setupOwnerAndChannel(mockFetch);
    cleanups.push(() => repo.close());

    const startRes = await request(app)
      .post('/api/v1/youtube/oauth/start')
      .set('Authorization', `Bearer ${token}`)
      .send({ channelProfileId: channelId });
    const state = new URL(startRes.body.authorizationUrl as string).searchParams.get('state')!;
    await request(app).get(`/api/v1/youtube/oauth/callback?code=4/code1&state=${encodeURIComponent(state)}`);

    // Verify with expiring access token -> triggers silent refresh
    const verifyRes = await request(app)
      .post(`/api/v1/youtube/channels/${channelId}/verify`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.refreshedToken).toBe(true);
    expect(verifyRes.body.channel.connectionStatus).toBe('CONNECTED');

    // Unauthorized disconnect rejected
    const unauthDisconnect = await request(app).post(`/api/v1/youtube/channels/${channelId}/disconnect`).send({});
    expect(unauthDisconnect.status).toBe(401);

    // Force refresh with revoked refresh token (invalid_grant) -> transitions to REAUTHORIZATION_REQUIRED
    refreshMode = 'invalid_grant';
    const revokedRes = await request(app)
      .post(`/api/v1/youtube/channels/${channelId}/verify`)
      .set('Authorization', `Bearer ${token}`)
      .send({ forceRefresh: true });
    expect(revokedRes.status).toBe(401);
    expect(revokedRes.body.error).toBe('REAUTHORIZATION_REQUIRED');

    const chAfterRevoke = await request(app)
      .get(`/api/v1/channels/${channelId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(chAfterRevoke.body.channel.connectionStatus).toBe('REAUTHORIZATION_REQUIRED');
    expect(chAfterRevoke.body.channel.refreshTokenStatus).toBe('revoked');

    // Reconnect and then cleanly disconnect
    refreshMode = 'succeed';
    const start2 = await request(app)
      .post('/api/v1/youtube/oauth/start')
      .set('Authorization', `Bearer ${token}`)
      .send({ channelProfileId: channelId });
    const state2 = new URL(start2.body.authorizationUrl as string).searchParams.get('state')!;
    await request(app).get(`/api/v1/youtube/oauth/callback?code=4/code2&state=${encodeURIComponent(state2)}`);

    const discRes = await request(app)
      .post(`/api/v1/youtube/channels/${channelId}/disconnect`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(discRes.status).toBe(200);
    expect(discRes.body.remoteRevoked).toBe(true);
    expect(revokeCalled).toBe(true);
    expect(discRes.body.channel.connectionStatus).toBe('DISCONNECTED');
    expect(discRes.body.channel.channelId).toBeNull();
    expect(discRes.body.channel.refreshTokenStatus).toBe('missing');
  });

  it('handles database failure during token persistence honestly without marking CONNECTED', async () => {
    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url === 'https://oauth2.googleapis.com/token') {
        return jsonResponse(200, {
          access_token: 'ya29.ok',
          expires_in: 3600,
          refresh_token: '1//ok_refresh',
          scope: YOUTUBE_REQUIRED_SCOPE
        });
      }
      return jsonResponse(200, {
        items: [{ id: 'UC_DB_FAIL', snippet: { title: 'DB Fail Test' } }]
      });
    };

    const { app, repo, token, channelId } = await setupOwnerAndChannel(mockFetch);
    cleanups.push(() => repo.close());

    const startRes = await request(app)
      .post('/api/v1/youtube/oauth/start')
      .set('Authorization', `Bearer ${token}`)
      .send({ channelProfileId: channelId });
    const state = new URL(startRes.body.authorizationUrl as string).searchParams.get('state')!;

    // Inject DB write failure on saveVerifiedYoutubeConnection
    const origSave = repo.saveVerifiedYoutubeConnection.bind(repo);
    repo.saveVerifiedYoutubeConnection = async () => {
      throw new Error('Simulated Postgres outage during token save');
    };

    const cbRes = await request(app).get(
      `/api/v1/youtube/oauth/callback?code=4/code&state=${encodeURIComponent(state)}`
    );
    expect(cbRes.status).toBe(503);

    repo.saveVerifiedYoutubeConnection = origSave;
    const ch = await request(app).get(`/api/v1/channels/${channelId}`).set('Authorization', `Bearer ${token}`);
    expect(ch.body.channel.connectionStatus).not.toBe('CONNECTED');
  });
});
