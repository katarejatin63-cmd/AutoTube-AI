import type { ChannelRecord } from '@autotube/shared';
import type { AppConfig } from '../config.js';
import type { StorageRepository } from '../db/types.js';
import { decryptSecret, encryptSecret, generateOpaqueToken, hashToken } from '../security/crypto.js';
import type { StructuredLogger } from '../security/logger.js';
import { safeRecordSecurityEvent } from '../security/shield.js';

export const YOUTUBE_REQUIRED_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';

export type FetchLike = typeof fetch;

export interface EncryptedOAuthVault {
  refreshToken: string;
  accessToken?: string;
  accessTokenExpiresAt?: string;
  grantedScopes: string[];
}

export class OAuthServiceError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'OAuthServiceError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
}

interface YoutubeChannelsListResponse {
  items?: Array<{
    id?: string;
    snippet?: {
      title?: string;
      customUrl?: string;
      thumbnails?: {
        default?: { url?: string };
        medium?: { url?: string };
      };
    };
    statistics?: {
      subscriberCount?: string;
    };
  }>;
  error?: {
    code?: number;
    message?: string;
  };
}

function getUtcDayStartIso(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
}

export class GoogleYouTubeService {
  private readonly config: AppConfig;
  private readonly repo: StorageRepository;
  private readonly logger: StructuredLogger;
  private readonly fetchImpl: FetchLike;

  constructor(
    config: AppConfig,
    repo: StorageRepository,
    logger: StructuredLogger,
    fetchImpl: FetchLike = fetch
  ) {
    this.config = config;
    this.repo = repo;
    this.logger = logger;
    this.fetchImpl = fetchImpl;
  }

  getConfigStatus(): {
    configured: boolean;
    redirectUri: string | null;
    requiredScopes: string[];
    testingMode: boolean;
  } {
    const { clientId, clientSecret, redirectUri, testingMode } = this.config.googleOAuth;
    return {
      configured: Boolean(clientId && clientSecret && redirectUri),
      redirectUri,
      requiredScopes: [YOUTUBE_REQUIRED_SCOPE],
      testingMode
    };
  }

  private requireOAuthConfig(): { clientId: string; clientSecret: string; redirectUri: string } {
    const { clientId, clientSecret, redirectUri } = this.config.googleOAuth;
    if (!clientId || !clientSecret || !redirectUri) {
      throw new OAuthServiceError(
        503,
        'OAUTH_NOT_CONFIGURED',
        'Google OAuth requires GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REDIRECT_URI on the server'
      );
    }
    return { clientId, clientSecret, redirectUri };
  }

  async getQuotaSummary(): Promise<{
    provider: string;
    dailyUnitsUsed: number;
    dailyUnitsLimit: number;
  }> {
    const dailyUnitsUsed = await this.repo.getDailyApiQuotaUsed(
      'youtube_data_api_v3',
      getUtcDayStartIso()
    );
    return {
      provider: 'youtube_data_api_v3',
      dailyUnitsUsed,
      dailyUnitsLimit: this.config.youtubeDailyQuotaLimit
    };
  }

  private async assertQuotaAvailable(unitsNeeded: number): Promise<void> {
    const used = await this.repo.getDailyApiQuotaUsed('youtube_data_api_v3', getUtcDayStartIso());
    if (used + unitsNeeded > this.config.youtubeDailyQuotaLimit) {
      throw new OAuthServiceError(
        429,
        'YOUTUBE_QUOTA_GUARD_REACHED',
        `YouTube Data API daily safety limit reached (${used}/${this.config.youtubeDailyQuotaLimit} units)`
      );
    }
  }

  async startAuthorization(
    userId: string,
    channelProfileId: string,
    forceConsent = false
  ): Promise<{ authorizationUrl: string; expiresAt: string }> {
    const { clientId, redirectUri } = this.requireOAuthConfig();
    const channel = await this.repo.getChannelById(userId, channelProfileId);
    if (!channel) {
      throw new OAuthServiceError(404, 'NOT_FOUND', 'Channel profile not found');
    }

    const rawState = generateOpaqueToken();
    const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
    await this.repo.createOAuthState({
      stateHash: hashToken(rawState),
      userId,
      channelProfileId,
      requestedScopes: [YOUTUBE_REQUIRED_SCOPE],
      expiresAt
    });
    await this.repo.setChannelOAuthPending(userId, channelProfileId);

    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', YOUTUBE_REQUIRED_SCOPE);
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('include_granted_scopes', 'true');
    url.searchParams.set('state', rawState);

    // Avoid forcing repeated consent unless explicitly requested or refresh token is absent/invalid
    if (forceConsent || channel.refreshTokenStatus !== 'valid') {
      url.searchParams.set('prompt', 'consent');
    }

    await safeRecordSecurityEvent(this.repo, this.logger, {
      eventType: 'YOUTUBE_OAUTH_STARTED',
      severity: 'info',
      source: 'google_oauth',
      ipAddress: null,
      details: { userId, channelProfileId }
    });

    return { authorizationUrl: url.toString(), expiresAt };
  }

  async handleCallback(params: {
    state?: string;
    code?: string;
    error?: string;
    ipAddress?: string | null;
  }): Promise<{ channel: ChannelRecord }> {
    if (!params.state || params.state.trim().length < 16) {
      await safeRecordSecurityEvent(this.repo, this.logger, {
        eventType: 'OAUTH_INVALID_STATE',
        severity: 'high',
        source: 'google_oauth_callback',
        ipAddress: params.ipAddress ?? null,
        details: { reason: 'missing_or_short_state' }
      });
      throw new OAuthServiceError(400, 'INVALID_OAUTH_STATE', 'Missing or invalid OAuth state parameter');
    }

    const consumed = await this.repo.consumeValidOAuthState(
      hashToken(params.state.trim()),
      new Date().toISOString()
    );
    if (!consumed) {
      await safeRecordSecurityEvent(this.repo, this.logger, {
        eventType: 'OAUTH_INVALID_OR_REPLAYED_STATE',
        severity: 'high',
        source: 'google_oauth_callback',
        ipAddress: params.ipAddress ?? null,
        details: { reason: 'state_not_found_expired_or_replayed' }
      });
      throw new OAuthServiceError(
        400,
        'INVALID_OAUTH_STATE',
        'OAuth state is invalid, expired, or already used'
      );
    }

    const { userId, channelProfileId } = consumed;

    if (params.error) {
      const status = params.error === 'access_denied' ? 'PERMISSION_DENIED' : 'ERROR';
      await this.repo.updateChannelOAuthState(userId, channelProfileId, {
        connectionStatus: status,
        oauthErrorMessage: `Google authorization returned error: ${params.error}`
      });
      await safeRecordSecurityEvent(this.repo, this.logger, {
        eventType: 'OAUTH_CALLBACK_DENIED',
        severity: 'medium',
        source: 'google_oauth_callback',
        ipAddress: params.ipAddress ?? null,
        details: { channelProfileId, oauthError: params.error }
      });
      throw new OAuthServiceError(403, 'OAUTH_PERMISSION_DENIED', `Authorization failed: ${params.error}`);
    }

    if (!params.code || params.code.trim().length === 0) {
      await this.repo.updateChannelOAuthState(userId, channelProfileId, {
        connectionStatus: 'ERROR',
        oauthErrorMessage: 'Missing authorization code in Google callback'
      });
      throw new OAuthServiceError(400, 'MISSING_AUTHORIZATION_CODE', 'Missing authorization code');
    }

    const { clientId, clientSecret, redirectUri } = this.requireOAuthConfig();

    let tokenRes: Response;
    try {
      tokenRes = await this.fetchImpl('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code: params.code.trim(),
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code'
        })
      });
    } catch {
      await this.repo.updateChannelOAuthState(userId, channelProfileId, {
        connectionStatus: 'PROVIDER_UNAVAILABLE',
        oauthErrorMessage: 'Google OAuth token endpoint unreachable'
      });
      throw new OAuthServiceError(503, 'PROVIDER_UNAVAILABLE', 'Unable to reach Google OAuth token endpoint');
    }

    const tokenJson = (await tokenRes.json().catch(() => ({}))) as GoogleTokenResponse;
    if (!tokenRes.ok || !tokenJson.access_token) {
      const errorCode = tokenJson.error ?? `http_${tokenRes.status}`;
      await this.repo.updateChannelOAuthState(userId, channelProfileId, {
        connectionStatus: errorCode === 'invalid_client' ? 'ERROR' : 'REAUTHORIZATION_REQUIRED',
        oauthErrorMessage: `Google token exchange failed (${errorCode})`
      });
      await safeRecordSecurityEvent(this.repo, this.logger, {
        eventType: 'OAUTH_TOKEN_EXCHANGE_FAILED',
        severity: 'high',
        source: 'google_oauth_callback',
        ipAddress: params.ipAddress ?? null,
        details: { channelProfileId, errorCode }
      });
      throw new OAuthServiceError(502, 'TOKEN_EXCHANGE_FAILED', `Google token exchange failed (${errorCode})`);
    }

    const grantedScopes = (tokenJson.scope ?? '').split(/\s+/).filter(Boolean);
    if (!grantedScopes.includes(YOUTUBE_REQUIRED_SCOPE)) {
      await this.revokeRawTokenQuietly(tokenJson.refresh_token ?? tokenJson.access_token);
      await this.repo.updateChannelOAuthState(userId, channelProfileId, {
        connectionStatus: 'PERMISSION_DENIED',
        oauthErrorMessage: `Required scope ${YOUTUBE_REQUIRED_SCOPE} was not granted`
      });
      await safeRecordSecurityEvent(this.repo, this.logger, {
        eventType: 'OAUTH_MISSING_REQUIRED_SCOPE',
        severity: 'medium',
        source: 'google_oauth_callback',
        ipAddress: params.ipAddress ?? null,
        details: { channelProfileId, grantedScopes }
      });
      throw new OAuthServiceError(403, 'MISSING_REQUIRED_SCOPE', 'Required YouTube read-only scope was not granted');
    }

    // Check refresh token (preserve existing encrypted refresh token if user re-consented without prompt=consent)
    let refreshToken = tokenJson.refresh_token;
    if (!refreshToken) {
      const secretRow = await this.repo.getChannelWithSecrets(userId, channelProfileId);
      if (secretRow?.oauthTokensEncrypted) {
        try {
          const existingVault = JSON.parse(
            decryptSecret(secretRow.oauthTokensEncrypted, this.config.tokenEncryptionKey)
          ) as EncryptedOAuthVault;
          refreshToken = existingVault.refreshToken;
        } catch {
          refreshToken = undefined;
        }
      }
    }

    if (!refreshToken) {
      await this.revokeRawTokenQuietly(tokenJson.access_token);
      await this.repo.updateChannelOAuthState(userId, channelProfileId, {
        connectionStatus: 'REAUTHORIZATION_REQUIRED',
        refreshTokenStatus: 'missing',
        oauthErrorMessage: 'Google did not issue a refresh token; reauthorization with consent prompt is required'
      });
      throw new OAuthServiceError(
        400,
        'MISSING_REFRESH_TOKEN',
        'No offline refresh token returned by Google; reconnect with consent prompt'
      );
    }

    const identity = await this.fetchAuthoritativeYoutubeChannel(tokenJson.access_token, channelProfileId);
    const accessTokenExpiresAt = new Date(
      Date.now() + (tokenJson.expires_in ?? 3600) * 1000
    ).toISOString();

    const encryptedVault = encryptSecret(
      JSON.stringify({
        refreshToken,
        accessToken: tokenJson.access_token,
        accessTokenExpiresAt,
        grantedScopes
      } satisfies EncryptedOAuthVault),
      this.config.tokenEncryptionKey
    );

    const saved = await this.repo.saveVerifiedYoutubeConnection({
      userId,
      channelProfileId,
      youtubeChannelId: identity.youtubeChannelId,
      verifiedTitle: identity.title,
      verifiedHandle: identity.handle,
      verifiedThumbnailUrl: identity.thumbnailUrl,
      verifiedSubscriberCount: identity.subscriberCount,
      grantedScopes,
      oauthTokensEncrypted: encryptedVault,
      accessTokenExpiresAt,
      refreshTokenStatus: 'valid',
      lastVerifiedAt: new Date().toISOString()
    });

    await safeRecordSecurityEvent(this.repo, this.logger, {
      eventType: 'YOUTUBE_CHANNEL_CONNECTED',
      severity: 'info',
      source: 'google_oauth_callback',
      ipAddress: params.ipAddress ?? null,
      details: { userId, channelProfileId, youtubeChannelId: identity.youtubeChannelId }
    });

    return { channel: saved };
  }

  async verifyChannelConnection(
    userId: string,
    channelProfileId: string,
    options?: { forceRefresh?: boolean }
  ): Promise<{ channel: ChannelRecord; refreshedToken: boolean }> {
    const row = await this.repo.getChannelWithSecrets(userId, channelProfileId);
    if (!row) {
      throw new OAuthServiceError(404, 'NOT_FOUND', 'Channel profile not found');
    }
    if (!row.oauthTokensEncrypted) {
      throw new OAuthServiceError(
        409,
        'CHANNEL_NOT_CONNECTED',
        'Channel has no stored OAuth credentials; connect YouTube account first'
      );
    }

    let vault: EncryptedOAuthVault;
    try {
      vault = JSON.parse(
        decryptSecret(row.oauthTokensEncrypted, this.config.tokenEncryptionKey)
      ) as EncryptedOAuthVault;
    } catch {
      const updated = await this.repo.updateChannelOAuthState(userId, channelProfileId, {
        connectionStatus: 'REAUTHORIZATION_REQUIRED',
        refreshTokenStatus: 'missing',
        oauthTokensEncrypted: null,
        oauthErrorMessage: 'Stored OAuth vault could not be decrypted with active key'
      });
      return { channel: updated ?? row.channel, refreshedToken: false };
    }

    const nowMs = Date.now();
    const expMs = vault.accessTokenExpiresAt ? Date.parse(vault.accessTokenExpiresAt) : 0;
    const needsRefresh =
      Boolean(options?.forceRefresh) || !vault.accessToken || !Number.isFinite(expMs) || expMs - nowMs <= 60_000;

    let accessToken = vault.accessToken;
    let accessTokenExpiresAt = vault.accessTokenExpiresAt ?? null;
    let refreshedToken = false;

    if (needsRefresh) {
      const refreshed = await this.refreshAccessToken(userId, channelProfileId, vault);
      accessToken = refreshed.accessToken;
      accessTokenExpiresAt = refreshed.accessTokenExpiresAt;
      vault = refreshed.updatedVault;
      refreshedToken = true;
    }

    if (!accessToken) {
      throw new OAuthServiceError(401, 'TOKEN_REFRESH_REQUIRED', 'Unable to obtain valid access token');
    }

    try {
      const identity = await this.fetchAuthoritativeYoutubeChannel(accessToken, channelProfileId);
      const encryptedVault = encryptSecret(JSON.stringify(vault), this.config.tokenEncryptionKey);
      const updated = await this.repo.saveVerifiedYoutubeConnection({
        userId,
        channelProfileId,
        youtubeChannelId: identity.youtubeChannelId,
        verifiedTitle: identity.title,
        verifiedHandle: identity.handle,
        verifiedThumbnailUrl: identity.thumbnailUrl,
        verifiedSubscriberCount: identity.subscriberCount,
        grantedScopes: vault.grantedScopes,
        oauthTokensEncrypted: encryptedVault,
        accessTokenExpiresAt,
        refreshTokenStatus: 'valid',
        lastVerifiedAt: new Date().toISOString()
      });
      return { channel: updated, refreshedToken };
    } catch (err) {
      if (err instanceof OAuthServiceError && err.code === 'YOUTUBE_UNAUTHORIZED' && !refreshedToken) {
        // Access token was rejected remotely before expiry -> mark TOKEN_REFRESH_REQUIRED then refresh once
        await this.repo.updateChannelOAuthState(userId, channelProfileId, {
          connectionStatus: 'TOKEN_REFRESH_REQUIRED',
          oauthErrorMessage: 'Access token rejected; attempting refresh'
        });
        return this.verifyChannelConnection(userId, channelProfileId, { forceRefresh: true });
      }
      throw err;
    }
  }

  private async refreshAccessToken(
    userId: string,
    channelProfileId: string,
    vault: EncryptedOAuthVault
  ): Promise<{
    accessToken: string;
    accessTokenExpiresAt: string;
    updatedVault: EncryptedOAuthVault;
  }> {
    const { clientId, clientSecret } = this.requireOAuthConfig();

    let res: Response;
    try {
      res = await this.fetchImpl('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          refresh_token: vault.refreshToken,
          grant_type: 'refresh_token'
        })
      });
    } catch {
      await this.repo.updateChannelOAuthState(userId, channelProfileId, {
        connectionStatus: 'PROVIDER_UNAVAILABLE',
        oauthErrorMessage: 'Google OAuth refresh endpoint unreachable'
      });
      throw new OAuthServiceError(503, 'PROVIDER_UNAVAILABLE', 'Google OAuth refresh endpoint unreachable');
    }

    const body = (await res.json().catch(() => ({}))) as GoogleTokenResponse;
    if (!res.ok || !body.access_token) {
      const errorCode = body.error ?? `http_${res.status}`;
      if (errorCode === 'invalid_grant') {
        await this.repo.updateChannelOAuthState(userId, channelProfileId, {
          connectionStatus: 'REAUTHORIZATION_REQUIRED',
          refreshTokenStatus: 'revoked',
          oauthTokensEncrypted: null,
          accessTokenExpiresAt: null,
          revokedAt: new Date().toISOString(),
          oauthErrorMessage:
            'Google refresh token expired or revoked (note: Testing-mode OAuth tokens expire after 7 days)'
        });
        await safeRecordSecurityEvent(this.repo, this.logger, {
          eventType: 'OAUTH_REFRESH_INVALID_GRANT',
          severity: 'high',
          source: 'google_oauth_refresh',
          ipAddress: null,
          details: { channelProfileId }
        });
        throw new OAuthServiceError(
          401,
          'REAUTHORIZATION_REQUIRED',
          'Google refresh token expired or was revoked; reauthorization required'
        );
      }

      const isTransient = res.status >= 500;
      await this.repo.updateChannelOAuthState(userId, channelProfileId, {
        connectionStatus: isTransient ? 'PROVIDER_UNAVAILABLE' : 'TOKEN_REFRESH_REQUIRED',
        refreshTokenStatus: isTransient ? 'valid' : 'expired',
        oauthErrorMessage: `Google refresh failed (${errorCode})`
      });
      throw new OAuthServiceError(
        isTransient ? 503 : 401,
        isTransient ? 'PROVIDER_UNAVAILABLE' : 'TOKEN_REFRESH_FAILED',
        `Google refresh failed (${errorCode})`
      );
    }

    const grantedScopes = body.scope ? body.scope.split(/\s+/).filter(Boolean) : vault.grantedScopes;
    const accessTokenExpiresAt = new Date(Date.now() + (body.expires_in ?? 3600) * 1000).toISOString();
    const updatedVault: EncryptedOAuthVault = {
      refreshToken: body.refresh_token ?? vault.refreshToken,
      accessToken: body.access_token,
      accessTokenExpiresAt,
      grantedScopes
    };

    const encrypted = encryptSecret(JSON.stringify(updatedVault), this.config.tokenEncryptionKey);
    await this.repo.updateChannelOAuthState(userId, channelProfileId, {
      connectionStatus: 'CONNECTED',
      refreshTokenStatus: 'valid',
      oauthTokensEncrypted: encrypted,
      accessTokenExpiresAt,
      oauthErrorMessage: null
    });

    return {
      accessToken: body.access_token,
      accessTokenExpiresAt,
      updatedVault
    };
  }

  private async fetchAuthoritativeYoutubeChannel(
    accessToken: string,
    channelProfileId: string
  ): Promise<{
    youtubeChannelId: string;
    title: string;
    handle: string | null;
    thumbnailUrl: string | null;
    subscriberCount: number | null;
  }> {
    await this.assertQuotaAvailable(1);

    let res: Response;
    try {
      res = await this.fetchImpl(
        'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,status&mine=true',
        {
          headers: { Authorization: `Bearer ${accessToken}` }
        }
      );
    } catch {
      await this.repo.recordApiQuotaUsage({
        provider: 'youtube_data_api_v3',
        operation: 'channels.list',
        units: 1,
        channelProfileId,
        httpStatus: 0
      });
      throw new OAuthServiceError(503, 'PROVIDER_UNAVAILABLE', 'YouTube Data API v3 unreachable');
    }

    await this.repo.recordApiQuotaUsage({
      provider: 'youtube_data_api_v3',
      operation: 'channels.list',
      units: 1,
      channelProfileId,
      httpStatus: res.status
    });

    const data = (await res.json().catch(() => ({}))) as YoutubeChannelsListResponse;
    if (res.status === 401) {
      throw new OAuthServiceError(401, 'YOUTUBE_UNAUTHORIZED', 'YouTube Data API rejected access token');
    }
    if (res.status === 403) {
      throw new OAuthServiceError(
        403,
        'PERMISSION_DENIED',
        data.error?.message ?? 'YouTube Data API denied access (check scope or quota)'
      );
    }
    if (!res.ok) {
      throw new OAuthServiceError(
        res.status >= 500 ? 503 : 502,
        res.status >= 500 ? 'PROVIDER_UNAVAILABLE' : 'YOUTUBE_API_ERROR',
        data.error?.message ?? `YouTube Data API failed (${res.status})`
      );
    }

    const first = data.items?.[0];
    if (!first?.id) {
      throw new OAuthServiceError(
        404,
        'NO_YOUTUBE_CHANNEL_FOUND',
        'Google account has no YouTube channel returned by channels.list?mine=true'
      );
    }

    return {
      youtubeChannelId: first.id,
      title: first.snippet?.title ?? first.id,
      handle: first.snippet?.customUrl ?? null,
      thumbnailUrl: first.snippet?.thumbnails?.medium?.url ?? first.snippet?.thumbnails?.default?.url ?? null,
      subscriberCount: first.statistics?.subscriberCount
        ? Number.parseInt(first.statistics.subscriberCount, 10)
        : null
    };
  }

  private async revokeRawTokenQuietly(token: string): Promise<boolean> {
    try {
      const res = await this.fetchImpl('https://oauth2.googleapis.com/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token })
      });
      return res.ok || res.status === 400;
    } catch {
      return false;
    }
  }

  async disconnectChannel(
    userId: string,
    channelProfileId: string
  ): Promise<{ channel: ChannelRecord; remoteRevoked: boolean }> {
    const secretRow = await this.repo.getChannelWithSecrets(userId, channelProfileId);
    if (!secretRow) {
      throw new OAuthServiceError(404, 'NOT_FOUND', 'Channel profile not found');
    }

    let remoteRevoked = false;
    if (secretRow.oauthTokensEncrypted) {
      try {
        const vault = JSON.parse(
          decryptSecret(secretRow.oauthTokensEncrypted, this.config.tokenEncryptionKey)
        ) as EncryptedOAuthVault;
        remoteRevoked = await this.revokeRawTokenQuietly(vault.refreshToken || vault.accessToken || '');
      } catch {
        remoteRevoked = false;
      }
    }

    const disconnected = await this.repo.disconnectYoutubeChannel(
      userId,
      channelProfileId,
      new Date().toISOString()
    );
    if (!disconnected) {
      throw new OAuthServiceError(404, 'NOT_FOUND', 'Channel profile not found');
    }

    await safeRecordSecurityEvent(this.repo, this.logger, {
      eventType: 'YOUTUBE_CHANNEL_DISCONNECTED',
      severity: 'info',
      source: 'google_oauth_disconnect',
      ipAddress: null,
      details: { userId, channelProfileId, remoteRevoked }
    });

    return { channel: disconnected, remoteRevoked };
  }
}
