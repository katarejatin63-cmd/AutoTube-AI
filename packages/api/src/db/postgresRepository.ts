import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import {
  assertValidMediaJobTransition,
  assertValidTaskTransition,
  assertValidUploadJobTransition,
  AutopilotPolicySchema,
  redactSensitiveData,
  redactString,
  type ActiveSessionSummary,
  type AiProviderStateRecord,
  type AiUsageRecord,
  type AnalyticsDataFreshness,
  type AnalyticsInsightRecord,
  type AnalyticsMetricHistoryRecord,
  type AnalyticsReportRecord,
  type AnalyticsSyncJobRecord,
  type AnalyticsSyncState,
  type AnalyticsVerificationStatus,
  type AudioNormalizationMetadata,
  type AutopilotPolicy,
  type ChannelAnalyticsSnapshotRecord,
  type ChannelConfigInput,
  type ChannelConfigUpdate,
  type ChannelMemoryRecord,
  type ChannelRecord,
  type ClaimVerificationRecord,
  type ClaimVerificationStatus,
  type ConnectionStatus,
  type ConsentAcceptanceInput,
  type CredentialAccessAuditRecord,
  type ContentCandidateRecord,
  type ContentCandidateStatus,
  type CreateChannelMemorySchema,
  type CreateTaskInput,
  type CredentialHistoryRecord,
  type DashboardOverviewResponse,
  type DataDeletionCategory,
  type FfprobeQaReport,
  type GenerationHistoryRecord,
  type IntegrationCategory,
  type IntegrationConnectionState,
  type IntegrationPricingClassification,
  type IntegrationSecretKind,
  type MediaAssetOrigin,
  type MediaAssetRecord,
  type MediaAssetType,
  type MediaGenerationHistoryRecord,
  type MediaJobRecord,
  type MediaJobState,
  type MediaJobStateHistoryEntry,
  type MediaJobType,
  type MediaValidationReport,
  type MemoryCategory,
  type MemoryConfirmationStatus,
  type NetworkProtectionPolicyInput,
  type NetworkProtectionPolicyRecord,
  type PrivacyInventorySummary,
  type ProviderSelectionPolicyInput,
  type ProviderSelectionPolicyRecord,
  type ProviderSwitchEventRecord,
  type PublicationScheduleState,
  type RefreshTokenStatus,
  type RenderFormat,
  type RenderJobRecord,
  type RenderManifest,
  type RenderOutputOrigin,
  type RenderProfileName,
  type RenderResourceUsage,
  type ResearchSessionRecord,
  type ResearchSourceRecord,
  type ResearchSourceType,
  type RetentionPoint,
  type ScriptSection,
  type ScriptVersionRecord,
  type SecurityEventRecord,
  type SecurityEmergencyStateRecord,
  type SecurityThreatAlertRecord,
  type SkillCategory,
  type SkillChangeEntry,
  type SkillDependencyRecord,
  type SkillExecutionMode,
  type SkillExecutionRecord,
  type SkillInspectionReport,
  type SkillManifestData,
  type SkillRecord,
  type SkillSecurityStatus,
  type StorageAssetCategory,
  type StoredCredentialSummary,
  type StoryboardRecord,
  type StoryboardScene,
  type SubtitleFormat,
  type TaskEventRecord,
  type TaskRecord,
  type TaskState,
  type ThreatSeverity,
  type TopicIdeaRecord,
  type TopicIdeaStatus,
  type UploadJobState,
  type UserConsentRecord,
  type UserSummary,
  type VideoAnalyticsRecord,
  type VideoFormat,
  type VideoProjectRecord,
  type WorkerHeartbeatInput,
  type WorkerHeartbeatRecord,
  type YoutubeMetadataInput,
  type YoutubePublicationScheduleRecord,
  type YoutubeUploadAttemptRecord,
  type YoutubeUploadEventRecord,
  type YoutubeUploadJobRecord
} from '@autotube/shared';
import type { z } from 'zod';
import {
  buildChannelConfigPayload,
  computeUploadApprovalSnapshotHash,
  mapAiProviderStateRow,
  mapUserConsentRow,
  mapAiUsageRow,
  mapChannelMemoryRow,
  mapChannelRow,
  mapClaimVerificationRow,
  mapContentCandidateRow,
  mapGenerationHistoryRow,
  mapMediaAssetRow,
  mapMediaGenerationHistoryRow,
  mapMediaJobRow,
  mapRenderJobRow,
  mapResearchSessionRow,
  mapResearchSourceRow,
  mapScriptVersionRow,
  mapSecurityEventRow,
  mapSkillExecutionRow,
  mapSkillRow,
  mapStorageObjectRow,
  mapStoryboardRow,
  mapTaskEventRow,
  mapTaskRow,
  mapTopicIdeaRow,
  mapUserSummary,
  mapVideoProjectRow,
  mapWorkerRow,
  mapYoutubePublicationScheduleRow,
  mapYoutubeUploadAttemptRow,
  mapYoutubeUploadEventRow,
  mapYoutubeUploadJobRow,
  mergeChannelConfigInput,
  parseJsonColumn,
  PHASE1_MODULE_STATUSES
} from './mappers.js';
import {
  mapAnalyticsInsightRow,
  mapAnalyticsMetricHistoryRow,
  mapAnalyticsReportRow,
  mapAnalyticsSyncJobRow,
  mapChannelAnalyticsSnapshotRow,
  mapCredentialHistoryRow,
  mapProviderSelectionPolicyRow,
  mapProviderSwitchEventRow,
  mapStoredCredentialSummaryRow,
  mapVideoAnalyticsRow
} from './phase8Mappers.js';
import {
  defaultEmergencyState,
  defaultNetworkPolicy,
  mapCredentialAccessAuditRow,
  mapEmergencyStateRow,
  mapNetworkPolicyRow,
  mapSessionSummaryRow,
  mapThreatAlertRow
} from './phase9Mappers.js';
import type {
  BootstrapResult,
  ChannelOAuthSecretRow,
  ConsumedOAuthState,
  CreateTaskResult,
  LeaseMutationResult,
  StorageHealth,
  StorageObjectRecord,
  StorageRepository,
  StoredSessionRecord,
  StoredUserRecord
} from './types.js';

export interface PostgresRepositoryOptions {
  max?: number;
  idleTimeoutMillis?: number;
  connectionTimeoutMillis?: number;
  skipMigrations?: boolean;
  /** Optional dynamic Pool resolver (e.g., AsyncLocalStorage per-request Pool for Cloudflare Hyperdrive). */
  poolProvider?: () => Pool;
}

export class PostgresRepository implements StorageRepository {
  public readonly driver = 'postgres' as const;
  private readonly staticPool: Pool | null;
  private readonly poolProvider?: () => Pool;
  private readonly skipMigrations: boolean;

  constructor(databaseUrl: string, options?: PostgresRepositoryOptions) {
    this.skipMigrations = Boolean(options?.skipMigrations);
    this.poolProvider = options?.poolProvider;
    this.staticPool = this.poolProvider
      ? null
      : new Pool({
          connectionString: databaseUrl,
          max: options?.max ?? 10,
          idleTimeoutMillis: options?.idleTimeoutMillis ?? 30_000,
          connectionTimeoutMillis: options?.connectionTimeoutMillis ?? 5_000
        });
  }

  private get pool(): Pool {
    if (this.poolProvider) {
      return this.poolProvider();
    }
    if (!this.staticPool) {
      throw new Error('PostgresRepository pool is not initialized');
    }
    return this.staticPool;
  }

  async initialize(): Promise<void> {
    if (this.skipMigrations) {
      return;
    }
    const migrationsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../migrations');
    const files = (await fs.readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
    const client = await this.pool.connect();
    try {
      for (const file of files) {
        const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
        await client.query('BEGIN');
        try {
          const checkTable = await client.query<{ exists: boolean }>(
            `SELECT EXISTS (
               SELECT 1 FROM information_schema.tables
               WHERE table_schema = 'public' AND table_name = 'schema_migrations'
             ) AS exists`
          );
          let alreadyApplied = false;
          if (checkTable.rows[0]?.exists) {
            const existing = await client.query('SELECT 1 FROM schema_migrations WHERE version = $1', [file]);
            alreadyApplied = (existing.rowCount ?? 0) > 0;
          }
          if (!alreadyApplied) {
            await client.query(sql);
            await client.query('INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING', [file]);
          }
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        }
      }
    } finally {
      client.release();
    }
  }

  async ping(): Promise<StorageHealth> {
    try {
      await this.pool.query('SELECT 1');
      return { driver: this.driver, connected: true, error: null };
    } catch (err) {
      return {
        driver: this.driver,
        connected: false,
        error: redactString(err instanceof Error ? err.message : 'Database connection check failed')
      };
    }
  }

  async close(): Promise<void> {
    if (this.staticPool) {
      await this.staticPool.end();
    }
  }

  async getUserCount(): Promise<number> {
    const res = await this.pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM users');
    return Number(res.rows[0]?.count ?? 0);
  }

  async bootstrapOwnerIfEmpty(input: {
    userId: string;
    email: string;
    displayName: string | null;
    passwordHash: string;
    sessionId: string;
    tokenHash: string;
    userAgent: string | null;
    ipAddress: string | null;
    expiresAt: string;
  }): Promise<BootstrapResult> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(72819401)');
      const countRes = await client.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM users');
      if (Number(countRes.rows[0]?.count ?? 0) > 0) {
        await client.query('ROLLBACK');
        return { status: 'already_exists' };
      }

      const userRes = await client.query(
        `INSERT INTO users (id, email, display_name, password_hash, auth_provider)
         VALUES ($1, $2, $3, $4, 'local_owner')
         RETURNING id, email, display_name, auth_provider, created_at`,
        [input.userId, input.email.toLowerCase(), input.displayName, input.passwordHash]
      );
      await client.query(
        `INSERT INTO sessions (id, user_id, token_hash, user_agent, ip_address, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [input.sessionId, input.userId, input.tokenHash, input.userAgent, input.ipAddress, input.expiresAt]
      );
      await client.query('COMMIT');
      return { status: 'created', user: mapUserSummary(userRes.rows[0]!) };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async findUserByEmail(email: string): Promise<StoredUserRecord | null> {
    const res = await this.pool.query(
      `SELECT id, email, display_name, password_hash, auth_provider, created_at
       FROM users WHERE email = $1`,
      [email.toLowerCase()]
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      ...mapUserSummary(row),
      passwordHash: String(row.password_hash)
    };
  }

  async findUserById(id: string): Promise<UserSummary | null> {
    const res = await this.pool.query(
      `SELECT id, email, display_name, auth_provider, created_at FROM users WHERE id = $1`,
      [id]
    );
    return res.rows[0] ? mapUserSummary(res.rows[0]) : null;
  }

  async createSession(input: {
    id: string;
    userId: string;
    tokenHash: string;
    userAgent: string | null;
    ipAddress: string | null;
    expiresAt: string;
  }): Promise<void> {
    await this.pool.query(
      `INSERT INTO sessions (id, user_id, token_hash, user_agent, ip_address, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [input.id, input.userId, input.tokenHash, input.userAgent, input.ipAddress, input.expiresAt]
    );
  }

  async findValidSession(
    tokenHash: string,
    nowIso: string
  ): Promise<{ session: StoredSessionRecord; user: UserSummary } | null> {
    const res = await this.pool.query(
      `SELECT s.id AS s_id, s.user_id, s.token_hash, s.expires_at, s.revoked_at,
              u.id, u.email, u.display_name, u.auth_provider, u.created_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > $2`,
      [tokenHash, nowIso]
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      session: {
        id: String(row.s_id),
        userId: String(row.user_id),
        tokenHash: String(row.token_hash),
        expiresAt: new Date(row.expires_at as string | Date).toISOString(),
        revokedAt: row.revoked_at ? new Date(row.revoked_at as string | Date).toISOString() : null
      },
      user: mapUserSummary(row)
    };
  }

  async revokeSession(tokenHash: string, revokedAtIso: string): Promise<void> {
    await this.pool.query(`UPDATE sessions SET revoked_at = $1 WHERE token_hash = $2`, [revokedAtIso, tokenHash]);
  }

  async listChannelsByUser(userId: string): Promise<ChannelRecord[]> {
    const res = await this.pool.query(
      `SELECT c.*, a.publishing_mode, a.active, a.paused_reason
       FROM youtube_channels c
       LEFT JOIN automation_settings a ON a.channel_id = c.id
       WHERE c.user_id = $1
       ORDER BY c.created_at DESC`,
      [userId]
    );
    return res.rows.map(mapChannelRow);
  }

  async getChannelById(userId: string, channelId: string): Promise<ChannelRecord | null> {
    const res = await this.pool.query(
      `SELECT c.*, a.publishing_mode, a.active, a.paused_reason
       FROM youtube_channels c
       LEFT JOIN automation_settings a ON a.channel_id = c.id
       WHERE c.user_id = $1 AND c.id = $2`,
      [userId, channelId]
    );
    return res.rows[0] ? mapChannelRow(res.rows[0]) : null;
  }

  async createChannel(userId: string, input: ChannelConfigInput): Promise<ChannelRecord> {
    const channelUuid = crypto.randomUUID();
    const settingsUuid = crypto.randomUUID();
    const configPayload = buildChannelConfigPayload(input);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO youtube_channels
         (id, user_id, channel_name, channel_url, niche, language, configuration_json, connection_status, profile_source)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 'DISCONNECTED', $8)`,
        [
          channelUuid,
          userId,
          input.channelName,
          input.channelUrl || null,
          input.niche,
          input.language,
          JSON.stringify(configPayload),
          input.profileSource === 'dev_fixture' ? 'dev_fixture' : 'manual_profile'
        ]
      );
      await client.query(
        `INSERT INTO automation_settings (id, channel_id, publishing_mode, active, paused_reason)
         VALUES ($1, $2, $3, FALSE, 'Automation not yet started')`,
        [settingsUuid, channelUuid, input.publishingMode]
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    const created = await this.getChannelById(userId, channelUuid);
    if (!created) throw new Error('Failed to load newly created channel');
    return created;
  }

  async updateChannel(userId: string, channelId: string, input: ChannelConfigUpdate): Promise<ChannelRecord | null> {
    const existing = await this.getChannelById(userId, channelId);
    if (!existing) return null;
    const merged = mergeChannelConfigInput(existing, input);
    const payload = buildChannelConfigPayload(merged);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE youtube_channels
         SET channel_name = $1, channel_url = $2, niche = $3, language = $4,
             configuration_json = $5::jsonb, profile_source = $6, updated_at = NOW()
         WHERE id = $7 AND user_id = $8`,
        [
          merged.channelName,
          merged.channelUrl || null,
          merged.niche,
          merged.language,
          JSON.stringify(payload),
          merged.profileSource,
          channelId,
          userId
        ]
      );
      await client.query(
        `UPDATE automation_settings SET publishing_mode = $1, updated_at = NOW() WHERE channel_id = $2`,
        [merged.publishingMode, channelId]
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    return this.getChannelById(userId, channelId);
  }

  async deleteChannel(userId: string, channelId: string): Promise<boolean> {
    const res = await this.pool.query(`DELETE FROM youtube_channels WHERE id = $1 AND user_id = $2`, [
      channelId,
      userId
    ]);
    return (res.rowCount ?? 0) > 0;
  }

  async setChannelAutomationState(
    userId: string,
    channelId: string,
    active: boolean,
    reason: string | null
  ): Promise<ChannelRecord | null> {
    const existing = await this.getChannelById(userId, channelId);
    if (!existing) return null;
    await this.pool.query(
      `UPDATE automation_settings SET active = $1, paused_reason = $2, updated_at = NOW() WHERE channel_id = $3`,
      [active, reason, channelId]
    );
    return this.getChannelById(userId, channelId);
  }

  async createOAuthState(input: {
    stateHash: string;
    userId: string;
    channelProfileId: string;
    requestedScopes: string[];
    expiresAt: string;
  }): Promise<void> {
    await this.pool.query(
      `INSERT INTO oauth_states (id, state_hash, user_id, channel_profile_id, requested_scopes_json, expires_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
      [
        crypto.randomUUID(),
        input.stateHash,
        input.userId,
        input.channelProfileId,
        JSON.stringify(input.requestedScopes),
        input.expiresAt
      ]
    );
  }

  async consumeValidOAuthState(stateHash: string, nowIso: string): Promise<ConsumedOAuthState | null> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const res = await client.query(
        `SELECT * FROM oauth_states
         WHERE state_hash = $1 AND consumed_at IS NULL AND expires_at > $2
         FOR UPDATE`,
        [stateHash, nowIso]
      );
      const row = res.rows[0];
      if (!row) {
        await client.query('ROLLBACK');
        return null;
      }
      await client.query(`UPDATE oauth_states SET consumed_at = $1 WHERE id = $2`, [nowIso, row.id]);
      await client.query('COMMIT');
      return {
        userId: String(row.user_id),
        channelProfileId: String(row.channel_profile_id),
        requestedScopes: parseJsonColumn<string[]>(row.requested_scopes_json, [])
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async getChannelWithSecrets(userId: string, channelProfileId: string): Promise<ChannelOAuthSecretRow | null> {
    const res = await this.pool.query(
      `SELECT c.*, a.publishing_mode, a.active, a.paused_reason
       FROM youtube_channels c
       LEFT JOIN automation_settings a ON a.channel_id = c.id
       WHERE c.user_id = $1 AND c.id = $2`,
      [userId, channelProfileId]
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      channel: mapChannelRow(row),
      oauthTokensEncrypted: row.oauth_tokens_encrypted ? String(row.oauth_tokens_encrypted) : null
    };
  }

  async setChannelOAuthPending(userId: string, channelProfileId: string): Promise<ChannelRecord | null> {
    const res = await this.pool.query(
      `UPDATE youtube_channels
       SET connection_status = 'AUTHORIZATION_PENDING', oauth_error_message = NULL, updated_at = NOW()
       WHERE id = $1 AND user_id = $2`,
      [channelProfileId, userId]
    );
    if ((res.rowCount ?? 0) === 0) return null;
    return this.getChannelById(userId, channelProfileId);
  }

  async saveVerifiedYoutubeConnection(input: {
    userId: string;
    channelProfileId: string;
    youtubeChannelId: string;
    verifiedTitle: string;
    verifiedHandle: string | null;
    verifiedThumbnailUrl: string | null;
    verifiedSubscriberCount: number | null;
    grantedScopes: string[];
    oauthTokensEncrypted: string;
    accessTokenExpiresAt: string | null;
    refreshTokenStatus: RefreshTokenStatus;
    lastVerifiedAt: string;
  }): Promise<ChannelRecord> {
    await this.pool.query(
      `UPDATE youtube_channels
       SET channel_id = $1,
           verified_channel_title = $2,
           verified_channel_handle = $3,
           verified_channel_thumbnail_url = $4,
           verified_subscriber_count = $5,
           granted_scopes_json = $6::jsonb,
           oauth_tokens_encrypted = $7,
           access_token_expires_at = $8,
           refresh_token_status = $9,
           last_verified_at = $10,
           connection_status = 'CONNECTED',
           profile_source = 'verified_youtube',
           revoked_at = NULL,
           oauth_error_message = NULL,
           updated_at = NOW()
       WHERE id = $11 AND user_id = $12`,
      [
        input.youtubeChannelId,
        input.verifiedTitle,
        input.verifiedHandle,
        input.verifiedThumbnailUrl,
        input.verifiedSubscriberCount,
        JSON.stringify(input.grantedScopes),
        input.oauthTokensEncrypted,
        input.accessTokenExpiresAt,
        input.refreshTokenStatus,
        input.lastVerifiedAt,
        input.channelProfileId,
        input.userId
      ]
    );
    const updated = await this.getChannelById(input.userId, input.channelProfileId);
    if (!updated) throw new Error('Channel profile disappeared during OAuth persistence');
    return updated;
  }

  async updateChannelOAuthState(
    userId: string,
    channelProfileId: string,
    input: {
      connectionStatus: ConnectionStatus;
      refreshTokenStatus?: RefreshTokenStatus;
      oauthTokensEncrypted?: string | null;
      accessTokenExpiresAt?: string | null;
      lastVerifiedAt?: string | null;
      oauthErrorMessage?: string | null;
      revokedAt?: string | null;
    }
  ): Promise<ChannelRecord | null> {
    const existing = await this.getChannelById(userId, channelProfileId);
    if (!existing) return null;
    await this.pool.query(
      `UPDATE youtube_channels
       SET connection_status = $1,
           refresh_token_status = COALESCE($2, refresh_token_status),
           oauth_tokens_encrypted = CASE WHEN $3::boolean THEN $4 ELSE oauth_tokens_encrypted END,
           access_token_expires_at = CASE WHEN $5::boolean THEN $6 ELSE access_token_expires_at END,
           last_verified_at = COALESCE($7, last_verified_at),
           oauth_error_message = $8,
           revoked_at = COALESCE($9, revoked_at),
           updated_at = NOW()
       WHERE id = $10 AND user_id = $11`,
      [
        input.connectionStatus,
        input.refreshTokenStatus ?? null,
        input.oauthTokensEncrypted !== undefined,
        input.oauthTokensEncrypted ?? null,
        input.accessTokenExpiresAt !== undefined,
        input.accessTokenExpiresAt ?? null,
        input.lastVerifiedAt ?? null,
        input.oauthErrorMessage ?? null,
        input.revokedAt ?? null,
        channelProfileId,
        userId
      ]
    );
    return this.getChannelById(userId, channelProfileId);
  }

  async disconnectYoutubeChannel(
    userId: string,
    channelProfileId: string,
    revokedAtIso: string
  ): Promise<ChannelRecord | null> {
    const existing = await this.getChannelById(userId, channelProfileId);
    if (!existing) return null;
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE youtube_channels
         SET channel_id = NULL,
             verified_channel_title = NULL,
             verified_channel_handle = NULL,
             verified_channel_thumbnail_url = NULL,
             verified_subscriber_count = NULL,
             granted_scopes_json = '[]'::jsonb,
             oauth_tokens_encrypted = NULL,
             access_token_expires_at = NULL,
             refresh_token_status = 'missing',
             connection_status = 'DISCONNECTED',
             profile_source = 'manual_profile',
             revoked_at = $1,
             oauth_error_message = NULL,
             updated_at = NOW()
         WHERE id = $2 AND user_id = $3`,
        [revokedAtIso, channelProfileId, userId]
      );
      await client.query(
        `UPDATE automation_settings
         SET active = FALSE, paused_reason = 'YouTube account disconnected', updated_at = NOW()
         WHERE channel_id = $1`,
        [channelProfileId]
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    return this.getChannelById(userId, channelProfileId);
  }

  async recordApiQuotaUsage(input: {
    provider: string;
    operation: string;
    units: number;
    channelProfileId?: string | null;
    httpStatus?: number | null;
  }): Promise<void> {
    await this.pool.query(
      `INSERT INTO api_quota_usage (id, provider, operation, units, channel_profile_id, http_status)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        crypto.randomUUID(),
        input.provider,
        input.operation,
        input.units,
        input.channelProfileId ?? null,
        input.httpStatus ?? null
      ]
    );
  }

  async getDailyApiQuotaUsed(provider: string, sinceIso: string): Promise<number> {
    const res = await this.pool.query<{ total: string }>(
      `SELECT COALESCE(SUM(units), 0)::text AS total FROM api_quota_usage WHERE provider = $1 AND recorded_at >= $2`,
      [provider, sinceIso]
    );
    return Number(res.rows[0]?.total ?? 0);
  }

  async listTasksByUser(userId: string, stateFilter?: TaskState): Promise<TaskRecord[]> {
    const res = stateFilter
      ? await this.pool.query(
          `SELECT * FROM tasks WHERE user_id = $1 AND state = $2 ORDER BY created_at DESC LIMIT 100`,
          [userId, stateFilter]
        )
      : await this.pool.query(`SELECT * FROM tasks WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`, [userId]);

    const tasks: TaskRecord[] = [];
    for (const row of res.rows) {
      const events = await this.getTaskEvents(String(row.id));
      tasks.push(mapTaskRow(row, events));
    }
    return tasks;
  }

  async getTaskById(userId: string, taskId: string): Promise<TaskRecord | null> {
    const res = await this.pool.query(`SELECT * FROM tasks WHERE id = $1 AND user_id = $2`, [taskId, userId]);
    const row = res.rows[0];
    if (!row) return null;
    const events = await this.getTaskEvents(taskId);
    return mapTaskRow(row, events);
  }

  async countQueuedTasks(): Promise<number> {
    const res = await this.pool.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM tasks WHERE state = 'QUEUED'`);
    return Number(res.rows[0]?.count ?? 0);
  }

  async createTask(userId: string, input: CreateTaskInput): Promise<CreateTaskResult> {
    const existing = await this.pool.query(`SELECT * FROM tasks WHERE idempotency_key = $1`, [input.idempotencyKey]);
    if (existing.rows[0]) {
      const row = existing.rows[0];
      if (String(row.user_id) !== userId) {
        throw new Error('Idempotency key conflict');
      }
      const events = await this.getTaskEvents(String(row.id));
      return { task: mapTaskRow(row, events), created: false };
    }

    const taskId = crypto.randomUUID();
    const eventId = crypto.randomUUID();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO tasks
         (id, user_id, channel_id, objective, trigger_source, state, skill_refs_json, resource_reqs_json, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, 'QUEUED', $6::jsonb, $7::jsonb, $8)`,
        [
          taskId,
          userId,
          input.channelId ?? null,
          input.objective,
          input.triggerSource,
          JSON.stringify(input.skillRefs),
          JSON.stringify(input.resourceReqs),
          input.idempotencyKey
        ]
      );
      await client.query(
        `INSERT INTO job_events (id, task_id, event, verification_evidence_json)
         VALUES ($1, $2, 'STATE_QUEUED', $3::jsonb)`,
        [eventId, taskId, JSON.stringify({ triggerSource: input.triggerSource })]
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    const created = await this.getTaskById(userId, taskId);
    if (!created) throw new Error('Failed to retrieve created task');
    return { task: created, created: true };
  }

  async transitionTask(
    taskId: string,
    nextState: TaskState,
    options?: {
      eventName?: string;
      verificationEvidence?: Record<string, unknown>;
      errorInfo?: string | null;
      cancelledAt?: string | null;
      resultEvidence?: Record<string, unknown> | null;
    }
  ): Promise<TaskRecord | null> {
    const client = await this.pool.connect();
    let userId: string | null = null;
    try {
      await client.query('BEGIN');
      const existing = await client.query(`SELECT * FROM tasks WHERE id = $1 FOR UPDATE`, [taskId]);
      const row = existing.rows[0];
      if (!row) {
        await client.query('ROLLBACK');
        return null;
      }
      userId = String(row.user_id);
      assertValidTaskTransition(row.state as TaskState, nextState);
      const clearLease = nextState === 'CANCELLED' || nextState === 'ANALYZED' || nextState === 'FAILED' || nextState === 'BLOCKED';
      await client.query(
        `UPDATE tasks
         SET state = $1,
             error_info = COALESCE($2, error_info),
             cancelled_at = COALESCE($3, cancelled_at),
             result_evidence_json = COALESCE($4::jsonb, result_evidence_json),
             leased_by_worker_id = CASE WHEN $5::boolean THEN NULL ELSE leased_by_worker_id END,
             lease_expires_at = CASE WHEN $5::boolean THEN NULL ELSE lease_expires_at END,
             updated_at = NOW()
         WHERE id = $6`,
        [
          nextState,
          options?.errorInfo ?? null,
          options?.cancelledAt ?? null,
          options?.resultEvidence ? JSON.stringify(redactSensitiveData(options.resultEvidence)) : null,
          clearLease,
          taskId
        ]
      );
      await client.query(
        `INSERT INTO job_events (id, task_id, event, verification_evidence_json)
         VALUES ($1, $2, $3, $4::jsonb)`,
        [
          crypto.randomUUID(),
          taskId,
          options?.eventName ?? `STATE_${nextState}`,
          JSON.stringify(redactSensitiveData(options?.verificationEvidence ?? {}))
        ]
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    return userId ? this.getTaskById(userId, taskId) : null;
  }

  async claimNextQueuedTask(workerId: string, leaseSeconds = 300): Promise<TaskRecord | null> {
    const client = await this.pool.connect();
    let claimedId: string | null = null;
    let userId: string | null = null;
    try {
      await client.query('BEGIN');
      const next = await client.query(
        `SELECT * FROM tasks WHERE state = 'QUEUED' ORDER BY created_at ASC LIMIT 1 FOR UPDATE SKIP LOCKED`
      );
      const row = next.rows[0];
      if (!row) {
        await client.query('COMMIT');
        return null;
      }
      claimedId = String(row.id);
      userId = String(row.user_id);
      const now = new Date();
      const leaseExpiresAt = new Date(now.getTime() + leaseSeconds * 1000).toISOString();
      await client.query(
        `UPDATE tasks
         SET state = 'RUNNING',
             leased_by_worker_id = $1,
             lease_expires_at = $2,
             heartbeat_at = $3,
             updated_at = NOW()
         WHERE id = $4`,
        [workerId, leaseExpiresAt, now.toISOString(), claimedId]
      );
      await client.query(
        `INSERT INTO job_events (id, task_id, event, verification_evidence_json)
         VALUES ($1, $2, 'LEASE_CLAIMED', $3::jsonb)`,
        [crypto.randomUUID(), claimedId, JSON.stringify({ workerId, leaseExpiresAt })]
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    return claimedId && userId ? this.getTaskById(userId, claimedId) : null;
  }

  async renewTaskLease(
    taskId: string,
    workerId: string,
    leaseSeconds: number,
    progressNote?: string
  ): Promise<LeaseMutationResult> {
    const client = await this.pool.connect();
    let userId: string | null = null;
    try {
      await client.query('BEGIN');
      const res = await client.query(`SELECT * FROM tasks WHERE id = $1 FOR UPDATE`, [taskId]);
      const row = res.rows[0];
      if (!row) {
        await client.query('ROLLBACK');
        return { status: 'not_found' };
      }
      userId = String(row.user_id);
      const currentState = row.state as TaskState;
      if (currentState !== 'RUNNING') {
        await client.query('ROLLBACK');
        return { status: 'invalid_state', currentState };
      }
      const owner = row.leased_by_worker_id ? String(row.leased_by_worker_id) : null;
      if (owner !== workerId) {
        await client.query('ROLLBACK');
        return { status: 'lease_ownership_mismatch', currentOwner: owner };
      }
      const now = new Date();
      const nextExpiry = new Date(now.getTime() + leaseSeconds * 1000).toISOString();
      await client.query(
        `UPDATE tasks SET lease_expires_at = $1, heartbeat_at = $2, updated_at = NOW() WHERE id = $3`,
        [nextExpiry, now.toISOString(), taskId]
      );
      if (progressNote) {
        await client.query(
          `INSERT INTO job_events (id, task_id, event, verification_evidence_json)
           VALUES ($1, $2, 'WORKER_HEARTBEAT', $3::jsonb)`,
          [crypto.randomUUID(), taskId, JSON.stringify({ workerId, progressNote, leaseExpiresAt: nextExpiry })]
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    const task = await this.getTaskById(userId!, taskId);
    return { status: 'updated', task: task! };
  }

  async completeLeasedTask(
    taskId: string,
    workerId: string,
    nextState: 'RUNNING' | 'ANALYZED' | 'FAILED' | 'BLOCKED',
    options?: {
      retryable?: boolean;
      verificationEvidence?: Record<string, unknown>;
      errorInfo?: string | null;
    }
  ): Promise<LeaseMutationResult> {
    const client = await this.pool.connect();
    let userId: string | null = null;
    try {
      await client.query('BEGIN');
      const res = await client.query(`SELECT * FROM tasks WHERE id = $1 FOR UPDATE`, [taskId]);
      const row = res.rows[0];
      if (!row) {
        await client.query('ROLLBACK');
        return { status: 'not_found' };
      }
      userId = String(row.user_id);
      const currentState = row.state as TaskState;
      if (currentState !== 'RUNNING') {
        await client.query('ROLLBACK');
        return { status: 'invalid_state', currentState };
      }
      const owner = row.leased_by_worker_id ? String(row.leased_by_worker_id) : null;
      if (owner !== workerId) {
        await client.query('ROLLBACK');
        return { status: 'lease_ownership_mismatch', currentOwner: owner };
      }

      const retryCount = Number(row.retry_count ?? 0);
      const maxRetries = Number(row.max_retries ?? 3);
      const shouldRetry = Boolean(options?.retryable) && (nextState === 'FAILED' || nextState === 'BLOCKED') && retryCount < maxRetries;
      const evidence = redactSensitiveData({ workerId, ...(options?.verificationEvidence ?? {}) });

      if (shouldRetry) {
        await client.query(
          `UPDATE tasks
           SET state = 'QUEUED',
               retry_count = $1,
               error_info = COALESCE($2, error_info),
               leased_by_worker_id = NULL,
               lease_expires_at = NULL,
               updated_at = NOW()
           WHERE id = $3`,
          [retryCount + 1, options?.errorInfo ?? null, taskId]
        );
        await client.query(
          `INSERT INTO job_events (id, task_id, event, verification_evidence_json)
           VALUES ($1, $2, 'RETRY_SCHEDULED', $3::jsonb)`,
          [
            crypto.randomUUID(),
            taskId,
            JSON.stringify({ ...(evidence as Record<string, unknown>), nextRetryCount: retryCount + 1, maxRetries })
          ]
        );
      } else {
        assertValidTaskTransition(currentState, nextState);
        const clearLease = nextState !== 'RUNNING';
        await client.query(
          `UPDATE tasks
           SET state = $1,
               error_info = COALESCE($2, error_info),
               result_evidence_json = $3::jsonb,
               leased_by_worker_id = CASE WHEN $4::boolean THEN NULL ELSE leased_by_worker_id END,
               lease_expires_at = CASE WHEN $4::boolean THEN NULL ELSE lease_expires_at END,
               updated_at = NOW()
           WHERE id = $5`,
          [nextState, options?.errorInfo ?? null, JSON.stringify(evidence), clearLease, taskId]
        );
        await client.query(
          `INSERT INTO job_events (id, task_id, event, verification_evidence_json)
           VALUES ($1, $2, $3, $4::jsonb)`,
          [crypto.randomUUID(), taskId, `WORKER_${nextState}`, JSON.stringify(evidence)]
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    const task = await this.getTaskById(userId!, taskId);
    return { status: 'updated', task: task! };
  }

  async reclaimExpiredLeases(nowIso = new Date().toISOString()): Promise<TaskRecord[]> {
    const client = await this.pool.connect();
    const recoveredPairs: Array<{ id: string; userId: string }> = [];
    try {
      await client.query('BEGIN');
      const expired = await client.query(
        `SELECT * FROM tasks WHERE state = 'RUNNING' AND lease_expires_at IS NOT NULL AND lease_expires_at <= $1 FOR UPDATE SKIP LOCKED`,
        [nowIso]
      );
      for (const row of expired.rows) {
        const taskId = String(row.id);
        const userId = String(row.user_id);
        const retryCount = Number(row.retry_count ?? 0);
        const maxRetries = Number(row.max_retries ?? 3);
        const previousWorker = row.leased_by_worker_id ? String(row.leased_by_worker_id) : null;
        if (retryCount < maxRetries) {
          await client.query(
            `UPDATE tasks
             SET state = 'QUEUED',
                 retry_count = $1,
                 error_info = 'Worker lease expired before completion; requeued for retry',
                 leased_by_worker_id = NULL,
                 lease_expires_at = NULL,
                 updated_at = NOW()
             WHERE id = $2`,
            [retryCount + 1, taskId]
          );
          await client.query(
            `INSERT INTO job_events (id, task_id, event, verification_evidence_json)
             VALUES ($1, $2, 'LEASE_EXPIRED_REQUEUED', $3::jsonb)`,
            [crypto.randomUUID(), taskId, JSON.stringify({ previousWorker, retryCount: retryCount + 1, maxRetries })]
          );
        } else {
          await client.query(
            `UPDATE tasks
             SET state = 'FAILED',
                 error_info = 'Worker lease expired and max retries exhausted',
                 leased_by_worker_id = NULL,
                 lease_expires_at = NULL,
                 updated_at = NOW()
             WHERE id = $1`,
            [taskId]
          );
          await client.query(
            `INSERT INTO job_events (id, task_id, event, verification_evidence_json)
             VALUES ($1, $2, 'LEASE_EXPIRED_MAX_RETRIES', $3::jsonb)`,
            [crypto.randomUUID(), taskId, JSON.stringify({ previousWorker, retryCount, maxRetries })]
          );
        }
        recoveredPairs.push({ id: taskId, userId });
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    const results: TaskRecord[] = [];
    for (const pair of recoveredPairs) {
      const task = await this.getTaskById(pair.userId, pair.id);
      if (task) results.push(task);
    }
    return results;
  }

  async upsertWorkerHeartbeat(input: WorkerHeartbeatInput): Promise<WorkerHeartbeatRecord> {
    const res = await this.pool.query(
      `INSERT INTO worker_heartbeats (worker_id, environment, ffmpeg_version, capabilities_json, status, last_seen_at)
       VALUES ($1, $2, $3, $4::jsonb, 'online', NOW())
       ON CONFLICT (worker_id) DO UPDATE
       SET environment = EXCLUDED.environment,
           ffmpeg_version = EXCLUDED.ffmpeg_version,
           capabilities_json = EXCLUDED.capabilities_json,
           status = 'online',
           last_seen_at = NOW()
       RETURNING *`,
      [input.workerId, input.environment, input.ffmpegVersion, JSON.stringify(input.capabilities)]
    );
    return mapWorkerRow(res.rows[0]!);
  }

  async listWorkers(): Promise<WorkerHeartbeatRecord[]> {
    const res = await this.pool.query(`SELECT * FROM worker_heartbeats ORDER BY last_seen_at DESC`);
    return res.rows.map(mapWorkerRow);
  }

  async recordWorkerDispatchRun(input: {
    triggerSource: string;
    taskId: string | null;
    status: string;
    details?: Record<string, unknown>;
  }): Promise<void> {
    await this.pool.query(
      `INSERT INTO worker_dispatch_runs (id, trigger_source, task_id, status, details_json)
       VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [
        crypto.randomUUID(),
        input.triggerSource,
        input.taskId,
        input.status,
        JSON.stringify(redactSensitiveData(input.details ?? {}))
      ]
    );
  }

  async countWorkerDispatchRunsSince(sinceIso: string): Promise<number> {
    const res = await this.pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM worker_dispatch_runs WHERE dispatched_at >= $1`,
      [sinceIso]
    );
    return Number(res.rows[0]?.count ?? 0);
  }

  async getLatestWorkerDispatchAt(): Promise<string | null> {
    const res = await this.pool.query<{ dispatched_at: string | Date }>(
      `SELECT dispatched_at FROM worker_dispatch_runs WHERE status = 'dispatched' ORDER BY dispatched_at DESC LIMIT 1`
    );
    const val = res.rows[0]?.dispatched_at;
    return val ? new Date(val).toISOString() : null;
  }

  async hasActiveWorkerLease(nowIso = new Date().toISOString()): Promise<boolean> {
    const [taskRes, renderRes, uploadRes] = await Promise.all([
      this.pool.query<{ exists: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM tasks WHERE state IN ('RUNNING', 'RENDERING', 'QUALITY_CHECK')
           AND (lease_expires_at IS NULL OR lease_expires_at > $1)
         ) AS exists`,
        [nowIso]
      ),
      this.pool.query<{ exists: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM video_render_jobs WHERE state IN ('PROCESSING', 'VALIDATING')
           AND (lease_expires_at IS NULL OR lease_expires_at > $1)
         ) AS exists`,
        [nowIso]
      ),
      this.pool.query<{ exists: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM youtube_upload_jobs
           WHERE state IN ('VALIDATING', 'AUTHORIZING', 'UPLOAD_INITIALIZING', 'UPLOADING', 'UPLOAD_RESUMING', 'UPLOAD_VERIFICATION')
             AND (lease_expires_at IS NULL OR lease_expires_at > $1)
         ) AS exists`,
        [nowIso]
      )
    ]);
    return Boolean(taskRes.rows[0]?.exists) || Boolean(renderRes.rows[0]?.exists) || Boolean(uploadRes.rows[0]?.exists);
  }

  async estimateMonthlyWorkerMinutesSince(sinceIso: string): Promise<number> {
    const [renderRes, dispatchRes] = await Promise.all([
      this.pool.query<{ render_ms: string }>(
        `SELECT COALESCE(SUM(render_duration_ms), 0)::text AS render_ms FROM video_render_jobs WHERE created_at >= $1`,
        [sinceIso]
      ),
      this.pool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM worker_dispatch_runs WHERE status = 'dispatched' AND dispatched_at >= $1`,
        [sinceIso]
      )
    ]);
    const renderMs = Number(renderRes.rows[0]?.render_ms ?? 0);
    const dispatchCount = Number(dispatchRes.rows[0]?.count ?? 0);
    return Number((renderMs / 60_000 + dispatchCount * 2.5).toFixed(1));
  }

  async recordStorageObject(input: {
    taskId?: string | null;
    projectId?: string | null;
    category: StorageAssetCategory;
    provider: string;
    objectKey: string;
    sizeBytes: number;
    mimeType: string;
    checksumSha256: string;
    expiresAt: string | null;
  }): Promise<StorageObjectRecord> {
    const id = crypto.randomUUID();
    const res = await this.pool.query(
      `INSERT INTO storage_objects
       (id, task_id, project_id, category, provider, object_key, size_bytes, mime_type, checksum_sha256, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (object_key) DO UPDATE SET
         size_bytes = EXCLUDED.size_bytes,
         checksum_sha256 = EXCLUDED.checksum_sha256,
         expires_at = EXCLUDED.expires_at,
         deleted_at = NULL
       RETURNING *`,
      [
        id,
        input.taskId ?? null,
        input.projectId ?? null,
        input.category,
        input.provider,
        input.objectKey,
        input.sizeBytes,
        input.mimeType,
        input.checksumSha256,
        input.expiresAt
      ]
    );
    return mapStorageObjectRow(res.rows[0]!);
  }

  async getStorageObjectByKey(objectKey: string): Promise<StorageObjectRecord | null> {
    const res = await this.pool.query(`SELECT * FROM storage_objects WHERE object_key = $1`, [objectKey]);
    return res.rows[0] ? mapStorageObjectRow(res.rows[0]) : null;
  }

  async listExpiredStorageObjects(nowIso: string): Promise<StorageObjectRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM storage_objects WHERE deleted_at IS NULL AND expires_at IS NOT NULL AND expires_at <= $1`,
      [nowIso]
    );
    return res.rows.map(mapStorageObjectRow);
  }

  async markStorageObjectDeleted(id: string, deletedAtIso: string): Promise<void> {
    await this.pool.query(`UPDATE storage_objects SET deleted_at = $1 WHERE id = $2`, [deletedAtIso, id]);
  }

  async getActiveStorageUsageBytes(provider?: string): Promise<number> {
    const res = provider
      ? await this.pool.query<{ total: string }>(
          `SELECT COALESCE(SUM(size_bytes), 0)::text AS total FROM storage_objects WHERE deleted_at IS NULL AND provider = $1`,
          [provider]
        )
      : await this.pool.query<{ total: string }>(
          `SELECT COALESCE(SUM(size_bytes), 0)::text AS total FROM storage_objects WHERE deleted_at IS NULL`
        );
    return Number(res.rows[0]?.total ?? 0);
  }

  async recordSecurityEvent(input: {
    eventType: string;
    severity: SecurityEventRecord['severity'];
    source: string;
    ipAddress: string | null;
    details: Record<string, unknown>;
  }): Promise<void> {
    await this.pool.query(
      `INSERT INTO security_events (id, event_type, severity, source, ip_address, details_json)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        crypto.randomUUID(),
        input.eventType,
        input.severity,
        input.source,
        input.ipAddress,
        JSON.stringify(redactSensitiveData(input.details))
      ]
    );
  }

  async listSecurityEvents(limit = 50): Promise<SecurityEventRecord[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const res = await this.pool.query(`SELECT * FROM security_events ORDER BY timestamp DESC LIMIT $1`, [safeLimit]);
    return res.rows.map(mapSecurityEventRow);
  }

  async createChannelMemory(
    channelId: string,
    input: z.output<typeof CreateChannelMemorySchema>
  ): Promise<ChannelMemoryRecord> {
    const id = crypto.randomUUID();
    const res = await this.pool.query(
      `INSERT INTO channel_memory
       (id, channel_id, memory_type, content_json, source, confidence, confirmation_status, related_project_id, related_video_id)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        id,
        channelId,
        input.category,
        JSON.stringify(redactSensitiveData(input.content)),
        input.source,
        input.confidence,
        input.confirmationStatus,
        input.relatedProjectId ?? null,
        input.relatedVideoId ?? null
      ]
    );
    return mapChannelMemoryRow(res.rows[0]!);
  }

  async listChannelMemory(
    channelId: string,
    filters?: { category?: MemoryCategory; confirmationStatus?: MemoryConfirmationStatus }
  ): Promise<ChannelMemoryRecord[]> {
    const conditions = ['channel_id = $1'];
    const params: unknown[] = [channelId];
    if (filters?.category) {
      params.push(filters.category);
      conditions.push(`memory_type = $${params.length}`);
    }
    if (filters?.confirmationStatus) {
      params.push(filters.confirmationStatus);
      conditions.push(`confirmation_status = $${params.length}`);
    }
    const res = await this.pool.query(
      `SELECT * FROM channel_memory WHERE ${conditions.join(' AND ')} ORDER BY updated_at DESC LIMIT 200`,
      params
    );
    return res.rows.map(mapChannelMemoryRow);
  }

  async getChannelMemoryById(channelId: string, memoryId: string): Promise<ChannelMemoryRecord | null> {
    const res = await this.pool.query(
      `SELECT * FROM channel_memory WHERE id = $1 AND channel_id = $2`,
      [memoryId, channelId]
    );
    return res.rows[0] ? mapChannelMemoryRow(res.rows[0]) : null;
  }

  async correctChannelMemory(
    channelId: string,
    memoryId: string,
    input: {
      content?: Record<string, unknown>;
      confirmationStatus?: MemoryConfirmationStatus;
      confidence?: number;
      reason: string;
    }
  ): Promise<ChannelMemoryRecord | null> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const existingRes = await client.query(
        `SELECT * FROM channel_memory WHERE id = $1 AND channel_id = $2 FOR UPDATE`,
        [memoryId, channelId]
      );
      const row = existingRes.rows[0];
      if (!row) {
        await client.query('ROLLBACK');
        return null;
      }
      const existing = mapChannelMemoryRow(row);
      const nextHistory = [
        ...existing.correctionHistory,
        {
          correctedAt: new Date().toISOString(),
          previousContent: existing.content,
          previousConfirmationStatus: existing.confirmationStatus,
          reason: input.reason
        }
      ];
      const nextContent = input.content ? (redactSensitiveData(input.content) as Record<string, unknown>) : existing.content;
      const nextStatus = input.confirmationStatus ?? 'confirmed';
      const nextConfidence = input.confidence ?? existing.confidence;

      const updated = await client.query(
        `UPDATE channel_memory
         SET content_json = $1::jsonb,
             confirmation_status = $2,
             confidence = $3,
             correction_history_json = $4::jsonb,
             updated_at = NOW()
         WHERE id = $5 AND channel_id = $6
         RETURNING *`,
        [JSON.stringify(nextContent), nextStatus, nextConfidence, JSON.stringify(nextHistory), memoryId, channelId]
      );
      await client.query('COMMIT');
      return mapChannelMemoryRow(updated.rows[0]!);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async deleteChannelMemory(channelId: string, memoryId: string): Promise<boolean> {
    const res = await this.pool.query(
      `DELETE FROM channel_memory WHERE id = $1 AND channel_id = $2`,
      [memoryId, channelId]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async createTopicIdea(input: {
    channelId: string;
    topic: string;
    normalizedTopic: string;
    status: TopicIdeaStatus;
    notes: string | null;
    duplicateOverride: boolean;
    overrideReason: string | null;
    relevanceScore?: number;
  }): Promise<TopicIdeaRecord> {
    const res = await this.pool.query(
      `INSERT INTO content_ideas
       (id, channel_id, topic, normalized_topic, research_json, relevance_score, status, duplicate_override, override_reason)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9)
       RETURNING *`,
      [
        crypto.randomUUID(),
        input.channelId,
        input.topic,
        input.normalizedTopic,
        JSON.stringify({ notes: input.notes ?? undefined }),
        input.relevanceScore ?? 0,
        input.status,
        input.duplicateOverride,
        input.overrideReason
      ]
    );
    return mapTopicIdeaRow(res.rows[0]!);
  }

  async listTopicIdeas(channelId: string, statusFilter?: TopicIdeaStatus): Promise<TopicIdeaRecord[]> {
    const res = statusFilter
      ? await this.pool.query(
          `SELECT * FROM content_ideas WHERE channel_id = $1 AND status = $2 ORDER BY created_at DESC LIMIT 200`,
          [channelId, statusFilter]
        )
      : await this.pool.query(
          `SELECT * FROM content_ideas WHERE channel_id = $1 ORDER BY created_at DESC LIMIT 200`,
          [channelId]
        );
    return res.rows.map(mapTopicIdeaRow);
  }

  async deleteTopicIdea(channelId: string, ideaId: string): Promise<boolean> {
    const res = await this.pool.query(`DELETE FROM content_ideas WHERE id = $1 AND channel_id = $2`, [
      ideaId,
      channelId
    ]);
    return (res.rowCount ?? 0) > 0;
  }

  async upsertSkill(input: {
    skillName: string;
    description: string;
    repositoryUrl: string;
    pinnedCommit: string;
    version: string;
    license: string;
    licenseVerified: boolean;
    category: SkillCategory;
    executionMode: SkillExecutionMode;
    manifest: SkillManifestData;
    requiredPermissions: string[];
    dependencies: SkillDependencyRecord[];
    inspectionReport: SkillInspectionReport;
    securityStatus: SkillSecurityStatus;
    active: boolean;
    lastVerifiedAt: string;
    changeEntry: SkillChangeEntry;
  }): Promise<SkillRecord> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const existingRes = await client.query(`SELECT * FROM ai_skills WHERE skill_name = $1 FOR UPDATE`, [
        input.skillName
      ]);
      const existingRow = existingRes.rows[0];
      if (existingRow) {
        const prevHistory = parseJsonColumn<SkillChangeEntry[]>(existingRow.change_history_json, []);
        const nextHistory = [...prevHistory, input.changeEntry];
        const res = await client.query(
          `UPDATE ai_skills
           SET description = $1, repository_url = $2, commit_hash = $3, version = $4, license = $5,
               category = $6, execution_mode = $7, manifest_json = $8::jsonb, permissions_json = $9::jsonb,
               dependencies_json = $10::jsonb, inspection_report_json = $11::jsonb,
               security_status = $12, verification_status = $13, active = $14,
               last_verified_at = $15, change_history_json = $16::jsonb, updated_at = NOW()
           WHERE id = $17
           RETURNING *`,
          [
            input.description,
            input.repositoryUrl,
            input.pinnedCommit,
            input.version,
            input.license,
            input.category,
            input.executionMode,
            JSON.stringify(input.manifest),
            JSON.stringify(input.requiredPermissions),
            JSON.stringify(input.dependencies),
            JSON.stringify(input.inspectionReport),
            input.securityStatus,
            input.securityStatus,
            input.active,
            input.lastVerifiedAt,
            JSON.stringify(nextHistory),
            existingRow.id
          ]
        );
        await client.query('COMMIT');
        return mapSkillRow(res.rows[0]!);
      }

      const res = await client.query(
        `INSERT INTO ai_skills
         (id, skill_name, description, repository_url, commit_hash, version, license, category,
          execution_mode, manifest_json, permissions_json, dependencies_json, inspection_report_json,
          security_status, verification_status, active, last_verified_at, change_history_json)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12::jsonb, $13::jsonb, $14, $15, $16, $17, $18::jsonb)
         RETURNING *`,
        [
          crypto.randomUUID(),
          input.skillName,
          input.description,
          input.repositoryUrl,
          input.pinnedCommit,
          input.version,
          input.license,
          input.category,
          input.executionMode,
          JSON.stringify(input.manifest),
          JSON.stringify(input.requiredPermissions),
          JSON.stringify(input.dependencies),
          JSON.stringify(input.inspectionReport),
          input.securityStatus,
          input.securityStatus,
          input.active,
          input.lastVerifiedAt,
          JSON.stringify([input.changeEntry])
        ]
      );
      await client.query('COMMIT');
      return mapSkillRow(res.rows[0]!);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async listSkills(): Promise<SkillRecord[]> {
    const res = await this.pool.query(`SELECT * FROM ai_skills ORDER BY updated_at DESC`);
    return res.rows.map(mapSkillRow);
  }

  async getSkillById(skillId: string): Promise<SkillRecord | null> {
    const res = await this.pool.query(`SELECT * FROM ai_skills WHERE id = $1`, [skillId]);
    return res.rows[0] ? mapSkillRow(res.rows[0]) : null;
  }

  async setSkillActive(skillId: string, active: boolean, reason: string): Promise<SkillRecord | null> {
    const existing = await this.getSkillById(skillId);
    if (!existing) return null;
    const nextHistory: SkillChangeEntry[] = [
      ...existing.changeHistory,
      {
        timestamp: new Date().toISOString(),
        action: active ? 'ACTIVATED' : 'DEACTIVATED',
        pinnedCommit: existing.pinnedCommit,
        note: reason
      }
    ];
    const res = await this.pool.query(
      `UPDATE ai_skills SET active = $1, change_history_json = $2::jsonb, updated_at = NOW()
       WHERE id = $3 RETURNING *`,
      [active, JSON.stringify(nextHistory), skillId]
    );
    return res.rows[0] ? mapSkillRow(res.rows[0]) : null;
  }

  async deleteSkill(skillId: string): Promise<boolean> {
    const res = await this.pool.query(`DELETE FROM ai_skills WHERE id = $1`, [skillId]);
    return (res.rowCount ?? 0) > 0;
  }

  async recordSkillExecution(input: {
    skillId: string;
    channelId: string | null;
    providerId: string;
    status: SkillExecutionRecord['status'];
    inputPayload: Record<string, unknown>;
    outputPayload: Record<string, unknown>;
    errorMessage?: string | null;
  }): Promise<SkillExecutionRecord> {
    const res = await this.pool.query(
      `INSERT INTO skill_executions
       (id, skill_id, channel_id, provider_id, status, input_json, output_json, error_message)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8)
       RETURNING *`,
      [
        crypto.randomUUID(),
        input.skillId,
        input.channelId,
        input.providerId,
        input.status,
        JSON.stringify(redactSensitiveData(input.inputPayload)),
        JSON.stringify(redactSensitiveData(input.outputPayload)),
        input.errorMessage ?? null
      ]
    );
    return mapSkillExecutionRow(res.rows[0]!);
  }

  async listSkillExecutions(skillId?: string, limit = 50): Promise<SkillExecutionRecord[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const res = skillId
      ? await this.pool.query(
          `SELECT * FROM skill_executions WHERE skill_id = $1 ORDER BY executed_at DESC LIMIT $2`,
          [skillId, safeLimit]
        )
      : await this.pool.query(`SELECT * FROM skill_executions ORDER BY executed_at DESC LIMIT $1`, [safeLimit]);
    return res.rows.map(mapSkillExecutionRow);
  }

  // Phase 4: AI Provider Governance
  async getAiProviderState(providerId: string): Promise<AiProviderStateRecord | null> {
    const res = await this.pool.query(`SELECT * FROM ai_provider_state WHERE provider_id = $1`, [
      providerId
    ]);
    return res.rows[0] ? mapAiProviderStateRow(res.rows[0]) : null;
  }

  async listAiProviderStates(): Promise<AiProviderStateRecord[]> {
    const res = await this.pool.query(`SELECT * FROM ai_provider_state ORDER BY provider_id ASC`);
    return res.rows.map(mapAiProviderStateRow);
  }

  async recordAiProviderOutcome(input: {
    providerId: string;
    succeeded: boolean;
    errorCode?: string | null;
    blockProvider?: boolean;
    blockedReason?: string | null;
  }): Promise<AiProviderStateRecord> {
    const now = new Date().toISOString();
    const res = input.succeeded
      ? await this.pool.query(
          `INSERT INTO ai_provider_state (provider_id, blocked, consecutive_errors, last_success_at, updated_at)
           VALUES ($1, FALSE, 0, $2, $2)
           ON CONFLICT (provider_id) DO UPDATE
           SET consecutive_errors = 0, last_success_at = $2, updated_at = $2
           RETURNING *`,
          [input.providerId, now]
        )
      : await this.pool.query(
          `INSERT INTO ai_provider_state
             (provider_id, blocked, blocked_reason, consecutive_errors, last_error_code, last_error_at, updated_at)
           VALUES ($1, $2, $3, 1, $4, $5, $5)
           ON CONFLICT (provider_id) DO UPDATE
           SET blocked = CASE WHEN $2 THEN TRUE ELSE ai_provider_state.blocked END,
               blocked_reason = CASE WHEN $2 THEN COALESCE($3, ai_provider_state.blocked_reason) ELSE ai_provider_state.blocked_reason END,
               consecutive_errors = ai_provider_state.consecutive_errors + 1,
               last_error_code = $4,
               last_error_at = $5,
               updated_at = $5
           RETURNING *`,
          [
            input.providerId,
            Boolean(input.blockProvider),
            input.blockedReason ?? null,
            input.errorCode ?? null,
            now
          ]
        );
    return mapAiProviderStateRow(res.rows[0]!);
  }

  async clearAiProviderBlock(providerId: string): Promise<AiProviderStateRecord | null> {
    const res = await this.pool.query(
      `UPDATE ai_provider_state
       SET blocked = FALSE, blocked_reason = NULL, consecutive_errors = 0, updated_at = NOW()
       WHERE provider_id = $1
       RETURNING *`,
      [providerId]
    );
    return res.rows[0] ? mapAiProviderStateRow(res.rows[0]) : null;
  }

  async recordAiUsage(input: {
    userId: string | null;
    channelId: string | null;
    taskId: string | null;
    providerId: string;
    modelId: string;
    operation: string;
    status: string;
    errorCode?: string | null;
    httpStatus?: number | null;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    durationMs: number;
    isFixture: boolean;
    blockedProvider: boolean;
    details?: Record<string, unknown>;
  }): Promise<AiUsageRecord> {
    const res = await this.pool.query(
      `INSERT INTO ai_provider_usage
       (id, user_id, channel_id, task_id, provider_id, model_id, operation, status, error_code, http_status,
        input_tokens, output_tokens, total_tokens, duration_ms, is_fixture, blocked_provider, details_json)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb)
       RETURNING *`,
      [
        crypto.randomUUID(),
        input.userId,
        input.channelId,
        input.taskId,
        input.providerId,
        input.modelId,
        input.operation,
        input.status,
        input.errorCode ?? null,
        input.httpStatus ?? null,
        input.inputTokens,
        input.outputTokens,
        input.totalTokens,
        input.durationMs,
        input.isFixture,
        input.blockedProvider,
        JSON.stringify(redactSensitiveData(input.details ?? {}))
      ]
    );
    return mapAiUsageRow(res.rows[0]!);
  }

  async listAiUsage(limit = 100): Promise<AiUsageRecord[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const res = await this.pool.query(
      `SELECT * FROM ai_provider_usage ORDER BY recorded_at DESC LIMIT $1`,
      [safeLimit]
    );
    return res.rows.map(mapAiUsageRow);
  }

  async getAiUsageTotalsSince(
    sinceIso: string,
    providerId?: string
  ): Promise<{ requests: number; tokens: number }> {
    const res = providerId
      ? await this.pool.query<{ requests: string; tokens: string }>(
          `SELECT COUNT(*)::text AS requests, COALESCE(SUM(total_tokens),0)::text AS tokens
           FROM ai_provider_usage
           WHERE recorded_at >= $1 AND provider_id = $2 AND is_fixture = FALSE`,
          [sinceIso, providerId]
        )
      : await this.pool.query<{ requests: string; tokens: string }>(
          `SELECT COUNT(*)::text AS requests, COALESCE(SUM(total_tokens),0)::text AS tokens
           FROM ai_provider_usage
           WHERE recorded_at >= $1 AND is_fixture = FALSE`,
          [sinceIso]
        );
    return {
      requests: Number(res.rows[0]?.requests ?? 0),
      tokens: Number(res.rows[0]?.tokens ?? 0)
    };
  }

  // Phase 4: Research Engine
  async createResearchSession(input: {
    userId: string;
    channelId: string;
    taskId?: string | null;
    topic: string;
    status: ResearchSessionRecord['status'];
    summary: string;
    conflicts: string[];
    facts: string[];
    interpretations: string[];
    limitations: string[];
    providerId?: string | null;
    modelId?: string | null;
    isFixture?: boolean;
    sources: Array<{
      sourceType: ResearchSourceType;
      url: string | null;
      title: string;
      publishedAt: string | null;
      retrievedAt: string;
      contentExcerpt: string;
      contentSha256: string | null;
      accessStatus: ResearchSourceRecord['accessStatus'];
      accessNote: string | null;
      outdatedFlag: boolean;
      claims: string[];
      isUntrustedData: boolean;
    }>;
  }): Promise<ResearchSessionRecord> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const sessionId = crypto.randomUUID();
      const sRes = await client.query(
        `INSERT INTO research_sessions
         (id, user_id, channel_id, task_id, topic, status, summary, conflicts_json, facts_json,
          interpretations_json, limitations_json, provider_id, model_id, is_fixture)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11::jsonb,$12,$13,$14)
         RETURNING *`,
        [
          sessionId,
          input.userId,
          input.channelId,
          input.taskId ?? null,
          input.topic,
          input.status,
          input.summary,
          JSON.stringify(input.conflicts),
          JSON.stringify(input.facts),
          JSON.stringify(input.interpretations),
          JSON.stringify(input.limitations),
          input.providerId ?? null,
          input.modelId ?? null,
          Boolean(input.isFixture)
        ]
      );
      const sources: ResearchSourceRecord[] = [];
      for (const src of input.sources) {
        const srcRes = await client.query(
          `INSERT INTO research_sources
           (id, session_id, source_type, url, title, published_at, retrieved_at, content_excerpt,
            content_sha256, access_status, access_note, outdated_flag, claims_json, is_untrusted_data)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14)
           RETURNING *`,
          [
            crypto.randomUUID(),
            sessionId,
            src.sourceType,
            src.url,
            src.title,
            src.publishedAt,
            src.retrievedAt,
            src.contentExcerpt,
            src.contentSha256,
            src.accessStatus,
            src.accessNote,
            src.outdatedFlag,
            JSON.stringify(src.claims),
            src.isUntrustedData
          ]
        );
        sources.push(mapResearchSourceRow(srcRes.rows[0]!));
      }
      await client.query('COMMIT');
      return mapResearchSessionRow(sRes.rows[0]!, sources);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async listResearchSessions(channelId: string, limit = 30): Promise<ResearchSessionRecord[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const res = await this.pool.query(
      `SELECT * FROM research_sessions WHERE channel_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [channelId, safeLimit]
    );
    const sessions: ResearchSessionRecord[] = [];
    for (const row of res.rows) {
      const srcRes = await this.pool.query(
        `SELECT * FROM research_sources WHERE session_id = $1 ORDER BY created_at ASC`,
        [row.id]
      );
      sessions.push(mapResearchSessionRow(row, srcRes.rows.map(mapResearchSourceRow)));
    }
    return sessions;
  }

  async getResearchSessionById(channelId: string, sessionId: string): Promise<ResearchSessionRecord | null> {
    const res = await this.pool.query(
      `SELECT * FROM research_sessions WHERE id = $1 AND channel_id = $2`,
      [sessionId, channelId]
    );
    if (!res.rows[0]) return null;
    const srcRes = await this.pool.query(
      `SELECT * FROM research_sources WHERE session_id = $1 ORDER BY created_at ASC`,
      [sessionId]
    );
    return mapResearchSessionRow(res.rows[0], srcRes.rows.map(mapResearchSourceRow));
  }

  // Phase 4: Content Candidates
  async createContentCandidate(input: {
    channelId: string;
    researchSessionId: string | null;
    ideaId?: string | null;
    title: string;
    mainAngle: string;
    viewerBenefit: string;
    intendedAudience: string;
    researchRequirements: string[];
    supportingReferences: string[];
    estimatedComplexity: 'low' | 'medium' | 'high';
    recommendedDurationSec: number;
    duplicateCheck: Record<string, unknown>;
    confidence: number;
    selectionExplanation: string;
    rankingScore: number;
    status?: ContentCandidateStatus;
    providerId: string | null;
    modelId: string | null;
    isFixture: boolean;
  }): Promise<ContentCandidateRecord> {
    const res = await this.pool.query(
      `INSERT INTO content_candidates
       (id, channel_id, research_session_id, idea_id, title, main_angle, viewer_benefit, intended_audience,
        research_requirements_json, supporting_references_json, estimated_complexity, recommended_duration_sec,
        duplicate_check_json, confidence, selection_explanation, ranking_score, status, provider_id, model_id, is_fixture)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11,$12,$13::jsonb,$14,$15,$16,$17,$18,$19,$20)
       RETURNING *`,
      [
        crypto.randomUUID(),
        input.channelId,
        input.researchSessionId,
        input.ideaId ?? null,
        input.title,
        input.mainAngle,
        input.viewerBenefit,
        input.intendedAudience,
        JSON.stringify(input.researchRequirements),
        JSON.stringify(input.supportingReferences),
        input.estimatedComplexity,
        input.recommendedDurationSec,
        JSON.stringify(input.duplicateCheck),
        input.confidence,
        input.selectionExplanation,
        input.rankingScore,
        input.status ?? 'candidate',
        input.providerId,
        input.modelId,
        input.isFixture
      ]
    );
    return mapContentCandidateRow(res.rows[0]!);
  }

  async listContentCandidates(
    channelId: string,
    statusFilter?: ContentCandidateStatus
  ): Promise<ContentCandidateRecord[]> {
    const res = statusFilter
      ? await this.pool.query(
          `SELECT * FROM content_candidates WHERE channel_id = $1 AND status = $2
           ORDER BY ranking_score DESC, created_at DESC LIMIT 100`,
          [channelId, statusFilter]
        )
      : await this.pool.query(
          `SELECT * FROM content_candidates WHERE channel_id = $1
           ORDER BY ranking_score DESC, created_at DESC LIMIT 100`,
          [channelId]
        );
    return res.rows.map(mapContentCandidateRow);
  }

  async getContentCandidateById(channelId: string, candidateId: string): Promise<ContentCandidateRecord | null> {
    const res = await this.pool.query(
      `SELECT * FROM content_candidates WHERE id = $1 AND channel_id = $2`,
      [candidateId, channelId]
    );
    return res.rows[0] ? mapContentCandidateRow(res.rows[0]) : null;
  }

  async updateContentCandidate(
    channelId: string,
    candidateId: string,
    updates: Partial<{
      title: string;
      mainAngle: string;
      viewerBenefit: string;
      intendedAudience: string;
      recommendedDurationSec: number;
      status: ContentCandidateStatus;
      ideaId: string | null;
      duplicateCheck: Record<string, unknown>;
    }>
  ): Promise<ContentCandidateRecord | null> {
    const existing = await this.getContentCandidateById(channelId, candidateId);
    if (!existing) return null;
    const res = await this.pool.query(
      `UPDATE content_candidates
       SET title = $1, main_angle = $2, viewer_benefit = $3, intended_audience = $4,
           recommended_duration_sec = $5, status = $6, idea_id = $7,
           duplicate_check_json = $8::jsonb, updated_at = NOW()
       WHERE id = $9 AND channel_id = $10
       RETURNING *`,
      [
        updates.title ?? existing.title,
        updates.mainAngle ?? existing.mainAngle,
        updates.viewerBenefit ?? existing.viewerBenefit,
        updates.intendedAudience ?? existing.intendedAudience,
        updates.recommendedDurationSec ?? existing.recommendedDurationSec,
        updates.status ?? existing.status,
        updates.ideaId === undefined ? existing.ideaId : updates.ideaId,
        JSON.stringify(updates.duplicateCheck ?? existing.duplicateCheck),
        candidateId,
        channelId
      ]
    );
    return res.rows[0] ? mapContentCandidateRow(res.rows[0]) : null;
  }

  // Phase 4: Video Projects, Scripts, Storyboards, Claims & Generation History
  async createVideoProject(input: {
    channelId: string;
    ideaId?: string | null;
    title: string;
    durationSec: number;
    format: VideoFormat;
    status?: string;
  }): Promise<VideoProjectRecord> {
    const res = await this.pool.query(
      `INSERT INTO video_projects (id, channel_id, idea_id, title, duration_sec, format, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING *`,
      [
        crypto.randomUUID(),
        input.channelId,
        input.ideaId ?? null,
        input.title,
        input.durationSec,
        input.format,
        input.status ?? 'draft'
      ]
    );
    return mapVideoProjectRow(res.rows[0]!);
  }

  async listVideoProjects(channelId: string): Promise<VideoProjectRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM video_projects WHERE channel_id = $1 ORDER BY updated_at DESC LIMIT 100`,
      [channelId]
    );
    return res.rows.map(mapVideoProjectRow);
  }

  async getVideoProjectById(userId: string, projectId: string): Promise<VideoProjectRecord | null> {
    const res = await this.pool.query(
      `SELECT vp.* FROM video_projects vp
       INNER JOIN youtube_channels yc ON yc.id = vp.channel_id
       WHERE vp.id = $1 AND yc.user_id = $2`,
      [projectId, userId]
    );
    return res.rows[0] ? mapVideoProjectRow(res.rows[0]) : null;
  }

  async updateVideoProjectStatus(projectId: string, status: string): Promise<void> {
    await this.pool.query(`UPDATE video_projects SET status = $1, updated_at = NOW() WHERE id = $2`, [
      status,
      projectId
    ]);
  }

  async createScriptVersion(input: {
    projectId: string;
    channelId: string;
    status?: 'draft' | 'approved' | 'superseded';
    language: string;
    title: string;
    hook: string;
    sections: ScriptSection[];
    fullText: string;
    wordCount: number;
    estimatedDurationSec: number;
    providerId: string | null;
    modelId: string | null;
    skillId: string | null;
    isFixture: boolean;
    notes: string | null;
  }): Promise<ScriptVersionRecord> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT id FROM video_projects WHERE id = $1 FOR UPDATE`, [input.projectId]);
      const verRes = await client.query<{ next_ver: number }>(
        `SELECT COALESCE(MAX(version_number), 0) + 1 AS next_ver FROM script_versions WHERE project_id = $1`,
        [input.projectId]
      );
      const versionNumber = Number(verRes.rows[0]?.next_ver ?? 1);
      const res = await client.query(
        `INSERT INTO script_versions
         (id, project_id, channel_id, version_number, status, language, title, hook, sections_json,
          full_text, word_count, estimated_duration_sec, provider_id, model_id, skill_id, is_fixture, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13,$14,$15,$16,$17)
         RETURNING *`,
        [
          crypto.randomUUID(),
          input.projectId,
          input.channelId,
          versionNumber,
          input.status ?? 'draft',
          input.language,
          input.title,
          input.hook,
          JSON.stringify(input.sections),
          input.fullText,
          input.wordCount,
          input.estimatedDurationSec,
          input.providerId,
          input.modelId,
          input.skillId,
          input.isFixture,
          input.notes
        ]
      );
      await client.query(`UPDATE video_projects SET updated_at = NOW() WHERE id = $1`, [input.projectId]);
      await client.query('COMMIT');
      return mapScriptVersionRow(res.rows[0]!);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async listScriptVersions(projectId: string): Promise<ScriptVersionRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM script_versions WHERE project_id = $1 ORDER BY version_number DESC`,
      [projectId]
    );
    return res.rows.map(mapScriptVersionRow);
  }

  async getScriptVersionById(projectId: string, versionId: string): Promise<ScriptVersionRecord | null> {
    const res = await this.pool.query(
      `SELECT * FROM script_versions WHERE project_id = $1 AND id = $2`,
      [projectId, versionId]
    );
    return res.rows[0] ? mapScriptVersionRow(res.rows[0]) : null;
  }

  async approveScriptVersion(projectId: string, versionId: string): Promise<ScriptVersionRecord | null> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const target = await client.query(
        `SELECT * FROM script_versions WHERE project_id = $1 AND id = $2 FOR UPDATE`,
        [projectId, versionId]
      );
      if (!target.rows[0]) {
        await client.query('ROLLBACK');
        return null;
      }
      await client.query(
        `UPDATE script_versions SET status = 'superseded' WHERE project_id = $1 AND status = 'approved' AND id <> $2`,
        [projectId, versionId]
      );
      const updated = await client.query(
        `UPDATE script_versions SET status = 'approved', approved_at = NOW() WHERE id = $1 RETURNING *`,
        [versionId]
      );
      const mapped = mapScriptVersionRow(updated.rows[0]!);
      await client.query(
        `UPDATE video_projects SET script_json = $1::jsonb, title = $2, duration_sec = $3, status = 'script_approved', updated_at = NOW()
         WHERE id = $4`,
        [
          JSON.stringify({ versionId: mapped.id, versionNumber: mapped.versionNumber, title: mapped.title, hook: mapped.hook, sections: mapped.sections }),
          mapped.title,
          mapped.estimatedDurationSec,
          projectId
        ]
      );
      await client.query('COMMIT');
      return mapped;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async createStoryboard(input: {
    projectId: string;
    scriptVersionId: string;
    channelId: string;
    scenes: StoryboardScene[];
    totalEstimatedDurationSec: number;
    requestedDurationSec: number;
    durationVariancePct: number;
    providerId: string | null;
    modelId: string | null;
    isFixture: boolean;
  }): Promise<StoryboardRecord> {
    const res = await this.pool.query(
      `INSERT INTO storyboards
       (id, project_id, script_version_id, channel_id, scenes_json, total_estimated_duration_sec,
        requested_duration_sec, duration_variance_pct, provider_id, model_id, is_fixture)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11)
       RETURNING *`,
      [
        crypto.randomUUID(),
        input.projectId,
        input.scriptVersionId,
        input.channelId,
        JSON.stringify(input.scenes),
        input.totalEstimatedDurationSec,
        input.requestedDurationSec,
        input.durationVariancePct,
        input.providerId,
        input.modelId,
        input.isFixture
      ]
    );
    await this.pool.query(
      `UPDATE video_projects SET storyboard_json = $1::jsonb, updated_at = NOW() WHERE id = $2`,
      [JSON.stringify(input.scenes), input.projectId]
    );
    return mapStoryboardRow(res.rows[0]!);
  }

  async listStoryboards(projectId: string): Promise<StoryboardRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM storyboards WHERE project_id = $1 ORDER BY created_at DESC`,
      [projectId]
    );
    return res.rows.map(mapStoryboardRow);
  }

  async replaceClaimVerifications(
    projectId: string,
    scriptVersionId: string,
    claims: Array<{
      researchSessionId: string | null;
      claimText: string;
      supportingSourceId: string | null;
      supportingSourceUrl: string | null;
      status: ClaimVerificationStatus;
      evidenceExcerpt: string | null;
      verificationMethod: string;
      resolutionNote: string | null;
    }>
  ): Promise<ClaimVerificationRecord[]> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `DELETE FROM claim_verifications WHERE project_id = $1 AND script_version_id = $2`,
        [projectId, scriptVersionId]
      );
      const saved: ClaimVerificationRecord[] = [];
      for (const c of claims) {
        const r = await client.query(
          `INSERT INTO claim_verifications
           (id, project_id, script_version_id, research_session_id, claim_text, supporting_source_id,
            supporting_source_url, status, evidence_excerpt, verification_method, resolution_note)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
           RETURNING *`,
          [
            crypto.randomUUID(),
            projectId,
            scriptVersionId,
            c.researchSessionId,
            c.claimText,
            c.supportingSourceId,
            c.supportingSourceUrl,
            c.status,
            c.evidenceExcerpt,
            c.verificationMethod,
            c.resolutionNote
          ]
        );
        saved.push(mapClaimVerificationRow(r.rows[0]!));
      }
      await client.query('COMMIT');
      return saved;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async listClaimVerifications(
    projectId: string,
    scriptVersionId?: string
  ): Promise<ClaimVerificationRecord[]> {
    const res = scriptVersionId
      ? await this.pool.query(
          `SELECT * FROM claim_verifications WHERE project_id = $1 AND script_version_id = $2 ORDER BY created_at ASC`,
          [projectId, scriptVersionId]
        )
      : await this.pool.query(
          `SELECT * FROM claim_verifications WHERE project_id = $1 ORDER BY created_at ASC`,
          [projectId]
        );
    return res.rows.map(mapClaimVerificationRow);
  }

  async updateClaimVerification(
    projectId: string,
    claimId: string,
    updates: { status: ClaimVerificationStatus; resolutionNote: string }
  ): Promise<ClaimVerificationRecord | null> {
    const res = await this.pool.query(
      `UPDATE claim_verifications
       SET status = $1, resolution_note = $2, updated_at = NOW()
       WHERE project_id = $3 AND id = $4
       RETURNING *`,
      [updates.status, updates.resolutionNote, projectId, claimId]
    );
    return res.rows[0] ? mapClaimVerificationRow(res.rows[0]) : null;
  }

  async recordGenerationHistory(input: {
    userId: string;
    channelId: string;
    projectId?: string | null;
    taskId?: string | null;
    operation: string;
    providerId?: string | null;
    modelId?: string | null;
    skillId?: string | null;
    status: string;
    isFixture?: boolean;
    inputSummary?: Record<string, unknown>;
    outputSummary?: Record<string, unknown>;
    errorCode?: string | null;
    errorMessage?: string | null;
  }): Promise<GenerationHistoryRecord> {
    const res = await this.pool.query(
      `INSERT INTO generation_history
       (id, user_id, channel_id, project_id, task_id, operation, provider_id, model_id, skill_id,
        status, is_fixture, input_summary_json, output_summary_json, error_code, error_message)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13::jsonb,$14,$15)
       RETURNING *`,
      [
        crypto.randomUUID(),
        input.userId,
        input.channelId,
        input.projectId ?? null,
        input.taskId ?? null,
        input.operation,
        input.providerId ?? null,
        input.modelId ?? null,
        input.skillId ?? null,
        input.status,
        Boolean(input.isFixture),
        JSON.stringify(redactSensitiveData(input.inputSummary ?? {})),
        JSON.stringify(redactSensitiveData(input.outputSummary ?? {})),
        input.errorCode ?? null,
        input.errorMessage ?? null
      ]
    );
    return mapGenerationHistoryRow(res.rows[0]!);
  }

  async listGenerationHistory(
    channelId: string,
    projectId?: string,
    limit = 50
  ): Promise<GenerationHistoryRecord[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const res = projectId
      ? await this.pool.query(
          `SELECT * FROM generation_history WHERE channel_id = $1 AND project_id = $2
           ORDER BY created_at DESC LIMIT $3`,
          [channelId, projectId, safeLimit]
        )
      : await this.pool.query(
          `SELECT * FROM generation_history WHERE channel_id = $1
           ORDER BY created_at DESC LIMIT $2`,
          [channelId, safeLimit]
        );
    return res.rows.map(mapGenerationHistoryRow);
  }

  async getActiveStorageObjectCount(provider?: string): Promise<number> {
    const res = provider
      ? await this.pool.query<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM storage_objects WHERE deleted_at IS NULL AND provider = $1`,
          [provider]
        )
      : await this.pool.query<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM storage_objects WHERE deleted_at IS NULL`
        );
    return Number(res.rows[0]?.count ?? 0);
  }

  async createMediaAsset(input: Parameters<StorageRepository['createMediaAsset']>[0]): Promise<MediaAssetRecord> {
    const id = crypto.randomUUID();
    const res = await this.pool.query(
      `INSERT INTO media_assets (
        id, user_id, channel_id, project_id, script_version_id, storyboard_id, scene_id,
        media_type, asset_role, title, storage_provider, object_key, storage_object_id,
        mime_type, file_extension, size_bytes, checksum_sha256, origin, provider_id,
        source_url, license, retrieved_at, language, voice_identity, duration_ms,
        sample_rate_hz, channels, normalization_meta_json, width, height, subtitle_format,
        encoding, cue_count, validation_status, validation_report_json, status, metadata_json, expires_at
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,
        $20,$21,$22,$23,$24,$25,$26,$27,$28::jsonb,$29,$30,$31,$32,$33,$34,$35::jsonb,$36,$37::jsonb,$38
      ) RETURNING *`,
      [
        id,
        input.userId,
        input.channelId,
        input.projectId,
        input.scriptVersionId ?? null,
        input.storyboardId ?? null,
        input.sceneId,
        input.mediaType,
        input.assetRole,
        input.title,
        input.storageProvider,
        input.objectKey,
        input.storageObjectId ?? null,
        input.mimeType,
        input.fileExtension,
        input.sizeBytes,
        input.checksumSha256,
        input.origin,
        input.providerId,
        input.sourceUrl ?? null,
        input.license,
        input.retrievedAt ?? null,
        input.language ?? null,
        input.voiceIdentity ?? null,
        input.durationMs ?? null,
        input.sampleRateHz ?? null,
        input.channels ?? null,
        input.normalizationMeta ? JSON.stringify(input.normalizationMeta) : null,
        input.width ?? null,
        input.height ?? null,
        input.subtitleFormat ?? null,
        input.encoding ?? null,
        input.cueCount ?? null,
        input.validationStatus,
        input.validationReport ? JSON.stringify(redactSensitiveData(input.validationReport)) : null,
        input.status,
        JSON.stringify(redactSensitiveData(input.metadata ?? {})),
        input.expiresAt ?? null
      ]
    );
    return mapMediaAssetRow(res.rows[0]!);
  }

  async listMediaAssets(
    userId: string,
    filters?: { projectId?: string; channelId?: string; mediaType?: MediaAssetType }
  ): Promise<MediaAssetRecord[]> {
    const clauses = ['user_id = $1', 'deleted_at IS NULL'];
    const params: Array<string> = [userId];
    if (filters?.projectId) {
      params.push(filters.projectId);
      clauses.push(`project_id = $${params.length}`);
    }
    if (filters?.channelId) {
      params.push(filters.channelId);
      clauses.push(`channel_id = $${params.length}`);
    }
    if (filters?.mediaType) {
      params.push(filters.mediaType);
      clauses.push(`media_type = $${params.length}`);
    }
    const res = await this.pool.query(
      `SELECT * FROM media_assets WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC`,
      params
    );
    return res.rows.map(mapMediaAssetRow);
  }

  async getMediaAssetById(userId: string, assetId: string): Promise<MediaAssetRecord | null> {
    const res = await this.pool.query(
      `SELECT * FROM media_assets WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
      [assetId, userId]
    );
    return res.rows[0] ? mapMediaAssetRow(res.rows[0]) : null;
  }

  async updateMediaAsset(
    userId: string,
    assetId: string,
    updates: Parameters<StorageRepository['updateMediaAsset']>[2]
  ): Promise<MediaAssetRecord | null> {
    const existing = await this.getMediaAssetById(userId, assetId);
    if (!existing) return null;
    const res = await this.pool.query(
      `UPDATE media_assets SET
        title = $1, size_bytes = $2, checksum_sha256 = $3, mime_type = $4, file_extension = $5,
        language = $6, duration_ms = $7, subtitle_format = $8, encoding = $9, cue_count = $10,
        validation_status = $11, validation_report_json = $12::jsonb, status = $13,
        metadata_json = $14::jsonb, updated_at = NOW()
       WHERE id = $15 AND user_id = $16 RETURNING *`,
      [
        updates.title ?? existing.title,
        updates.sizeBytes ?? existing.sizeBytes,
        updates.checksumSha256 ?? existing.checksumSha256,
        updates.mimeType ?? existing.mimeType,
        updates.fileExtension ?? existing.fileExtension,
        updates.language !== undefined ? updates.language : existing.language,
        updates.durationMs !== undefined ? updates.durationMs : existing.durationMs,
        updates.subtitleFormat !== undefined ? updates.subtitleFormat : existing.subtitleFormat,
        updates.encoding !== undefined ? updates.encoding : existing.encoding,
        updates.cueCount !== undefined ? updates.cueCount : existing.cueCount,
        updates.validationStatus ?? existing.validationStatus,
        updates.validationReport !== undefined
          ? updates.validationReport
            ? JSON.stringify(redactSensitiveData(updates.validationReport))
            : null
          : existing.validationReport
          ? JSON.stringify(existing.validationReport)
          : null,
        updates.status ?? existing.status,
        JSON.stringify(redactSensitiveData(updates.metadata ?? existing.metadata)),
        assetId,
        userId
      ]
    );
    return res.rows[0] ? mapMediaAssetRow(res.rows[0]) : null;
  }

  async markMediaAssetDeleted(userId: string, assetId: string, deletedAtIso: string): Promise<boolean> {
    const res = await this.pool.query(
      `UPDATE media_assets SET deleted_at = $1, status = 'deleted', updated_at = $1 WHERE id = $2 AND user_id = $3 AND deleted_at IS NULL`,
      [deletedAtIso, assetId, userId]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async createMediaJob(
    input: Parameters<StorageRepository['createMediaJob']>[0]
  ): Promise<{ job: MediaJobRecord; created: boolean }> {
    const existing = await this.pool.query(`SELECT * FROM media_jobs WHERE idempotency_key = $1`, [input.idempotencyKey]);
    if (existing.rows[0]) {
      return { job: mapMediaJobRow(existing.rows[0]), created: false };
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const history: MediaJobStateHistoryEntry[] = input.stateHistory ?? [
      { from: null, to: input.state, at: now, actor: 'api', note: input.errorMessage ?? 'Job registered' }
    ];
    const res = await this.pool.query(
      `INSERT INTO media_jobs (
        id, user_id, channel_id, project_id, script_version_id, storyboard_id, scene_id,
        task_id, job_type, state, idempotency_key, provider_id, requested_format, requested_language,
        input_payload_json, max_retries, timeout_sec, error_code, error_message, state_history_json
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16,$17,$18,$19,$20::jsonb)
      RETURNING *`,
      [
        id,
        input.userId,
        input.channelId,
        input.projectId,
        input.scriptVersionId ?? null,
        input.storyboardId ?? null,
        input.sceneId,
        input.taskId ?? null,
        input.jobType,
        input.state,
        input.idempotencyKey,
        input.providerId,
        input.requestedFormat,
        input.requestedLanguage ?? null,
        JSON.stringify(redactSensitiveData(input.inputPayload ?? {})),
        input.maxRetries ?? 3,
        input.timeoutSec ?? 600,
        input.errorCode ?? null,
        input.errorMessage ? redactString(input.errorMessage) : null,
        JSON.stringify(history)
      ]
    );
    return { job: mapMediaJobRow(res.rows[0]!), created: true };
  }

  async listMediaJobs(
    userId: string,
    filters?: { projectId?: string; state?: MediaJobState }
  ): Promise<MediaJobRecord[]> {
    const clauses = ['user_id = $1'];
    const params: string[] = [userId];
    if (filters?.projectId) {
      params.push(filters.projectId);
      clauses.push(`project_id = $${params.length}`);
    }
    if (filters?.state) {
      params.push(filters.state);
      clauses.push(`state = $${params.length}`);
    }
    const res = await this.pool.query(
      `SELECT * FROM media_jobs WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC`,
      params
    );
    return res.rows.map(mapMediaJobRow);
  }

  async getMediaJobById(userId: string, jobId: string): Promise<MediaJobRecord | null> {
    const res = await this.pool.query(`SELECT * FROM media_jobs WHERE id = $1 AND user_id = $2`, [jobId, userId]);
    return res.rows[0] ? mapMediaJobRow(res.rows[0]) : null;
  }

  async getMediaJobByIdInternal(jobId: string): Promise<MediaJobRecord | null> {
    const res = await this.pool.query(`SELECT * FROM media_jobs WHERE id = $1`, [jobId]);
    return res.rows[0] ? mapMediaJobRow(res.rows[0]) : null;
  }

  async transitionMediaJob(
    userId: string,
    jobId: string,
    nextState: MediaJobState,
    options: Parameters<StorageRepository['transitionMediaJob']>[3]
  ): Promise<MediaJobRecord | null> {
    const existing = await this.getMediaJobById(userId, jobId);
    if (!existing) return null;
    assertValidMediaJobTransition(existing.state, nextState);
    const now = new Date().toISOString();
    const history: MediaJobStateHistoryEntry[] = [
      ...existing.stateHistory,
      { from: existing.state, to: nextState, at: now, actor: options.actor, note: options.note }
    ];
    const res = await this.pool.query(
      `UPDATE media_jobs SET
        state = $1, output_asset_id = $2, retry_count = $3, lease_owner = NULL, lease_expires_at = NULL,
        error_code = $4, error_message = $5, verification_report_json = $6::jsonb,
        state_history_json = $7::jsonb, updated_at = NOW()
       WHERE id = $8 AND user_id = $9 RETURNING *`,
      [
        nextState,
        options.outputAssetId !== undefined ? options.outputAssetId : existing.outputAssetId,
        options.incrementRetry ? existing.retryCount + 1 : existing.retryCount,
        options.errorCode !== undefined ? options.errorCode : existing.errorCode,
        options.errorMessage !== undefined
          ? options.errorMessage
            ? redactString(options.errorMessage)
            : null
          : existing.errorMessage,
        options.verificationReport !== undefined
          ? options.verificationReport
            ? JSON.stringify(redactSensitiveData(options.verificationReport))
            : null
          : existing.verificationReport
          ? JSON.stringify(existing.verificationReport)
          : null,
        JSON.stringify(history),
        jobId,
        userId
      ]
    );
    return res.rows[0] ? mapMediaJobRow(res.rows[0]) : null;
  }

  async reclaimExpiredMediaJobLeases(): Promise<number> {
    const expired = await this.pool.query(
      `SELECT * FROM media_jobs WHERE state IN ('PROCESSING', 'VALIDATING') AND lease_expires_at IS NOT NULL AND lease_expires_at < NOW()`
    );
    let reclaimed = 0;
    const now = new Date().toISOString();
    for (const raw of expired.rows) {
      const job = mapMediaJobRow(raw);
      const nextRetry = job.retryCount + 1;
      const nextState: MediaJobState = nextRetry >= job.maxRetries ? 'FAILED' : 'QUEUED';
      const history: MediaJobStateHistoryEntry[] = [
        ...job.stateHistory,
        {
          from: job.state,
          to: nextState,
          at: now,
          actor: 'lease_reclaimer',
          note: nextState === 'FAILED' ? 'Lease expired; max retries exhausted' : 'Lease expired; requeued'
        }
      ];
      await this.pool.query(
        `UPDATE media_jobs SET state = $1, retry_count = $2, lease_owner = NULL, lease_expires_at = NULL,
         error_code = 'JOB_TIMEOUT', error_message = $3, state_history_json = $4::jsonb, updated_at = NOW()
         WHERE id = $5`,
        [
          nextState,
          nextRetry,
          nextState === 'FAILED' ? 'Worker lease expired after max retries' : 'Worker lease expired; requeued',
          JSON.stringify(history),
          job.id
        ]
      );
      reclaimed++;
    }
    return reclaimed;
  }

  async claimNextQueuedMediaJob(workerId: string, leaseSeconds: number): Promise<MediaJobRecord | null> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const pick = await client.query(
        `SELECT * FROM media_jobs WHERE state = 'QUEUED' ORDER BY created_at ASC LIMIT 1 FOR UPDATE SKIP LOCKED`
      );
      if (!pick.rows[0]) {
        await client.query('COMMIT');
        return null;
      }
      const job = mapMediaJobRow(pick.rows[0]);
      const now = new Date().toISOString();
      const leaseExpiresAt = new Date(Date.now() + leaseSeconds * 1000).toISOString();
      const history: MediaJobStateHistoryEntry[] = [
        ...job.stateHistory,
        { from: 'QUEUED', to: 'PROCESSING', at: now, actor: workerId, note: `Leased for ${leaseSeconds}s` }
      ];
      const updated = await client.query(
        `UPDATE media_jobs SET state = 'PROCESSING', lease_owner = $1, lease_expires_at = $2,
         state_history_json = $3::jsonb, updated_at = NOW() WHERE id = $4 RETURNING *`,
        [workerId, leaseExpiresAt, JSON.stringify(history), job.id]
      );
      await client.query('COMMIT');
      return mapMediaJobRow(updated.rows[0]!);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async renewMediaJobLease(
    jobId: string,
    workerId: string,
    leaseSeconds: number,
    progressNote?: string
  ) {
    const job = await this.getMediaJobByIdInternal(jobId);
    if (!job) return { status: 'not_found' as const };
    if (job.state !== 'PROCESSING' && job.state !== 'VALIDATING') {
      return { status: 'invalid_state' as const, currentState: job.state };
    }
    if (job.leaseOwner !== workerId) {
      return { status: 'lease_ownership_mismatch' as const, currentOwner: job.leaseOwner };
    }
    const now = new Date().toISOString();
    const leaseExpiresAt = new Date(Date.now() + leaseSeconds * 1000).toISOString();
    const history: MediaJobStateHistoryEntry[] = progressNote
      ? [...job.stateHistory, { from: job.state, to: job.state, at: now, actor: workerId, note: progressNote }]
      : job.stateHistory;
    const res = await this.pool.query(
      `UPDATE media_jobs SET lease_expires_at = $1, state_history_json = $2::jsonb, updated_at = NOW() WHERE id = $3 RETURNING *`,
      [leaseExpiresAt, JSON.stringify(history), jobId]
    );
    return { status: 'updated' as const, job: mapMediaJobRow(res.rows[0]!) };
  }

  async completeLeasedMediaJob(
    jobId: string,
    workerId: string,
    targetState: 'READY' | 'FAILED' | 'BLOCKED',
    options: Parameters<StorageRepository['completeLeasedMediaJob']>[3]
  ) {
    const job = await this.getMediaJobByIdInternal(jobId);
    if (!job) return { status: 'not_found' as const };
    if (job.state !== 'PROCESSING' && job.state !== 'VALIDATING') {
      return { status: 'invalid_state' as const, currentState: job.state };
    }
    if (job.leaseOwner !== workerId) {
      return { status: 'lease_ownership_mismatch' as const, currentOwner: job.leaseOwner };
    }

    if (targetState === 'READY') {
      if (!options.outputAssetId) return { status: 'missing_valid_output' as const };
      const asset = await this.getMediaAssetById(job.userId, options.outputAssetId);
      if (!asset || asset.validationStatus !== 'valid' || asset.status !== 'ready') {
        return { status: 'missing_valid_output' as const };
      }
    }

    const now = new Date().toISOString();
    let finalState: MediaJobState = targetState;
    let nextRetry = job.retryCount;
    const history: MediaJobStateHistoryEntry[] = [...job.stateHistory];

    if (targetState === 'READY') {
      history.push({ from: job.state, to: 'VALIDATING', at: now, actor: workerId, note: 'Validating output asset' });
      history.push({ from: 'VALIDATING', to: 'READY', at: now, actor: workerId, note: 'Verified valid asset' });
    } else if (targetState === 'FAILED' && options.retryable && job.retryCount + 1 < job.maxRetries) {
      nextRetry = job.retryCount + 1;
      history.push({ from: job.state, to: 'FAILED', at: now, actor: workerId, note: options.errorMessage ?? 'Worker failed' });
      finalState = 'QUEUED';
      history.push({ from: 'FAILED', to: 'QUEUED', at: now, actor: 'retry_policy', note: `Retry ${nextRetry}/${job.maxRetries}` });
    } else {
      if (targetState === 'FAILED') nextRetry = job.retryCount + 1;
      history.push({ from: job.state, to: targetState, at: now, actor: workerId, note: options.errorMessage ?? targetState });
    }

    const res = await this.pool.query(
      `UPDATE media_jobs SET
        state = $1, output_asset_id = $2, retry_count = $3, lease_owner = NULL, lease_expires_at = NULL,
        error_code = $4, error_message = $5, verification_report_json = $6::jsonb,
        state_history_json = $7::jsonb, updated_at = NOW()
       WHERE id = $8 RETURNING *`,
      [
        finalState,
        options.outputAssetId ?? job.outputAssetId,
        nextRetry,
        options.errorCode ?? null,
        options.errorMessage ? redactString(options.errorMessage) : null,
        JSON.stringify(redactSensitiveData(options.verificationReport)),
        JSON.stringify(history),
        jobId
      ]
    );
    return { status: 'updated' as const, job: mapMediaJobRow(res.rows[0]!) };
  }

  async recordMediaGenerationHistory(
    input: Parameters<StorageRepository['recordMediaGenerationHistory']>[0]
  ): Promise<MediaGenerationHistoryRecord> {
    const id = crypto.randomUUID();
    const res = await this.pool.query(
      `INSERT INTO media_generation_history (
        id, user_id, channel_id, project_id, media_job_id, media_asset_id,
        operation, provider_id, origin, status, details_json, error_code, error_message
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13) RETURNING *`,
      [
        id,
        input.userId,
        input.channelId,
        input.projectId,
        input.mediaJobId ?? null,
        input.mediaAssetId ?? null,
        input.operation,
        input.providerId,
        input.origin,
        input.status,
        JSON.stringify(redactSensitiveData(input.details ?? {})),
        input.errorCode ?? null,
        input.errorMessage ? redactString(input.errorMessage) : null
      ]
    );
    return mapMediaGenerationHistoryRow(res.rows[0]!);
  }

  async listMediaGenerationHistory(
    userId: string,
    filters?: { channelId?: string; projectId?: string; limit?: number }
  ): Promise<MediaGenerationHistoryRecord[]> {
    const safeLimit = Math.min(Math.max(filters?.limit ?? 50, 1), 200);
    const clauses = ['user_id = $1'];
    const params: Array<string | number> = [userId];
    if (filters?.channelId) {
      params.push(filters.channelId);
      clauses.push(`channel_id = $${params.length}`);
    }
    if (filters?.projectId) {
      params.push(filters.projectId);
      clauses.push(`project_id = $${params.length}`);
    }
    params.push(safeLimit);
    const res = await this.pool.query(
      `SELECT * FROM media_generation_history WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT $${params.length}`,
      params
    );
    return res.rows.map(mapMediaGenerationHistoryRow);
  }

  async countQueuedRenderJobs(): Promise<number> {
    const res = await this.pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM video_render_jobs WHERE state = 'QUEUED'`
    );
    return Number(res.rows[0]?.count ?? 0);
  }

  async countActiveRenderJobs(userId: string): Promise<number> {
    const res = await this.pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM video_render_jobs WHERE user_id = $1 AND state IN ('QUEUED', 'PLANNED', 'PROCESSING', 'VALIDATING')`,
      [userId]
    );
    return Number(res.rows[0]?.count ?? 0);
  }

  async createRenderJob(
    input: Parameters<StorageRepository['createRenderJob']>[0]
  ): Promise<{ job: RenderJobRecord; created: boolean }> {
    const existing = await this.pool.query(`SELECT * FROM video_render_jobs WHERE idempotency_key = $1`, [input.idempotencyKey]);
    if (existing.rows[0]) return { job: mapRenderJobRow(existing.rows[0]), created: false };

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const stageLabel = input.stageLabel ?? (input.state === 'BLOCKED' ? 'Blocked' : 'Queued for cloud worker');
    const history: MediaJobStateHistoryEntry[] = [
      { from: null, to: input.state, at: now, actor: 'api', note: input.errorMessage ?? stageLabel }
    ];
    const res = await this.pool.query(
      `INSERT INTO video_render_jobs (
        id, user_id, channel_id, project_id, task_id, idempotency_key, state, profile, format,
        output_origin, manifest_json, input_asset_ids_json, max_retries, error_code, error_message,
        state_history_json, is_remote_cloud_verified, stage_label
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13,$14,$15,$16::jsonb,FALSE,$17)
      RETURNING *`,
      [
        id,
        input.userId,
        input.channelId,
        input.projectId,
        input.taskId ?? null,
        input.idempotencyKey,
        input.state,
        input.profile,
        input.format,
        input.outputOrigin,
        JSON.stringify(input.manifest),
        JSON.stringify(input.inputAssetIds),
        input.maxRetries ?? 2,
        input.errorCode ?? null,
        input.errorMessage ? redactString(input.errorMessage) : null,
        JSON.stringify(history),
        stageLabel
      ]
    );
    return { job: mapRenderJobRow(res.rows[0]!), created: true };
  }

  async listRenderJobs(
    userId: string,
    filters?: { projectId?: string; state?: MediaJobState }
  ): Promise<RenderJobRecord[]> {
    const clauses = ['user_id = $1'];
    const params: string[] = [userId];
    if (filters?.projectId) {
      params.push(filters.projectId);
      clauses.push(`project_id = $${params.length}`);
    }
    if (filters?.state) {
      params.push(filters.state);
      clauses.push(`state = $${params.length}`);
    }
    const res = await this.pool.query(
      `SELECT * FROM video_render_jobs WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC`,
      params
    );
    return res.rows.map(mapRenderJobRow);
  }

  async getRenderJobById(userId: string, jobId: string): Promise<RenderJobRecord | null> {
    const res = await this.pool.query(`SELECT * FROM video_render_jobs WHERE id = $1 AND user_id = $2`, [jobId, userId]);
    return res.rows[0] ? mapRenderJobRow(res.rows[0]) : null;
  }

  async getRenderJobByIdInternal(jobId: string): Promise<RenderJobRecord | null> {
    const res = await this.pool.query(`SELECT * FROM video_render_jobs WHERE id = $1`, [jobId]);
    return res.rows[0] ? mapRenderJobRow(res.rows[0]) : null;
  }

  async transitionRenderJob(
    userId: string,
    jobId: string,
    nextState: MediaJobState,
    options: Parameters<StorageRepository['transitionRenderJob']>[3]
  ): Promise<RenderJobRecord | null> {
    const existing = await this.getRenderJobById(userId, jobId);
    if (!existing) return null;
    assertValidMediaJobTransition(existing.state, nextState);
    const now = new Date().toISOString();
    const history: MediaJobStateHistoryEntry[] = [
      ...existing.stateHistory,
      { from: existing.state, to: nextState, at: now, actor: options.actor, note: options.note }
    ];
    const res = await this.pool.query(
      `UPDATE video_render_jobs SET
        state = $1, retry_count = $2, worker_id = NULL, lease_expires_at = NULL,
        error_code = $3, error_message = $4, stage_label = $5, state_history_json = $6::jsonb, updated_at = NOW()
       WHERE id = $7 AND user_id = $8 RETURNING *`,
      [
        nextState,
        options.incrementRetry ? existing.retryCount + 1 : existing.retryCount,
        options.errorCode !== undefined ? options.errorCode : existing.errorCode,
        options.errorMessage !== undefined
          ? options.errorMessage
            ? redactString(options.errorMessage)
            : null
          : existing.errorMessage,
        options.stageLabel ?? nextState,
        JSON.stringify(history),
        jobId,
        userId
      ]
    );
    return res.rows[0] ? mapRenderJobRow(res.rows[0]) : null;
  }

  async reclaimExpiredRenderJobLeases(nowIso = new Date().toISOString()): Promise<RenderJobRecord[]> {
    const expired = await this.pool.query(
      `SELECT * FROM video_render_jobs WHERE state IN ('PROCESSING', 'VALIDATING') AND lease_expires_at IS NOT NULL AND lease_expires_at < $1`,
      [nowIso]
    );
    const reclaimedJobs: RenderJobRecord[] = [];
    for (const raw of expired.rows) {
      const job = mapRenderJobRow(raw);
      const nextRetry = job.retryCount + 1;
      const nextState: MediaJobState = nextRetry >= job.maxRetries ? 'FAILED' : 'QUEUED';
      const history: MediaJobStateHistoryEntry[] = [
        ...job.stateHistory,
        {
          from: job.state,
          to: nextState,
          at: nowIso,
          actor: 'lease_reclaimer',
          note: nextState === 'FAILED' ? 'Render lease expired; max retries reached' : 'Render lease expired; requeued'
        }
      ];
      const updated = await this.pool.query(
        `UPDATE video_render_jobs SET state = $1, retry_count = $2, worker_id = NULL, lease_expires_at = NULL,
         error_code = 'RENDER_TIMEOUT', error_message = $3, stage_label = $4, state_history_json = $5::jsonb, updated_at = NOW()
         WHERE id = $6 RETURNING *`,
        [
          nextState,
          nextRetry,
          nextState === 'FAILED' ? 'Render worker lease expired after max retries' : 'Render worker lease expired; requeued',
          nextState === 'FAILED' ? 'Failed (timeout)' : 'Queued for retry',
          JSON.stringify(history),
          job.id
        ]
      );
      if (job.taskId) {
        await this.pool.query(
          `UPDATE tasks SET state = $1, leased_by_worker_id = NULL, lease_expires_at = NULL,
           error_info = $2, updated_at = NOW() WHERE id = $3 AND state IN ('RUNNING', 'RENDERING', 'QUEUED')`,
          [
            nextState === 'FAILED' ? 'FAILED' : 'QUEUED',
            nextState === 'FAILED' ? 'Render worker lease expired after max retries' : 'Render worker lease expired; requeued',
            job.taskId
          ]
        );
      }
      if (updated.rows[0]) {
        reclaimedJobs.push(mapRenderJobRow(updated.rows[0]));
      }
    }
    return reclaimedJobs;
  }

  async claimNextQueuedRenderJob(workerId: string, leaseSeconds: number): Promise<RenderJobRecord | null> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const pick = await client.query(
        `SELECT * FROM video_render_jobs WHERE state = 'QUEUED' ORDER BY created_at ASC LIMIT 1 FOR UPDATE SKIP LOCKED`
      );
      if (!pick.rows[0]) {
        await client.query('COMMIT');
        return null;
      }
      const job = mapRenderJobRow(pick.rows[0]);
      const now = new Date().toISOString();
      const leaseExpiresAt = new Date(Date.now() + leaseSeconds * 1000).toISOString();
      const history: MediaJobStateHistoryEntry[] = [
        ...job.stateHistory,
        { from: 'QUEUED', to: 'PROCESSING', at: now, actor: workerId, note: `Leased for ${leaseSeconds}s` }
      ];
      const updated = await client.query(
        `UPDATE video_render_jobs SET state = 'PROCESSING', worker_id = $1, lease_expires_at = $2,
         started_at = COALESCE(started_at, NOW()), stage_label = 'Claimed by worker',
         state_history_json = $3::jsonb, updated_at = NOW() WHERE id = $4 RETURNING *`,
        [workerId, leaseExpiresAt, JSON.stringify(history), job.id]
      );
      if (job.taskId) {
        await client.query(
          `UPDATE tasks SET state = 'RUNNING', leased_by_worker_id = $1, lease_expires_at = $2, heartbeat_at = $3, updated_at = NOW()
           WHERE id = $4 AND state IN ('QUEUED', 'RETRY_PENDING')`,
          [workerId, leaseExpiresAt, now, job.taskId]
        );
      }
      await client.query('COMMIT');
      return mapRenderJobRow(updated.rows[0]!);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async renewRenderJobLease(
    jobId: string,
    workerId: string,
    leaseSeconds: number,
    stageLabel?: string
  ) {
    const job = await this.getRenderJobByIdInternal(jobId);
    if (!job) return { status: 'not_found' as const };
    if (job.state !== 'PROCESSING' && job.state !== 'VALIDATING') {
      return { status: 'invalid_state' as const, currentState: job.state };
    }
    if (job.workerId !== workerId) {
      return { status: 'lease_ownership_mismatch' as const, currentOwner: job.workerId };
    }
    if (job.leaseExpiresAt && Date.parse(job.leaseExpiresAt) < Date.now()) {
      return { status: 'lease_expired' as const, expiredAt: job.leaseExpiresAt };
    }
    const now = new Date().toISOString();
    const leaseExpiresAt = new Date(Date.now() + leaseSeconds * 1000).toISOString();
    const history: MediaJobStateHistoryEntry[] = stageLabel
      ? [...job.stateHistory, { from: job.state, to: job.state, at: now, actor: workerId, note: stageLabel }]
      : job.stateHistory;
    const res = await this.pool.query(
      `UPDATE video_render_jobs SET lease_expires_at = $1, stage_label = COALESCE($2, stage_label),
       state_history_json = $3::jsonb, updated_at = NOW() WHERE id = $4 RETURNING *`,
      [leaseExpiresAt, stageLabel ?? null, JSON.stringify(history), jobId]
    );
    return { status: 'updated' as const, job: mapRenderJobRow(res.rows[0]!) };
  }

  async completeLeasedRenderJob(
    jobId: string,
    workerId: string,
    targetState: 'READY' | 'FAILED' | 'BLOCKED',
    options: Parameters<StorageRepository['completeLeasedRenderJob']>[3]
  ) {
    const job = await this.getRenderJobByIdInternal(jobId);
    if (!job) return { status: 'not_found' as const };
    if (job.state !== 'PROCESSING' && job.state !== 'VALIDATING') {
      return { status: 'invalid_state' as const, currentState: job.state };
    }
    if (job.workerId !== workerId) {
      return { status: 'lease_ownership_mismatch' as const, currentOwner: job.workerId };
    }
    if (job.leaseExpiresAt && Date.parse(job.leaseExpiresAt) < Date.now()) {
      return { status: 'lease_expired' as const, expiredAt: job.leaseExpiresAt };
    }

    let outputStorageObjectId: string | null = job.outputStorageObjectId;
    let outputObjectKey: string | null = job.outputObjectKey;
    let verifiedChecksum: string | null = options.outputChecksumSha256 ?? job.outputChecksumSha256;

    if (targetState === 'READY') {
      if (!options.outputAssetId) {
        return { status: 'qa_validation_required' as const, reason: 'READY requires an existing outputAssetId' };
      }
      if (!options.ffprobeReport || !options.ffprobeReport.passed) {
        return { status: 'qa_validation_required' as const, reason: 'READY requires a passing FFprobe QA report' };
      }
      const asset = await this.getMediaAssetById(job.userId, options.outputAssetId);
      if (!asset || asset.validationStatus !== 'valid' || asset.status !== 'ready') {
        return { status: 'qa_validation_required' as const, reason: 'Output asset record missing or not validated' };
      }
      if (!options.outputChecksumSha256 || asset.checksumSha256 !== options.outputChecksumSha256) {
        return { status: 'qa_validation_required' as const, reason: 'Output SHA-256 checksum mismatch' };
      }
      outputStorageObjectId = asset.storageObjectId;
      outputObjectKey = asset.objectKey;
      verifiedChecksum = asset.checksumSha256;
    }

    const now = new Date().toISOString();
    let finalState: MediaJobState = targetState;
    let nextRetry = job.retryCount;
    const history: MediaJobStateHistoryEntry[] = [...job.stateHistory];

    if (targetState === 'READY') {
      history.push({ from: job.state, to: 'VALIDATING', at: now, actor: workerId, note: 'Running FFprobe QA verification' });
      history.push({ from: 'VALIDATING', to: 'READY', at: now, actor: workerId, note: 'FFprobe QA passed & checksum verified' });
    } else if (targetState === 'FAILED' && options.retryable && job.retryCount + 1 < job.maxRetries) {
      nextRetry = job.retryCount + 1;
      history.push({ from: job.state, to: 'FAILED', at: now, actor: workerId, note: options.errorMessage ?? 'Render failed' });
      finalState = 'QUEUED';
      history.push({ from: 'FAILED', to: 'QUEUED', at: now, actor: 'retry_policy', note: `Retry ${nextRetry}/${job.maxRetries}` });
    } else {
      if (targetState === 'FAILED') nextRetry = job.retryCount + 1;
      history.push({ from: job.state, to: targetState, at: now, actor: workerId, note: options.errorMessage ?? targetState });
    }

    const isRemote =
      Boolean(options.resourceUsage?.isRemoteCloudExecution) &&
      options.resourceUsage?.executionEnvironment === 'github-actions-ubuntu-latest';
    const wallMs = options.resourceUsage?.wallTimeMs ?? (job.startedAt ? Date.now() - Date.parse(job.startedAt) : null);

    const res = await this.pool.query(
      `UPDATE video_render_jobs SET
        state = $1, retry_count = $2, lease_expires_at = NULL, completed_at = $3, render_duration_ms = $4,
        output_asset_id = $5, output_storage_object_id = $6, output_object_key = $7, output_checksum_sha256 = $8,
        preview_asset_id = $9, thumbnail_asset_id = $10, subtitle_sidecar_asset_id = $11,
        ffprobe_report_json = $12::jsonb, resource_usage_json = $13::jsonb, error_code = $14, error_message = $15,
        state_history_json = $16::jsonb, is_remote_cloud_verified = $17, stage_label = $18, updated_at = NOW()
       WHERE id = $19 RETURNING *`,
      [
        finalState,
        nextRetry,
        finalState === 'READY' || finalState === 'FAILED' || finalState === 'BLOCKED' ? now : null,
        wallMs,
        options.outputAssetId ?? job.outputAssetId,
        outputStorageObjectId,
        outputObjectKey,
        verifiedChecksum,
        options.previewAssetId ?? job.previewAssetId,
        options.thumbnailAssetId ?? job.thumbnailAssetId,
        options.subtitleSidecarAssetId ?? job.subtitleSidecarAssetId,
        options.ffprobeReport ? JSON.stringify(redactSensitiveData(options.ffprobeReport)) : null,
        options.resourceUsage ? JSON.stringify(redactSensitiveData(options.resourceUsage)) : null,
        options.errorCode ?? null,
        options.errorMessage ? redactString(options.errorMessage) : null,
        JSON.stringify(history),
        finalState === 'READY' && isRemote,
        options.stageLabel ?? (finalState === 'READY' ? 'Completed & FFprobe Verified' : finalState === 'QUEUED' ? 'Queued for retry' : finalState),
        jobId
      ]
    );
    return { status: 'updated' as const, job: mapRenderJobRow(res.rows[0]!) };
  }

  async getTaskEvents(taskId: string): Promise<TaskEventRecord[]> {
    const res = await this.pool.query(`SELECT * FROM job_events WHERE task_id = $1 ORDER BY timestamp ASC`, [taskId]);
    return res.rows.map(mapTaskEventRow);
  }

  async getOverviewForUser(userId: string): Promise<DashboardOverviewResponse> {
    const [channels, tasks, workers, secRes] = await Promise.all([
      this.listChannelsByUser(userId),
      this.listTasksByUser(userId),
      this.listWorkers(),
      this.pool.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM security_events`)
    ]);

    return {
      channels,
      taskSummary: {
        queued: tasks.filter((t) => t.state === 'QUEUED').length,
        running: tasks.filter((t) =>
          ['PLANNED', 'RUNNING', 'RESEARCHING', 'GENERATING', 'RENDERING', 'QUALITY_CHECK', 'UPLOADING'].includes(t.state)
        ).length,
        waitingApproval: tasks.filter((t) => t.state === 'WAITING_FOR_APPROVAL').length,
        completed: tasks.filter((t) => t.state === 'PUBLISHED' || t.state === 'ANALYZED').length,
        failed: tasks.filter((t) => t.state === 'FAILED' || t.state === 'BLOCKED').length,
        total: tasks.length
      },
      recentTasks: tasks.slice(0, 10),
      workers,
      recentSecurityEventsCount: Number(secRes.rows[0]?.count ?? 0),
      moduleStatuses: PHASE1_MODULE_STATUSES
    };
  }

  async getAutopilotPolicy(userId: string, channelId: string): Promise<AutopilotPolicy | null> {
    const ch = await this.getChannelById(userId, channelId);
    if (!ch) return null;
    const res = await this.pool.query<{ autopilot_policy_json: unknown }>(
      `SELECT autopilot_policy_json FROM automation_settings WHERE channel_id = $1`,
      [channelId]
    );
    const raw = parseJsonColumn<Record<string, unknown>>(res.rows[0]?.autopilot_policy_json, {});
    return AutopilotPolicySchema.parse({
      defaultLanguage: ch.language === 'Hindi' ? 'hi' : 'en',
      ...raw
    });
  }

  async saveAutopilotPolicy(
    userId: string,
    channelId: string,
    policy: AutopilotPolicy
  ): Promise<AutopilotPolicy | null> {
    const ch = await this.getChannelById(userId, channelId);
    if (!ch) return null;
    const normalized = AutopilotPolicySchema.parse(policy);
    await this.pool.query(
      `UPDATE automation_settings SET autopilot_policy_json = $1::jsonb, paused_reason = COALESCE($2, paused_reason), updated_at = NOW()
       WHERE channel_id = $3`,
      [JSON.stringify(normalized), normalized.pausedReason ?? null, channelId]
    );
    return normalized;
  }

  async getYoutubeQuotaBreakdown(sinceIso: string) {
    const [genRes, uploadRes, failRes] = await Promise.all([
      this.pool.query<{ total: string }>(
        `SELECT COALESCE(SUM(units), 0)::text AS total FROM api_quota_usage WHERE provider = 'youtube_data_api_v3' AND recorded_at >= $1`,
        [sinceIso]
      ),
      this.pool.query<{ total: string }>(
        `SELECT COALESCE(SUM(units), 0)::text AS total FROM api_quota_usage WHERE provider = 'youtube_videos_insert_bucket' AND recorded_at >= $1`,
        [sinceIso]
      ),
      this.pool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM youtube_upload_attempts WHERE status IN ('failed', 'interrupted') AND started_at >= $1`,
        [sinceIso]
      )
    ]);
    return {
      generalUnitsUsed: Number(genRes.rows[0]?.total ?? 0),
      uploadCallsToday: Number(uploadRes.rows[0]?.total ?? 0),
      failedUploadAttemptsToday: Number(failRes.rows[0]?.count ?? 0)
    };
  }

  async countQueuedUploadJobs(): Promise<number> {
    const res = await this.pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM youtube_upload_jobs WHERE paused = FALSE AND state IN ('QUEUED', 'UPLOAD_RESUMING')`
    );
    return Number(res.rows[0]?.count ?? 0);
  }

  async countChannelUploadsSince(channelId: string, sinceIso: string): Promise<number> {
    const res = await this.pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM youtube_upload_jobs
       WHERE channel_id = $1 AND created_at >= $2
       AND state IN ('QUEUED','VALIDATING','WAITING_FOR_APPROVAL','AUTHORIZING','UPLOAD_INITIALIZING','UPLOADING','UPLOAD_INTERRUPTED','UPLOAD_RESUMING','UPLOAD_VERIFICATION','UPLOADED_PRIVATE','SCHEDULED','PUBLISHED')`,
      [channelId, sinceIso]
    );
    return Number(res.rows[0]?.count ?? 0);
  }

  async createYoutubeUploadJob(
    input: Parameters<StorageRepository['createYoutubeUploadJob']>[0]
  ): Promise<{ job: YoutubeUploadJobRecord; created: boolean }> {
    const existing = await this.pool.query(`SELECT * FROM youtube_upload_jobs WHERE idempotency_key = $1`, [
      input.idempotencyKey
    ]);
    if (existing.rows[0]) return { job: mapYoutubeUploadJobRow(existing.rows[0]), created: false };

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const history: YoutubeUploadJobRecord['stateHistory'] = [
      { from: null, to: input.state, at: now, actor: input.userId, note: input.note ?? 'Upload job created' }
    ];
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const res = await client.query(
        `INSERT INTO youtube_upload_jobs (
          id, user_id, channel_id, verified_youtube_channel_id, project_id, render_job_id,
          output_asset_id, thumbnail_asset_id, task_id, idempotency_key, state, publishing_mode,
          metadata_json, metadata_revision, approved_by_user_id, approved_at, total_bytes, chunk_size_bytes,
          privacy_status, scheduled_publish_at, timezone, error_code, error_message, state_history_json
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,1,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23::jsonb)
        RETURNING *`,
        [
          id,
          input.userId,
          input.channelId,
          input.verifiedYoutubeChannelId,
          input.projectId,
          input.renderJobId,
          input.outputAssetId,
          input.thumbnailAssetId,
          input.taskId ?? null,
          input.idempotencyKey,
          input.state,
          input.publishingMode,
          JSON.stringify(input.metadata),
          input.approvedByUserId ?? null,
          input.approvedAt ?? null,
          input.totalBytes,
          input.chunkSizeBytes,
          input.metadata.privacyStatus,
          input.metadata.publishAt ?? null,
          input.metadata.timezone,
          input.errorCode ?? null,
          input.errorMessage ? redactString(input.errorMessage) : null,
          JSON.stringify(history)
        ]
      );
      await client.query(
        `INSERT INTO youtube_upload_events (id, upload_job_id, from_state, to_state, actor, note, details_json)
         VALUES ($1, $2, NULL, $3, $4, $5, $6::jsonb)`,
        [crypto.randomUUID(), id, input.state, input.userId, input.note ?? 'Upload job created', JSON.stringify({ renderJobId: input.renderJobId })]
      );
      await client.query('COMMIT');
      return { job: mapYoutubeUploadJobRow(res.rows[0]!), created: true };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async listYoutubeUploadJobs(
    userId: string,
    filters?: { channelId?: string; projectId?: string; state?: UploadJobState }
  ): Promise<YoutubeUploadJobRecord[]> {
    const clauses = ['user_id = $1'];
    const params: string[] = [userId];
    if (filters?.channelId) {
      params.push(filters.channelId);
      clauses.push(`channel_id = $${params.length}`);
    }
    if (filters?.projectId) {
      params.push(filters.projectId);
      clauses.push(`project_id = $${params.length}`);
    }
    if (filters?.state) {
      params.push(filters.state);
      clauses.push(`state = $${params.length}`);
    }
    const res = await this.pool.query(
      `SELECT * FROM youtube_upload_jobs WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC`,
      params
    );
    return res.rows.map(mapYoutubeUploadJobRow);
  }

  async getYoutubeUploadJobById(userId: string, jobId: string): Promise<YoutubeUploadJobRecord | null> {
    const res = await this.pool.query(`SELECT * FROM youtube_upload_jobs WHERE id = $1 AND user_id = $2`, [jobId, userId]);
    return res.rows[0] ? mapYoutubeUploadJobRow(res.rows[0]) : null;
  }

  async getYoutubeUploadJobByIdInternal(jobId: string): Promise<YoutubeUploadJobRecord | null> {
    const res = await this.pool.query(`SELECT * FROM youtube_upload_jobs WHERE id = $1`, [jobId]);
    return res.rows[0] ? mapYoutubeUploadJobRow(res.rows[0]) : null;
  }

  async getYoutubeUploadJobEncryptedSession(jobId: string): Promise<string | null> {
    const res = await this.pool.query<{ resumable_session_encrypted: string | null }>(
      `SELECT resumable_session_encrypted FROM youtube_upload_jobs WHERE id = $1`,
      [jobId]
    );
    return res.rows[0]?.resumable_session_encrypted ?? null;
  }

  async updateYoutubeUploadMetadata(
    userId: string,
    jobId: string,
    metadata: YoutubeMetadataInput
  ): Promise<YoutubeUploadJobRecord | null> {
    const existing = await this.getYoutubeUploadJobById(userId, jobId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const hadApproval = Boolean(existing.approvedAt || existing.approvedByUserId || existing.approvalSnapshotHash);
    const revertToWaiting =
      existing.publishingMode === 'approval' &&
      !existing.youtubeVideoId &&
      (existing.state === 'QUEUED' ||
        existing.state === 'VALIDATING' ||
        existing.state === 'AUTHORIZING' ||
        existing.state === 'UPLOAD_INTERRUPTED' ||
        existing.state === 'UPLOAD_RESUMING');
    const nextState: UploadJobState = revertToWaiting ? 'WAITING_FOR_APPROVAL' : existing.state;
    const nextHistory: YoutubeUploadJobRecord['stateHistory'] = revertToWaiting
      ? [
          ...existing.stateHistory,
          {
            from: existing.state,
            to: 'WAITING_FOR_APPROVAL',
            at: now,
            actor: userId,
            note: 'Previous approval invalidated due to material metadata update'
          }
        ]
      : existing.stateHistory;

    const res = await this.pool.query(
      `UPDATE youtube_upload_jobs SET
         metadata_json = $1::jsonb,
         metadata_revision = metadata_revision + 1,
         thumbnail_asset_id = $2,
         privacy_status = $3,
         scheduled_publish_at = $4,
         timezone = $5,
         approved_by_user_id = NULL,
         approved_at = NULL,
         approval_snapshot_hash = NULL,
         approval_token_hash = NULL,
         approval_token_used_at = NULL,
         state = $6,
         worker_id = CASE WHEN $7::boolean THEN NULL ELSE worker_id END,
         lease_expires_at = CASE WHEN $7::boolean THEN NULL ELSE lease_expires_at END,
         state_history_json = $8::jsonb,
         updated_at = NOW()
       WHERE id = $9 AND user_id = $10 RETURNING *`,
      [
        JSON.stringify(metadata),
        metadata.thumbnailAssetId ?? null,
        metadata.privacyStatus,
        metadata.publishAt ?? null,
        metadata.timezone,
        nextState,
        revertToWaiting,
        JSON.stringify(nextHistory),
        jobId,
        userId
      ]
    );
    await this.pool.query(
      `INSERT INTO youtube_upload_events (id, upload_job_id, from_state, to_state, actor, note, details_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [
        crypto.randomUUID(),
        jobId,
        existing.state,
        nextState,
        userId,
        hadApproval || revertToWaiting
          ? `Updated metadata revision ${existing.metadataRevision + 1}; prior approval invalidated`
          : `Updated metadata revision ${existing.metadataRevision + 1}`,
        JSON.stringify({ updatedAt: now, revision: existing.metadataRevision + 1, approvalInvalidated: hadApproval || revertToWaiting })
      ]
    );
    return res.rows[0] ? mapYoutubeUploadJobRow(res.rows[0]) : null;
  }

  async approveYoutubeUploadJob(
    userId: string,
    jobId: string,
    approvedAtIso: string
  ): Promise<{ job: YoutubeUploadJobRecord; approvalToken: string } | null> {
    const existing = await this.getYoutubeUploadJobById(userId, jobId);
    if (!existing) return null;
    assertValidUploadJobTransition(existing.state, 'QUEUED');
    const approvalToken = crypto.randomBytes(24).toString('base64url');
    const approvalTokenHash = crypto.createHash('sha256').update(approvalToken, 'utf8').digest('hex');
    const approvalSnapshotHash = computeUploadApprovalSnapshotHash({
      channelId: existing.channelId,
      verifiedYoutubeChannelId: existing.verifiedYoutubeChannelId,
      renderJobId: existing.renderJobId,
      outputAssetId: existing.outputAssetId,
      thumbnailAssetId: existing.thumbnailAssetId,
      metadata: existing.metadata
    });
    const history: YoutubeUploadJobRecord['stateHistory'] = [
      ...existing.stateHistory,
      { from: existing.state, to: 'QUEUED', at: approvedAtIso, actor: userId, note: 'Owner approved exact upload snapshot' }
    ];
    const res = await this.pool.query(
      `UPDATE youtube_upload_jobs SET
         state = 'QUEUED', approved_by_user_id = $1, approved_at = $2,
         approval_snapshot_hash = $3, approval_token_hash = $4, approval_token_used_at = NULL,
         paused = FALSE, error_code = NULL, error_message = NULL,
         state_history_json = $5::jsonb, updated_at = NOW()
       WHERE id = $6 AND user_id = $7 RETURNING *`,
      [userId, approvedAtIso, approvalSnapshotHash, approvalTokenHash, JSON.stringify(history), jobId, userId]
    );
    await this.pool.query(
      `INSERT INTO youtube_upload_events (id, upload_job_id, from_state, to_state, actor, note, details_json)
       VALUES ($1, $2, $3, 'QUEUED', $4, 'Owner approved upload snapshot', $5::jsonb)`,
      [
        crypto.randomUUID(),
        jobId,
        existing.state,
        userId,
        JSON.stringify({ approvalSnapshotHash, metadataRevision: existing.metadataRevision })
      ]
    );
    return res.rows[0] ? { job: mapYoutubeUploadJobRow(res.rows[0]), approvalToken } : null;
  }

  async verifyAndConsumeYoutubeUploadApprovalToken(
    userId: string,
    jobId: string,
    options: { approvalToken?: string; consume: boolean }
  ): Promise<{ status: 'ok' | 'invalid_token' | 'replayed' | 'missing' }> {
    const res = await this.pool.query<{
      approval_token_hash: string | null;
      approval_token_used_at: string | null;
      resumable_session_encrypted: string | null;
      state: string;
    }>(
      `SELECT approval_token_hash, approval_token_used_at, resumable_session_encrypted, state
       FROM youtube_upload_jobs WHERE id = $1 AND user_id = $2`,
      [jobId, userId]
    );
    const row = res.rows[0];
    if (!row || !row.approval_token_hash) {
      return { status: 'missing' };
    }
    if (options.approvalToken) {
      const providedHash = crypto.createHash('sha256').update(options.approvalToken, 'utf8').digest('hex');
      const expectedBuf = Buffer.from(row.approval_token_hash, 'hex');
      const providedBuf = Buffer.from(providedHash, 'hex');
      if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
        return { status: 'invalid_token' };
      }
      if (row.approval_token_used_at) {
        return { status: 'replayed' };
      }
    } else if (row.approval_token_used_at) {
      const isLegitResume =
        Boolean(row.resumable_session_encrypted) &&
        (row.state === 'UPLOAD_INTERRUPTED' || row.state === 'UPLOAD_RESUMING');
      if (!isLegitResume) {
        return { status: 'replayed' };
      }
    }
    if (options.consume && !row.approval_token_used_at) {
      await this.pool.query(
        `UPDATE youtube_upload_jobs SET approval_token_used_at = NOW(), updated_at = NOW() WHERE id = $1 AND user_id = $2`,
        [jobId, userId]
      );
    }
    return { status: 'ok' };
  }

  async transitionYoutubeUploadJob(
    jobId: string,
    nextState: UploadJobState,
    options: Parameters<StorageRepository['transitionYoutubeUploadJob']>[2]
  ): Promise<YoutubeUploadJobRecord | null> {
    const existing = await this.getYoutubeUploadJobByIdInternal(jobId);
    if (!existing) return null;
    assertValidUploadJobTransition(existing.state, nextState);
    const now = new Date().toISOString();
    const history: YoutubeUploadJobRecord['stateHistory'] = [
      ...existing.stateHistory,
      { from: existing.state, to: nextState, at: now, actor: options.actor, note: options.note }
    ];
    const res = await this.pool.query(
      `UPDATE youtube_upload_jobs SET
         state = $1,
         youtube_video_id = COALESCE($2, youtube_video_id),
         resumable_session_encrypted = CASE WHEN $3::boolean THEN $4 ELSE resumable_session_encrypted END,
         bytes_uploaded = COALESCE($5, bytes_uploaded),
         total_bytes = COALESCE($6, total_bytes),
         chunk_size_bytes = COALESCE($7, chunk_size_bytes),
         verification_evidence_json = CASE WHEN $8::boolean THEN $9::jsonb ELSE verification_evidence_json END,
         worker_id = CASE WHEN $10::boolean THEN $11 ELSE worker_id END,
         lease_expires_at = CASE WHEN $12::boolean THEN $13 ELSE lease_expires_at END,
         retry_count = $14,
         error_code = CASE WHEN $15::boolean THEN $16 ELSE error_code END,
         error_message = CASE WHEN $17::boolean THEN $18 ELSE error_message END,
         paused = COALESCE($19, paused),
         is_live_youtube_verified = COALESCE($20, is_live_youtube_verified),
         state_history_json = $21::jsonb,
         updated_at = NOW()
       WHERE id = $22 RETURNING *`,
      [
        nextState,
        options.youtubeVideoId ?? null,
        options.resumableSessionEncrypted !== undefined,
        options.resumableSessionEncrypted ?? null,
        options.bytesUploaded ?? null,
        options.totalBytes ?? null,
        options.chunkSizeBytes ?? null,
        options.verificationEvidence !== undefined,
        options.verificationEvidence ? JSON.stringify(redactSensitiveData(options.verificationEvidence)) : null,
        options.workerId !== undefined,
        options.workerId ?? null,
        options.leaseExpiresAt !== undefined,
        options.leaseExpiresAt ?? null,
        options.incrementRetry ? existing.retryCount + 1 : existing.retryCount,
        options.errorCode !== undefined,
        options.errorCode ?? null,
        options.errorMessage !== undefined,
        options.errorMessage ? redactString(options.errorMessage) : null,
        options.paused ?? null,
        options.isLiveYoutubeVerified ?? null,
        JSON.stringify(history),
        jobId
      ]
    );
    await this.pool.query(
      `INSERT INTO youtube_upload_events (id, upload_job_id, from_state, to_state, actor, note, details_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [
        crypto.randomUUID(),
        jobId,
        existing.state,
        nextState,
        options.actor,
        options.note ?? null,
        JSON.stringify(redactSensitiveData(options.details ?? {}))
      ]
    );
    return res.rows[0] ? mapYoutubeUploadJobRow(res.rows[0]) : null;
  }

  async claimNextQueuedUploadJob(workerId: string, leaseSeconds: number): Promise<YoutubeUploadJobRecord | null> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const pick = await client.query(
        `SELECT * FROM youtube_upload_jobs
         WHERE paused = FALSE AND state IN ('QUEUED', 'UPLOAD_RESUMING')
         ORDER BY created_at ASC LIMIT 1 FOR UPDATE SKIP LOCKED`
      );
      if (!pick.rows[0]) {
        await client.query('COMMIT');
        return null;
      }
      const job = mapYoutubeUploadJobRow(pick.rows[0]);
      const nextState: UploadJobState = job.state === 'UPLOAD_RESUMING' ? 'UPLOAD_RESUMING' : 'VALIDATING';
      const now = new Date().toISOString();
      const leaseExpiresAt = new Date(Date.now() + leaseSeconds * 1000).toISOString();
      const history: YoutubeUploadJobRecord['stateHistory'] = [
        ...job.stateHistory,
        { from: job.state, to: nextState, at: now, actor: workerId, note: `Leased upload job for ${leaseSeconds}s` }
      ];
      const updated = await client.query(
        `UPDATE youtube_upload_jobs SET state = $1, worker_id = $2, lease_expires_at = $3,
         state_history_json = $4::jsonb, updated_at = NOW() WHERE id = $5 RETURNING *`,
        [nextState, workerId, leaseExpiresAt, JSON.stringify(history), job.id]
      );
      await client.query(
        `INSERT INTO youtube_upload_events (id, upload_job_id, from_state, to_state, actor, note, details_json)
         VALUES ($1, $2, $3, $4, $5, $6, '{}'::jsonb)`,
        [crypto.randomUUID(), job.id, job.state, nextState, workerId, `Leased for ${leaseSeconds}s`]
      );
      await client.query('COMMIT');
      return mapYoutubeUploadJobRow(updated.rows[0]!);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async reclaimExpiredUploadJobLeases(nowIso = new Date().toISOString()): Promise<YoutubeUploadJobRecord[]> {
    const expired = await this.pool.query(
      `SELECT * FROM youtube_upload_jobs
       WHERE state IN ('VALIDATING', 'AUTHORIZING', 'UPLOAD_INITIALIZING', 'UPLOADING', 'UPLOAD_RESUMING', 'UPLOAD_VERIFICATION')
         AND lease_expires_at IS NOT NULL AND lease_expires_at < $1`,
      [nowIso]
    );
    const out: YoutubeUploadJobRecord[] = [];
    for (const raw of expired.rows) {
      const job = mapYoutubeUploadJobRow(raw);
      const nextRetry = job.retryCount + 1;
      const nextState: UploadJobState =
        nextRetry >= job.maxRetries ? 'FAILED' : job.hasResumableSession ? 'UPLOAD_INTERRUPTED' : 'QUEUED';
      const updated = await this.transitionYoutubeUploadJob(job.id, nextState, {
        actor: 'upload_lease_reclaimer',
        note: nextState === 'FAILED' ? 'Upload lease expired; max retries exhausted' : 'Upload lease expired; recoverable',
        workerId: null,
        leaseExpiresAt: null,
        incrementRetry: true,
        errorCode: 'UPLOAD_LEASE_EXPIRED',
        errorMessage: 'Upload worker lease expired before completion'
      });
      if (updated) out.push(updated);
    }
    return out;
  }

  async recordYoutubeUploadAttempt(input: {
    uploadJobId: string;
    attemptNumber: number;
    workerId?: string | null;
    totalBytes: number;
  }): Promise<YoutubeUploadAttemptRecord> {
    const id = crypto.randomUUID();
    const res = await this.pool.query(
      `INSERT INTO youtube_upload_attempts (id, upload_job_id, attempt_number, worker_id, total_bytes, status)
       VALUES ($1, $2, $3, $4, $5, 'running') RETURNING *`,
      [id, input.uploadJobId, input.attemptNumber, input.workerId ?? null, input.totalBytes]
    );
    return mapYoutubeUploadAttemptRow(res.rows[0]!);
  }

  async finishYoutubeUploadAttempt(
    attemptId: string,
    input: Parameters<StorageRepository['finishYoutubeUploadAttempt']>[1]
  ): Promise<void> {
    await this.pool.query(
      `UPDATE youtube_upload_attempts SET
         finished_at = NOW(), bytes_transferred = $1, http_status = $2, status = $3,
         error_code = $4, error_message = $5
       WHERE id = $6`,
      [
        input.bytesTransferred,
        input.httpStatus,
        input.status,
        input.errorCode ?? null,
        input.errorMessage ? redactString(input.errorMessage) : null,
        attemptId
      ]
    );
  }

  async listYoutubeUploadAttempts(uploadJobId: string): Promise<YoutubeUploadAttemptRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM youtube_upload_attempts WHERE upload_job_id = $1 ORDER BY attempt_number DESC`,
      [uploadJobId]
    );
    return res.rows.map(mapYoutubeUploadAttemptRow);
  }

  async listYoutubeUploadEvents(uploadJobId: string): Promise<YoutubeUploadEventRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM youtube_upload_events WHERE upload_job_id = $1 ORDER BY created_at ASC`,
      [uploadJobId]
    );
    return res.rows.map(mapYoutubeUploadEventRow);
  }

  async upsertYoutubePublicationSchedule(
    input: Parameters<StorageRepository['upsertYoutubePublicationSchedule']>[0]
  ): Promise<YoutubePublicationScheduleRecord> {
    const id = crypto.randomUUID();
    const res = await this.pool.query(
      `INSERT INTO youtube_publication_schedules (
        id, user_id, channel_id, upload_job_id, verified_youtube_channel_id, youtube_video_id,
        scheduled_date, scheduled_time, timezone, scheduled_utc_at, publication_state,
        retry_count, last_checked_at, verification_notes
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
      ON CONFLICT (upload_job_id) DO UPDATE SET
        verified_youtube_channel_id = EXCLUDED.verified_youtube_channel_id,
        youtube_video_id = COALESCE(EXCLUDED.youtube_video_id, youtube_publication_schedules.youtube_video_id),
        scheduled_date = EXCLUDED.scheduled_date,
        scheduled_time = EXCLUDED.scheduled_time,
        timezone = EXCLUDED.timezone,
        scheduled_utc_at = EXCLUDED.scheduled_utc_at,
        publication_state = EXCLUDED.publication_state,
        retry_count = EXCLUDED.retry_count,
        last_checked_at = EXCLUDED.last_checked_at,
        verification_notes = EXCLUDED.verification_notes,
        updated_at = NOW()
      RETURNING *`,
      [
        id,
        input.userId,
        input.channelId,
        input.uploadJobId,
        input.verifiedYoutubeChannelId,
        input.youtubeVideoId,
        input.scheduledDate,
        input.scheduledTime,
        input.timezone,
        input.scheduledUtcAt,
        input.publicationState,
        input.retryCount ?? 0,
        input.lastCheckedAt ?? null,
        input.verificationNotes ? redactString(input.verificationNotes) : null
      ]
    );
    return mapYoutubePublicationScheduleRow(res.rows[0]!);
  }

  async listYoutubePublicationSchedules(
    userId: string,
    filters?: { channelId?: string }
  ): Promise<YoutubePublicationScheduleRecord[]> {
    const clauses = ['user_id = $1'];
    const params: string[] = [userId];
    if (filters?.channelId) {
      params.push(filters.channelId);
      clauses.push(`channel_id = $${params.length}`);
    }
    const res = await this.pool.query(
      `SELECT * FROM youtube_publication_schedules WHERE ${clauses.join(' AND ')} ORDER BY scheduled_utc_at ASC`,
      params
    );
    return res.rows.map(mapYoutubePublicationScheduleRow);
  }

  async getYoutubePublicationScheduleByUploadJob(uploadJobId: string): Promise<YoutubePublicationScheduleRecord | null> {
    const res = await this.pool.query(`SELECT * FROM youtube_publication_schedules WHERE upload_job_id = $1`, [
      uploadJobId
    ]);
    return res.rows[0] ? mapYoutubePublicationScheduleRow(res.rows[0]) : null;
  }

  async getUserConsentRecord(userId: string, channelId?: string | null): Promise<UserConsentRecord | null> {
    if (channelId) {
      const exact = await this.pool.query(
        `SELECT * FROM user_consent_records WHERE user_id = $1 AND channel_id = $2 ORDER BY updated_at DESC LIMIT 1`,
        [userId, channelId]
      );
      if (exact.rows[0]) return mapUserConsentRow(exact.rows[0]);
    }
    const globalRes = await this.pool.query(
      `SELECT * FROM user_consent_records WHERE user_id = $1 AND channel_id IS NULL ORDER BY updated_at DESC LIMIT 1`,
      [userId]
    );
    if (globalRes.rows[0]) return mapUserConsentRow(globalRes.rows[0]);
    const anyRes = await this.pool.query(
      `SELECT * FROM user_consent_records WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 1`,
      [userId]
    );
    return anyRes.rows[0] ? mapUserConsentRow(anyRes.rows[0]) : null;
  }

  async upsertUserConsentRecord(
    userId: string,
    input: ConsentAcceptanceInput & { policyVersion: string }
  ): Promise<UserConsentRecord> {
    const now = new Date().toISOString();
    const existingRes = input.channelId
      ? await this.pool.query(`SELECT * FROM user_consent_records WHERE user_id = $1 AND channel_id = $2 LIMIT 1`, [
          userId,
          input.channelId
        ])
      : await this.pool.query(`SELECT * FROM user_consent_records WHERE user_id = $1 AND channel_id IS NULL LIMIT 1`, [
          userId
        ]);

    const historyEntry = {
      policyVersion: input.policyVersion,
      consentedAt: now,
      requestedScopes: input.requestedScopes,
      uploadPermissionGranted: input.uploadPermissionGranted,
      publishingMode: input.publishingMode,
      retentionDays: input.retentionDays
    };

    if (existingRes.rows[0]) {
      const prev = mapUserConsentRow(existingRes.rows[0]);
      const history = [...prev.consentHistory, historyEntry].slice(-25);
      const updated = await this.pool.query(
        `UPDATE user_consent_records SET
           policy_version = $1, youtube_tos_accepted = $2, google_privacy_accepted = $3, app_privacy_accepted = $4,
           data_scope_acknowledged = $5, single_owner_personal_app_acknowledged = $6,
           requested_scopes_json = $7::jsonb, upload_permission_granted = $8, publishing_mode = $9,
           default_visibility = $10, scheduled_publishing_acknowledged = $11, retention_days = $12,
           consent_history_json = $13::jsonb, consented_at = $14, revoked_at = NULL, updated_at = NOW()
         WHERE id = $15 RETURNING *`,
        [
          input.policyVersion,
          input.youtubeTosAccepted,
          input.googlePrivacyAccepted,
          input.appPrivacyAccepted,
          input.dataScopeAcknowledged,
          input.singleOwnerPersonalAppAcknowledged,
          JSON.stringify(input.requestedScopes),
          input.uploadPermissionGranted,
          input.publishingMode,
          input.defaultVisibility,
          input.scheduledPublishingAcknowledged,
          input.retentionDays,
          JSON.stringify(history),
          now,
          prev.id
        ]
      );
      return mapUserConsentRow(updated.rows[0]!);
    }

    const id = crypto.randomUUID();
    const inserted = await this.pool.query(
      `INSERT INTO user_consent_records (
        id, user_id, channel_id, policy_version, youtube_tos_accepted, google_privacy_accepted,
        app_privacy_accepted, data_scope_acknowledged, single_owner_personal_app_acknowledged,
        requested_scopes_json, upload_permission_granted, publishing_mode, default_visibility,
        scheduled_publishing_acknowledged, retention_days, consent_history_json, consented_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13,$14,$15,$16::jsonb,$17) RETURNING *`,
      [
        id,
        userId,
        input.channelId ?? null,
        input.policyVersion,
        input.youtubeTosAccepted,
        input.googlePrivacyAccepted,
        input.appPrivacyAccepted,
        input.dataScopeAcknowledged,
        input.singleOwnerPersonalAppAcknowledged,
        JSON.stringify(input.requestedScopes),
        input.uploadPermissionGranted,
        input.publishingMode,
        input.defaultVisibility,
        input.scheduledPublishingAcknowledged,
        input.retentionDays,
        JSON.stringify([historyEntry]),
        now
      ]
    );
    return mapUserConsentRow(inserted.rows[0]!);
  }

  async revokeUserConsentRecord(userId: string, channelId?: string | null): Promise<void> {
    if (channelId) {
      await this.pool.query(
        `UPDATE user_consent_records SET upload_permission_granted = FALSE, revoked_at = NOW(), updated_at = NOW()
         WHERE user_id = $1 AND channel_id = $2`,
        [userId, channelId]
      );
      return;
    }
    await this.pool.query(
      `UPDATE user_consent_records SET upload_permission_granted = FALSE, revoked_at = NOW(), updated_at = NOW()
       WHERE user_id = $1`,
      [userId]
    );
  }

  async getPrivacyInventory(userId: string): Promise<PrivacyInventorySummary> {
    const q = async (sql: string, params: unknown[]) => {
      const r = await this.pool.query<{ c: string }>(sql, params);
      return Number(r.rows[0]?.c ?? 0);
    };
    const [
      consent,
      channelsCount,
      verifiedConnectedChannelsCount,
      analyticsCount,
      channelMemoryCount,
      projectsCount,
      scriptsCount,
      mediaAssetsCount,
      renderJobsCount,
      uploadJobsCount,
      schedulesCount,
      activeUploadLockCount,
      storedOAuthTokenChannelsCount,
      retainedSecurityAuditCount
    ] = await Promise.all([
      this.getUserConsentRecord(userId),
      q(`SELECT COUNT(*)::text AS c FROM youtube_channels WHERE user_id = $1`, [userId]),
      q(`SELECT COUNT(*)::text AS c FROM youtube_channels WHERE user_id = $1 AND connection_status = 'CONNECTED'`, [
        userId
      ]),
      q(
        `SELECT COUNT(*)::text AS c FROM analytics a JOIN youtube_channels yc ON a.channel_id = yc.id WHERE yc.user_id = $1`,
        [userId]
      ).then(async (legacyCount) =>
        legacyCount +
        (await q(`SELECT COUNT(*)::text AS c FROM channel_analytics_snapshots WHERE user_id = $1`, [userId])) +
        (await q(`SELECT COUNT(*)::text AS c FROM video_analytics WHERE user_id = $1`, [userId]))
      ),
      q(
        `SELECT COUNT(*)::text AS c FROM channel_memory cm JOIN youtube_channels yc ON cm.channel_id = yc.id WHERE yc.user_id = $1`,
        [userId]
      ),
      q(
        `SELECT COUNT(*)::text AS c FROM video_projects vp JOIN youtube_channels yc ON vp.channel_id = yc.id WHERE yc.user_id = $1`,
        [userId]
      ),
      q(
        `SELECT COUNT(*)::text AS c FROM script_versions sv JOIN video_projects vp ON sv.project_id = vp.id JOIN youtube_channels yc ON vp.channel_id = yc.id WHERE yc.user_id = $1`,
        [userId]
      ),
      q(`SELECT COUNT(*)::text AS c FROM media_assets WHERE user_id = $1`, [userId]),
      q(`SELECT COUNT(*)::text AS c FROM video_render_jobs WHERE user_id = $1`, [userId]),
      q(`SELECT COUNT(*)::text AS c FROM youtube_upload_jobs WHERE user_id = $1`, [userId]),
      q(`SELECT COUNT(*)::text AS c FROM youtube_publication_schedules WHERE user_id = $1`, [userId]),
      q(
        `SELECT COUNT(*)::text AS c FROM youtube_upload_jobs WHERE user_id = $1 AND state IN ('UPLOAD_INITIALIZING','UPLOADING','UPLOAD_RESUMING','UPLOAD_VERIFICATION')`,
        [userId]
      ),
      q(`SELECT COUNT(*)::text AS c FROM youtube_channels WHERE user_id = $1 AND oauth_tokens_encrypted IS NOT NULL`, [
        userId
      ]),
      q(`SELECT COUNT(*)::text AS c FROM security_events`, [])
    ]);

    return {
      channelsCount,
      verifiedConnectedChannelsCount,
      analyticsCount,
      channelMemoryCount,
      scriptsAndProjectsCount: projectsCount + scriptsCount,
      mediaAssetsCount,
      renderJobsCount,
      uploadJobsCount,
      schedulesCount,
      activeUploadLockCount,
      storedOAuthTokenChannelsCount,
      retainedSecurityAuditCount,
      retentionDays: consent?.retentionDays ?? 90
    };
  }

  async deleteOwnerData(
    userId: string,
    input: { categories: DataDeletionCategory[]; channelId?: string }
  ): Promise<{
    counts: Record<string, number>;
    deletedObjectKeys: string[];
    preservedAuditEventsCount: number;
  }> {
    const client = await this.pool.connect();
    const counts: Record<string, number> = {};
    const deletedObjectKeys = new Set<string>();
    const channelFilter = input.channelId;

    const collectMediaKeys = async () => {
      const mRes = channelFilter
        ? await client.query<{ object_key: string | null }>(
            `SELECT DISTINCT object_key FROM media_assets WHERE user_id = $1 AND channel_id = $2`,
            [userId, channelFilter]
          )
        : await client.query<{ object_key: string | null }>(
            `SELECT DISTINCT object_key FROM media_assets WHERE user_id = $1`,
            [userId]
          );
      for (const r of mRes.rows) if (r.object_key) deletedObjectKeys.add(r.object_key);

      const rRes = channelFilter
        ? await client.query<{ output_object_key: string | null }>(
            `SELECT output_object_key FROM video_render_jobs WHERE user_id = $1 AND channel_id = $2 AND output_object_key IS NOT NULL`,
            [userId, channelFilter]
          )
        : await client.query<{ output_object_key: string | null }>(
            `SELECT output_object_key FROM video_render_jobs WHERE user_id = $1 AND output_object_key IS NOT NULL`,
            [userId]
          );
      for (const r of rRes.rows) if (r.output_object_key) deletedObjectKeys.add(r.output_object_key);
    };

    try {
      await client.query('BEGIN');
      const cats = new Set(input.categories);
      if (cats.has('oauth_tokens')) {
        const res = channelFilter
          ? await client.query(
              `UPDATE youtube_channels SET
                 oauth_tokens_encrypted = NULL, granted_scopes_json = '[]'::jsonb, access_token_expires_at = NULL,
                 connection_status = 'DISCONNECTED', refresh_token_status = 'missing', revoked_at = NOW(), updated_at = NOW()
               WHERE user_id = $1 AND id = $2`,
              [userId, channelFilter]
            )
          : await client.query(
              `UPDATE youtube_channels SET
                 oauth_tokens_encrypted = NULL, granted_scopes_json = '[]'::jsonb, access_token_expires_at = NULL,
                 connection_status = 'DISCONNECTED', refresh_token_status = 'missing', revoked_at = NOW(), updated_at = NOW()
               WHERE user_id = $1`,
              [userId]
            );
        counts.oauthTokensCleared = res.rowCount ?? 0;
        await client.query(`DELETE FROM oauth_states WHERE user_id = $1`, [userId]);
      }

      if (cats.has('analytics_data')) {
        const res = channelFilter
          ? await client.query(
              `DELETE FROM analytics WHERE channel_id IN (SELECT id FROM youtube_channels WHERE user_id = $1 AND id = $2)`,
              [userId, channelFilter]
            )
          : await client.query(
              `DELETE FROM analytics WHERE channel_id IN (SELECT id FROM youtube_channels WHERE user_id = $1)`,
              [userId]
            );
        const sn = channelFilter
          ? await client.query(`DELETE FROM channel_analytics_snapshots WHERE user_id = $1 AND channel_id = $2`, [userId, channelFilter])
          : await client.query(`DELETE FROM channel_analytics_snapshots WHERE user_id = $1`, [userId]);
        const va = channelFilter
          ? await client.query(`DELETE FROM video_analytics WHERE user_id = $1 AND channel_id = $2`, [userId, channelFilter])
          : await client.query(`DELETE FROM video_analytics WHERE user_id = $1`, [userId]);
        const mh = channelFilter
          ? await client.query(`DELETE FROM analytics_metric_history WHERE user_id = $1 AND channel_id = $2`, [userId, channelFilter])
          : await client.query(`DELETE FROM analytics_metric_history WHERE user_id = $1`, [userId]);
        const ins = channelFilter
          ? await client.query(`DELETE FROM analytics_insights WHERE user_id = $1 AND channel_id = $2`, [userId, channelFilter])
          : await client.query(`DELETE FROM analytics_insights WHERE user_id = $1`, [userId]);
        const rep = channelFilter
          ? await client.query(`DELETE FROM analytics_reports WHERE user_id = $1 AND channel_id = $2`, [userId, channelFilter])
          : await client.query(`DELETE FROM analytics_reports WHERE user_id = $1`, [userId]);
        const sj = channelFilter
          ? await client.query(`DELETE FROM analytics_sync_jobs WHERE user_id = $1 AND channel_id = $2`, [userId, channelFilter])
          : await client.query(`DELETE FROM analytics_sync_jobs WHERE user_id = $1`, [userId]);
        counts.analyticsDeleted =
          (res.rowCount ?? 0) +
          (sn.rowCount ?? 0) +
          (va.rowCount ?? 0) +
          (mh.rowCount ?? 0) +
          (ins.rowCount ?? 0) +
          (rep.rowCount ?? 0) +
          (sj.rowCount ?? 0);
      }

      if (cats.has('channel_memory')) {
        const res = channelFilter
          ? await client.query(
              `DELETE FROM channel_memory WHERE channel_id IN (SELECT id FROM youtube_channels WHERE user_id = $1 AND id = $2)`,
              [userId, channelFilter]
            )
          : await client.query(
              `DELETE FROM channel_memory WHERE channel_id IN (SELECT id FROM youtube_channels WHERE user_id = $1)`,
              [userId]
            );
        counts.channelMemoryDeleted = res.rowCount ?? 0;
      }

      if (cats.has('publishing_history')) {
        const res = channelFilter
          ? await client.query(
              `DELETE FROM youtube_upload_jobs
               WHERE user_id = $1 AND channel_id = $2
                 AND state NOT IN ('UPLOAD_INITIALIZING','UPLOADING','UPLOAD_RESUMING','UPLOAD_VERIFICATION')`,
              [userId, channelFilter]
            )
          : await client.query(
              `DELETE FROM youtube_upload_jobs
               WHERE user_id = $1
                 AND state NOT IN ('UPLOAD_INITIALIZING','UPLOADING','UPLOAD_RESUMING','UPLOAD_VERIFICATION')`,
              [userId]
            );
        counts.uploadJobsDeleted = res.rowCount ?? 0;
      }

      if (cats.has('media_and_video_assets')) {
        await collectMediaKeys();
        const rJobs = channelFilter
          ? await client.query(`DELETE FROM video_render_jobs WHERE user_id = $1 AND channel_id = $2`, [
              userId,
              channelFilter
            ])
          : await client.query(`DELETE FROM video_render_jobs WHERE user_id = $1`, [userId]);
        const mJobs = channelFilter
          ? await client.query(`DELETE FROM media_jobs WHERE user_id = $1 AND channel_id = $2`, [
              userId,
              channelFilter
            ])
          : await client.query(`DELETE FROM media_jobs WHERE user_id = $1`, [userId]);
        const mAssets = channelFilter
          ? await client.query(`DELETE FROM media_assets WHERE user_id = $1 AND channel_id = $2`, [
              userId,
              channelFilter
            ])
          : await client.query(`DELETE FROM media_assets WHERE user_id = $1`, [userId]);
        counts.renderJobsDeleted = rJobs.rowCount ?? 0;
        counts.mediaJobsDeleted = mJobs.rowCount ?? 0;
        counts.mediaAssetsDeleted = mAssets.rowCount ?? 0;
      }

      if (cats.has('scripts_and_projects')) {
        const rSess = channelFilter
          ? await client.query(`DELETE FROM research_sessions WHERE user_id = $1 AND channel_id = $2`, [
              userId,
              channelFilter
            ])
          : await client.query(`DELETE FROM research_sessions WHERE user_id = $1`, [userId]);
        const cCand = channelFilter
          ? await client.query(
              `DELETE FROM content_candidates WHERE channel_id IN (SELECT id FROM youtube_channels WHERE user_id = $1 AND id = $2)`,
              [userId, channelFilter]
            )
          : await client.query(
              `DELETE FROM content_candidates WHERE channel_id IN (SELECT id FROM youtube_channels WHERE user_id = $1)`,
              [userId]
            );
        const projs = channelFilter
          ? await client.query(
              `DELETE FROM video_projects WHERE channel_id IN (SELECT id FROM youtube_channels WHERE user_id = $1 AND id = $2)`,
              [userId, channelFilter]
            )
          : await client.query(
              `DELETE FROM video_projects WHERE channel_id IN (SELECT id FROM youtube_channels WHERE user_id = $1)`,
              [userId]
            );
        const ideas = channelFilter
          ? await client.query(
              `DELETE FROM content_ideas WHERE channel_id IN (SELECT id FROM youtube_channels WHERE user_id = $1 AND id = $2)`,
              [userId, channelFilter]
            )
          : await client.query(
              `DELETE FROM content_ideas WHERE channel_id IN (SELECT id FROM youtube_channels WHERE user_id = $1)`,
              [userId]
            );
        counts.researchSessionsDeleted = rSess.rowCount ?? 0;
        counts.contentCandidatesDeleted = cCand.rowCount ?? 0;
        counts.projectsAndScriptsDeleted = projs.rowCount ?? 0;
        counts.topicIdeasDeleted = ideas.rowCount ?? 0;
      }

      if (cats.has('channel_profile')) {
        await collectMediaKeys();
        const ch = channelFilter
          ? await client.query(`DELETE FROM youtube_channels WHERE user_id = $1 AND id = $2`, [userId, channelFilter])
          : await client.query(`DELETE FROM youtube_channels WHERE user_id = $1`, [userId]);
        counts.channelsDeleted = ch.rowCount ?? 0;
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    const auditRes = await this.pool.query<{ c: string }>(`SELECT COUNT(*)::text AS c FROM security_events`);
    return {
      counts,
      deletedObjectKeys: Array.from(deletedObjectKeys),
      preservedAuditEventsCount: Number(auditRes.rows[0]?.c ?? 0)
    };
  }

  // Phase 8: Analytics Intelligence Engine
  async createOrGetAnalyticsSyncJob(
    input: Parameters<StorageRepository['createOrGetAnalyticsSyncJob']>[0]
  ): Promise<{ job: AnalyticsSyncJobRecord; created: boolean }> {
    const existing = await this.pool.query(`SELECT * FROM analytics_sync_jobs WHERE idempotency_key = $1`, [
      input.idempotencyKey
    ]);
    if (existing.rows[0]) return { job: mapAnalyticsSyncJobRow(existing.rows[0]), created: false };
    const id = crypto.randomUUID();
    const res = await this.pool.query(
      `INSERT INTO analytics_sync_jobs (
        id, user_id, channel_id, idempotency_key, sync_mode, state, start_date, end_date,
        source_api, metrics_requested_json, started_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11) RETURNING *`,
      [
        id,
        input.userId,
        input.channelId,
        input.idempotencyKey,
        input.syncMode,
        input.state,
        input.startDate,
        input.endDate,
        input.sourceApi,
        JSON.stringify(input.metricsRequested),
        input.state === 'SYNCING' ? new Date().toISOString() : null
      ]
    );
    return { job: mapAnalyticsSyncJobRow(res.rows[0]!), created: true };
  }

  async finishAnalyticsSyncJob(
    jobId: string,
    input: Parameters<StorageRepository['finishAnalyticsSyncJob']>[1]
  ): Promise<AnalyticsSyncJobRecord | null> {
    const res = await this.pool.query(
      `UPDATE analytics_sync_jobs SET
         state = $1, rows_synced = $2, quota_units_used = $3, error_code = $4, error_message = $5,
         retry_count = retry_count + $6, finished_at = NOW(), updated_at = NOW()
       WHERE id = $7 RETURNING *`,
      [
        input.state,
        input.rowsSynced,
        input.quotaUnitsUsed,
        input.errorCode ?? null,
        input.errorMessage ? redactString(input.errorMessage) : null,
        input.incrementRetry ? 1 : 0,
        jobId
      ]
    );
    return res.rows[0] ? mapAnalyticsSyncJobRow(res.rows[0]) : null;
  }

  async listAnalyticsSyncJobs(userId: string, channelId: string, limit = 25): Promise<AnalyticsSyncJobRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM analytics_sync_jobs WHERE user_id = $1 AND channel_id = $2 ORDER BY created_at DESC LIMIT $3`,
      [userId, channelId, limit]
    );
    return res.rows.map(mapAnalyticsSyncJobRow);
  }

  async upsertChannelAnalyticsSnapshot(
    input: Parameters<StorageRepository['upsertChannelAnalyticsSnapshot']>[0]
  ): Promise<ChannelAnalyticsSnapshotRecord> {
    const res = await this.pool.query(
      `INSERT INTO channel_analytics_snapshots (
        id, user_id, channel_id, period_start, period_end, source_api, views, estimated_minutes_watched,
        average_view_duration_sec, subscribers_gained, subscribers_lost, likes, comments, shares,
        impressions, impression_ctr, verification_status, data_freshness, raw_metadata_json
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19::jsonb)
      ON CONFLICT (channel_id, period_start, period_end, source_api) DO UPDATE SET
        views = EXCLUDED.views,
        estimated_minutes_watched = EXCLUDED.estimated_minutes_watched,
        average_view_duration_sec = EXCLUDED.average_view_duration_sec,
        subscribers_gained = EXCLUDED.subscribers_gained,
        subscribers_lost = EXCLUDED.subscribers_lost,
        likes = EXCLUDED.likes,
        comments = EXCLUDED.comments,
        shares = EXCLUDED.shares,
        impressions = EXCLUDED.impressions,
        impression_ctr = EXCLUDED.impression_ctr,
        verification_status = EXCLUDED.verification_status,
        data_freshness = EXCLUDED.data_freshness,
        raw_metadata_json = EXCLUDED.raw_metadata_json,
        retrieved_at = NOW()
      RETURNING *`,
      [
        crypto.randomUUID(),
        input.userId,
        input.channelId,
        input.periodStart,
        input.periodEnd,
        input.sourceApi,
        input.views,
        input.estimatedMinutesWatched,
        input.averageViewDurationSec,
        input.subscribersGained,
        input.subscribersLost,
        input.likes,
        input.comments,
        input.shares,
        input.impressions,
        input.impressionCtr,
        input.verificationStatus,
        input.dataFreshness,
        JSON.stringify(redactSensitiveData(input.rawMetadata ?? {}))
      ]
    );
    return mapChannelAnalyticsSnapshotRow(res.rows[0]!);
  }

  async listChannelAnalyticsSnapshots(userId: string, channelId: string, limit = 30): Promise<ChannelAnalyticsSnapshotRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM channel_analytics_snapshots WHERE user_id = $1 AND channel_id = $2 ORDER BY period_end DESC, retrieved_at DESC LIMIT $3`,
      [userId, channelId, limit]
    );
    return res.rows.map(mapChannelAnalyticsSnapshotRow);
  }

  async upsertVideoAnalytics(
    input: Parameters<StorageRepository['upsertVideoAnalytics']>[0]
  ): Promise<VideoAnalyticsRecord> {
    const res = await this.pool.query(
      `INSERT INTO video_analytics (
        id, user_id, channel_id, youtube_video_id, title, published_at, period_start, period_end,
        source_api, views, estimated_minutes_watched, average_view_duration_sec, audience_watch_ratio_avg,
        impressions, impression_ctr, subscribers_gained, likes, comments, shares, topic_tag, language,
        format, verification_status, data_freshness, retention_curve_json
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25::jsonb)
      ON CONFLICT (channel_id, youtube_video_id, period_start, period_end, source_api) DO UPDATE SET
        title = EXCLUDED.title,
        published_at = COALESCE(EXCLUDED.published_at, video_analytics.published_at),
        views = EXCLUDED.views,
        estimated_minutes_watched = EXCLUDED.estimated_minutes_watched,
        average_view_duration_sec = EXCLUDED.average_view_duration_sec,
        audience_watch_ratio_avg = COALESCE(EXCLUDED.audience_watch_ratio_avg, video_analytics.audience_watch_ratio_avg),
        impressions = EXCLUDED.impressions,
        impression_ctr = EXCLUDED.impression_ctr,
        subscribers_gained = EXCLUDED.subscribers_gained,
        likes = EXCLUDED.likes,
        comments = EXCLUDED.comments,
        shares = EXCLUDED.shares,
        topic_tag = COALESCE(EXCLUDED.topic_tag, video_analytics.topic_tag),
        language = COALESCE(EXCLUDED.language, video_analytics.language),
        format = COALESCE(EXCLUDED.format, video_analytics.format),
        verification_status = EXCLUDED.verification_status,
        data_freshness = EXCLUDED.data_freshness,
        retention_curve_json = CASE WHEN jsonb_array_length(EXCLUDED.retention_curve_json) > 0 THEN EXCLUDED.retention_curve_json ELSE video_analytics.retention_curve_json END,
        retrieved_at = NOW()
      RETURNING *`,
      [
        crypto.randomUUID(),
        input.userId,
        input.channelId,
        input.youtubeVideoId,
        input.title,
        input.publishedAt,
        input.periodStart,
        input.periodEnd,
        input.sourceApi,
        input.views,
        input.estimatedMinutesWatched,
        input.averageViewDurationSec,
        input.audienceWatchRatioAvg,
        input.impressions,
        input.impressionCtr,
        input.subscribersGained,
        input.likes,
        input.comments,
        input.shares,
        input.topicTag,
        input.language,
        input.format,
        input.verificationStatus,
        input.dataFreshness,
        JSON.stringify(input.retentionCurve)
      ]
    );
    return mapVideoAnalyticsRow(res.rows[0]!);
  }

  async listVideoAnalytics(userId: string, channelId: string): Promise<VideoAnalyticsRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM video_analytics WHERE user_id = $1 AND channel_id = $2 ORDER BY COALESCE(views, -1) DESC, retrieved_at DESC`,
      [userId, channelId]
    );
    return res.rows.map(mapVideoAnalyticsRow);
  }

  async upsertAnalyticsMetricHistory(
    input: Parameters<StorageRepository['upsertAnalyticsMetricHistory']>[0]
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO analytics_metric_history (
        id, user_id, channel_id, youtube_video_id, metric_name, metric_value,
        reporting_period_start, reporting_period_end, source_api, verification_status, data_freshness
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      ON CONFLICT (channel_id, youtube_video_id, metric_name, reporting_period_start, reporting_period_end, source_api) DO UPDATE SET
        metric_value = EXCLUDED.metric_value,
        verification_status = EXCLUDED.verification_status,
        data_freshness = EXCLUDED.data_freshness,
        retrieved_at = NOW()`,
      [
        crypto.randomUUID(),
        input.userId,
        input.channelId,
        input.youtubeVideoId ?? '',
        input.metricName,
        input.metricValue,
        input.reportingPeriodStart,
        input.reportingPeriodEnd,
        input.sourceApi,
        input.verificationStatus,
        input.dataFreshness
      ]
    );
  }

  async listAnalyticsMetricHistory(userId: string, channelId: string, limit = 120): Promise<AnalyticsMetricHistoryRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM analytics_metric_history WHERE user_id = $1 AND channel_id = $2 ORDER BY reporting_period_end DESC, metric_name ASC LIMIT $3`,
      [userId, channelId, limit]
    );
    return res.rows.map(mapAnalyticsMetricHistoryRow);
  }

  async createAnalyticsInsight(
    input: Parameters<StorageRepository['createAnalyticsInsight']>[0]
  ): Promise<AnalyticsInsightRecord> {
    const res = await this.pool.query(
      `INSERT INTO analytics_insights (
        id, user_id, channel_id, insight_type, title, summary, evidence_json, sample_size,
        confidence_label, is_deterministic, suggested_topic, correlation_warning
      ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12) RETURNING *`,
      [
        crypto.randomUUID(),
        input.userId,
        input.channelId,
        input.insightType,
        input.title,
        input.summary,
        JSON.stringify(redactSensitiveData(input.evidence)),
        input.sampleSize,
        input.confidenceLabel,
        input.isDeterministic,
        input.suggestedTopic,
        input.correlationWarning
      ]
    );
    return mapAnalyticsInsightRow(res.rows[0]!);
  }

  async listAnalyticsInsights(userId: string, channelId: string): Promise<AnalyticsInsightRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM analytics_insights WHERE user_id = $1 AND channel_id = $2 ORDER BY created_at DESC`,
      [userId, channelId]
    );
    return res.rows.map(mapAnalyticsInsightRow);
  }

  async updateAnalyticsInsightStatus(
    userId: string,
    channelId: string,
    insightId: string,
    status: 'confirmed' | 'dismissed'
  ): Promise<AnalyticsInsightRecord | null> {
    const res = await this.pool.query(
      `UPDATE analytics_insights SET status = $1, confirmed_by_owner = $2, updated_at = NOW()
       WHERE id = $3 AND user_id = $4 AND channel_id = $5 RETURNING *`,
      [status, status === 'confirmed', insightId, userId, channelId]
    );
    return res.rows[0] ? mapAnalyticsInsightRow(res.rows[0]) : null;
  }

  async createAnalyticsReport(
    input: Parameters<StorageRepository['createAnalyticsReport']>[0]
  ): Promise<AnalyticsReportRecord> {
    const res = await this.pool.query(
      `INSERT INTO analytics_reports (
        id, user_id, channel_id, report_type, period_start, period_end, summary_json, is_deterministic, source_note
      ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9) RETURNING *`,
      [
        crypto.randomUUID(),
        input.userId,
        input.channelId,
        input.reportType,
        input.periodStart,
        input.periodEnd,
        JSON.stringify(redactSensitiveData(input.summary)),
        input.isDeterministic,
        input.sourceNote
      ]
    );
    return mapAnalyticsReportRow(res.rows[0]!);
  }

  async listAnalyticsReports(userId: string, channelId: string, limit = 20): Promise<AnalyticsReportRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM analytics_reports WHERE user_id = $1 AND channel_id = $2 ORDER BY created_at DESC LIMIT $3`,
      [userId, channelId, limit]
    );
    return res.rows.map(mapAnalyticsReportRow);
  }

  // Phase 8: Credential Vault, Health & Provider Selection
  async listIntegrationCredentials(userId: string): Promise<StoredCredentialSummary[]> {
    const res = await this.pool.query(
      `SELECT * FROM integration_credentials WHERE user_id = $1 ORDER BY integration_id ASC`,
      [userId]
    );
    return res.rows.map(mapStoredCredentialSummaryRow);
  }

  async getIntegrationCredentialSummary(userId: string, integrationId: string): Promise<StoredCredentialSummary | null> {
    const res = await this.pool.query(
      `SELECT * FROM integration_credentials WHERE user_id = $1 AND integration_id = $2`,
      [userId, integrationId]
    );
    return res.rows[0] ? mapStoredCredentialSummaryRow(res.rows[0]) : null;
  }

  async getIntegrationCredentialWithSecret(
    userId: string,
    integrationId: string
  ): Promise<{ summary: StoredCredentialSummary; encryptedPayload: string } | null> {
    const res = await this.pool.query(
      `SELECT * FROM integration_credentials WHERE user_id = $1 AND integration_id = $2`,
      [userId, integrationId]
    );
    if (!res.rows[0]) return null;
    return {
      summary: mapStoredCredentialSummaryRow(res.rows[0]),
      encryptedPayload: String(res.rows[0].encrypted_payload)
    };
  }

  async upsertIntegrationCredential(
    input: Parameters<StorageRepository['upsertIntegrationCredential']>[0]
  ): Promise<{ status: 'saved'; credential: StoredCredentialSummary } | { status: 'version_conflict'; currentVersion: number }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const existing = await client.query(
        `SELECT * FROM integration_credentials WHERE user_id = $1 AND integration_id = $2 FOR UPDATE`,
        [input.userId, input.integrationId]
      );
      let row: Record<string, unknown>;
      if (existing.rows[0]) {
        const currentVersion = Number(existing.rows[0].version_number ?? 1);
        if (input.expectedVersionNumber !== undefined && input.expectedVersionNumber !== currentVersion) {
          await client.query('ROLLBACK');
          return { status: 'version_conflict', currentVersion };
        }
        const upd = await client.query(
          `UPDATE integration_credentials SET
             category = $1, provider_name = $2, secret_kind = $3, masked_identifier = $4, last_four = $5,
             encrypted_payload = $6, key_version = $7, version_number = $8, expires_at = $9,
             rotation_reminder_at = $10, health_state = $11, pricing_classification = $12,
             owner_authorized = $13, updated_at = NOW()
           WHERE user_id = $14 AND integration_id = $15 RETURNING *`,
          [
            input.category,
            input.providerName,
            input.secretKind,
            input.maskedIdentifier,
            input.lastFour,
            input.encryptedPayload,
            input.keyVersion,
            currentVersion + 1,
            input.expiresAt,
            input.rotationReminderAt,
            input.healthState,
            input.pricingClassification,
            input.ownerAuthorized,
            input.userId,
            input.integrationId
          ]
        );
        row = upd.rows[0]!;
      } else {
        const ins = await client.query(
          `INSERT INTO integration_credentials (
            id, user_id, integration_id, category, provider_name, secret_kind, masked_identifier, last_four,
            encrypted_payload, key_version, version_number, expires_at, rotation_reminder_at, health_state,
            pricing_classification, owner_authorized
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,1,$11,$12,$13,$14,$15) RETURNING *`,
          [
            crypto.randomUUID(),
            input.userId,
            input.integrationId,
            input.category,
            input.providerName,
            input.secretKind,
            input.maskedIdentifier,
            input.lastFour,
            input.encryptedPayload,
            input.keyVersion,
            input.expiresAt,
            input.rotationReminderAt,
            input.healthState,
            input.pricingClassification,
            input.ownerAuthorized
          ]
        );
        row = ins.rows[0]!;
      }
      await client.query(
        `INSERT INTO integration_credential_history (
          id, user_id, integration_id, action, actor, key_version, masked_identifier, health_state, note
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          crypto.randomUUID(),
          input.userId,
          input.integrationId,
          input.action,
          input.actor,
          input.keyVersion,
          input.maskedIdentifier,
          input.healthState,
          input.note ? redactString(input.note) : null
        ]
      );
      await client.query('COMMIT');
      return { status: 'saved', credential: mapStoredCredentialSummaryRow(row) };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async updateIntegrationCredentialHealth(
    input: Parameters<StorageRepository['updateIntegrationCredentialHealth']>[0]
  ): Promise<StoredCredentialSummary | null> {
    const existing = await this.getIntegrationCredentialSummary(input.userId, input.integrationId);
    if (!existing) return null;
    const res = await this.pool.query(
      `UPDATE integration_credentials SET
         health_state = $1,
         quota_state = COALESCE($2, quota_state),
         last_error_category = $3,
         last_error_message = $4,
         last_verified_at = CASE WHEN $5::boolean THEN NOW() ELSE last_verified_at END,
         last_successful_op_at = CASE WHEN $6::boolean THEN NOW() ELSE last_successful_op_at END,
         last_failure_at = CASE WHEN $7::boolean THEN NOW() ELSE last_failure_at END,
         updated_at = NOW()
       WHERE user_id = $8 AND integration_id = $9 RETURNING *`,
      [
        input.healthState,
        input.quotaState ?? null,
        input.errorCategory !== undefined ? input.errorCategory : existing.lastErrorCategory,
        input.errorMessage !== undefined ? (input.errorMessage ? redactString(input.errorMessage) : null) : existing.lastErrorMessage,
        Boolean(input.markVerified),
        Boolean(input.markSuccessOp),
        Boolean(input.markFailure),
        input.userId,
        input.integrationId
      ]
    );
    await this.pool.query(
      `INSERT INTO integration_health_snapshots (id, user_id, integration_id, health_state, latency_ms, error_category, quota_state)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        crypto.randomUUID(),
        input.userId,
        input.integrationId,
        input.healthState,
        input.latencyMs ?? null,
        input.errorCategory ?? null,
        input.quotaState ?? existing.quotaState
      ]
    );
    await this.pool.query(
      `INSERT INTO integration_credential_history (id, user_id, integration_id, action, actor, key_version, masked_identifier, health_state, note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        crypto.randomUUID(),
        input.userId,
        input.integrationId,
        input.markFailure ? 'verification_failed' : 'verified',
        input.actor,
        existing.keyVersion,
        existing.maskedIdentifier,
        input.healthState,
        input.note ? redactString(input.note) : null
      ]
    );
    return res.rows[0] ? mapStoredCredentialSummaryRow(res.rows[0]) : null;
  }

  async deleteIntegrationCredential(
    userId: string,
    integrationId: string,
    actor: string,
    action: 'deleted' | 'disconnected' = 'deleted'
  ): Promise<boolean> {
    const existing = await this.getIntegrationCredentialSummary(userId, integrationId);
    if (!existing) return false;
    const res = await this.pool.query(
      `DELETE FROM integration_credentials WHERE user_id = $1 AND integration_id = $2`,
      [userId, integrationId]
    );
    if ((res.rowCount ?? 0) === 0) return false;
    await this.pool.query(
      `INSERT INTO integration_credential_history (id, user_id, integration_id, action, actor, key_version, masked_identifier, health_state, note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'NOT_CONFIGURED',$8)`,
      [
        crypto.randomUUID(),
        userId,
        integrationId,
        action,
        actor,
        existing.keyVersion,
        existing.maskedIdentifier,
        action === 'disconnected' ? 'Integration disconnected and encrypted secret removed' : 'Encrypted secret permanently deleted'
      ]
    );
    return true;
  }

  async listCredentialHistory(userId: string, limit = 100): Promise<CredentialHistoryRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM integration_credential_history WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [userId, limit]
    );
    return res.rows.map(mapCredentialHistoryRow);
  }

  async getProviderSelectionPolicy(userId: string, featureKey: string): Promise<ProviderSelectionPolicyRecord | null> {
    const res = await this.pool.query(
      `SELECT * FROM provider_selection_policies WHERE user_id = $1 AND feature_key = $2`,
      [userId, featureKey]
    );
    return res.rows[0] ? mapProviderSelectionPolicyRow(res.rows[0]) : null;
  }

  async listProviderSelectionPolicies(userId: string): Promise<ProviderSelectionPolicyRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM provider_selection_policies WHERE user_id = $1 ORDER BY feature_key ASC`,
      [userId]
    );
    return res.rows.map(mapProviderSelectionPolicyRow);
  }

  async upsertProviderSelectionPolicy(
    userId: string,
    featureKey: string,
    input: ProviderSelectionPolicyInput & { activeProviderId?: string | null }
  ): Promise<ProviderSelectionPolicyRecord> {
    const res = await this.pool.query(
      `INSERT INTO provider_selection_policies (
        id, user_id, feature_key, primary_provider_id, backup_providers_json, allowed_providers_json,
        priority_order_json, automatic_failover, max_retries, quota_limit, privacy_requirement,
        active_provider_id
      ) VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,$8,$9,$10,$11,$12)
      ON CONFLICT (user_id, feature_key) DO UPDATE SET
        primary_provider_id = EXCLUDED.primary_provider_id,
        backup_providers_json = EXCLUDED.backup_providers_json,
        allowed_providers_json = EXCLUDED.allowed_providers_json,
        priority_order_json = EXCLUDED.priority_order_json,
        automatic_failover = EXCLUDED.automatic_failover,
        max_retries = EXCLUDED.max_retries,
        quota_limit = EXCLUDED.quota_limit,
        privacy_requirement = EXCLUDED.privacy_requirement,
        active_provider_id = COALESCE(EXCLUDED.active_provider_id, provider_selection_policies.active_provider_id),
        updated_at = NOW()
      RETURNING *`,
      [
        crypto.randomUUID(),
        userId,
        featureKey,
        input.primaryProviderId,
        JSON.stringify(input.backupProviders),
        JSON.stringify(input.allowedProviders),
        JSON.stringify(input.priorityOrder),
        input.automaticFailover,
        input.maxRetries,
        input.quotaLimit ?? null,
        input.privacyRequirement,
        input.activeProviderId !== undefined ? input.activeProviderId : input.primaryProviderId
      ]
    );
    return mapProviderSelectionPolicyRow(res.rows[0]!);
  }

  async recordProviderSwitchEvent(
    input: Parameters<StorageRepository['recordProviderSwitchEvent']>[0]
  ): Promise<ProviderSwitchEventRecord> {
    const res = await this.pool.query(
      `INSERT INTO provider_switch_events (
        id, user_id, feature_key, previous_provider_id, new_provider_id, reason,
        cost_classification, authorization_decision, result
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [
        crypto.randomUUID(),
        input.userId,
        input.featureKey,
        input.previousProviderId,
        input.newProviderId,
        redactString(input.reason),
        input.costClassification,
        input.authorizationDecision,
        input.result
      ]
    );
    return mapProviderSwitchEventRow(res.rows[0]!);
  }

  async listProviderSwitchEvents(userId: string, limit = 100): Promise<ProviderSwitchEventRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM provider_switch_events WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [userId, limit]
    );
    return res.rows.map(mapProviderSwitchEventRow);
  }

  // ===== PHASE 9: AUTOTUBE SHIELD ADVANCED SECURITY =====

  async getEmergencySecurityState(): Promise<SecurityEmergencyStateRecord> {
    const res = await this.pool.query(`SELECT * FROM security_emergency_state WHERE id = 'singleton'`);
    return res.rows[0] ? mapEmergencyStateRow(res.rows[0]) : defaultEmergencyState();
  }

  async saveEmergencySecurityState(
    state: Omit<SecurityEmergencyStateRecord, 'updatedAt'>
  ): Promise<SecurityEmergencyStateRecord> {
    const res = await this.pool.query(
      `INSERT INTO security_emergency_state (
        id, active, activated_at, activated_by, reason, in_progress_policy, blocks_json,
        paused_autopilot_channels, recovered_at, recovered_by, recovery_note, updated_at
      ) VALUES ('singleton',$1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,NOW())
      ON CONFLICT (id) DO UPDATE SET
        active = EXCLUDED.active,
        activated_at = EXCLUDED.activated_at,
        activated_by = EXCLUDED.activated_by,
        reason = EXCLUDED.reason,
        in_progress_policy = EXCLUDED.in_progress_policy,
        blocks_json = EXCLUDED.blocks_json,
        paused_autopilot_channels = EXCLUDED.paused_autopilot_channels,
        recovered_at = EXCLUDED.recovered_at,
        recovered_by = EXCLUDED.recovered_by,
        recovery_note = EXCLUDED.recovery_note,
        updated_at = NOW()
      RETURNING *`,
      [
        state.active,
        state.activatedAt,
        state.activatedBy,
        state.reason ? redactString(state.reason) : null,
        state.inProgressPolicy,
        JSON.stringify(state.blocks),
        state.pausedAutopilotChannels,
        state.recoveredAt,
        state.recoveredBy,
        state.recoveryNote ? redactString(state.recoveryNote) : null
      ]
    );
    return mapEmergencyStateRow(res.rows[0]);
  }

  async pauseAllAutopilotForUser(userId: string, reason: string): Promise<number> {
    const safeReason = redactString(reason).slice(0, 300);
    const chRes = await this.pool.query(
      `SELECT a.channel_id, a.autopilot_policy_json
       FROM automation_settings a
       JOIN youtube_channels c ON c.id = a.channel_id
       WHERE c.user_id = $1`,
      [userId]
    );
    let count = 0;
    for (const row of chRes.rows) {
      const existing = AutopilotPolicySchema.parse(parseJsonColumn(row.autopilot_policy_json, {}));
      const updated = { ...existing, enabled: false };
      await this.pool.query(
        `UPDATE automation_settings
         SET active = FALSE, paused_reason = $1, autopilot_policy_json = $2::jsonb, updated_at = NOW()
         WHERE channel_id = $3`,
        [safeReason, JSON.stringify(updated), row.channel_id]
      );
      count++;
    }
    return count;
  }

  async getNetworkProtectionPolicy(): Promise<NetworkProtectionPolicyRecord> {
    const res = await this.pool.query(`SELECT * FROM security_network_policies WHERE id = 'singleton'`);
    return res.rows[0] ? mapNetworkPolicyRow(res.rows[0]) : defaultNetworkPolicy();
  }

  async saveNetworkProtectionPolicy(input: NetworkProtectionPolicyInput): Promise<NetworkProtectionPolicyRecord> {
    const res = await this.pool.query(
      `INSERT INTO security_network_policies (
        id, ip_blocklist_json, ip_allowlist_json, blocked_methods_json,
        suspicious_threshold_per_min, high_risk_limits_json, request_timeout_ms, updated_at
      ) VALUES ('singleton',$1::jsonb,$2::jsonb,$3::jsonb,$4,$5::jsonb,$6,NOW())
      ON CONFLICT (id) DO UPDATE SET
        ip_blocklist_json = EXCLUDED.ip_blocklist_json,
        ip_allowlist_json = EXCLUDED.ip_allowlist_json,
        blocked_methods_json = EXCLUDED.blocked_methods_json,
        suspicious_threshold_per_min = EXCLUDED.suspicious_threshold_per_min,
        high_risk_limits_json = EXCLUDED.high_risk_limits_json,
        request_timeout_ms = EXCLUDED.request_timeout_ms,
        updated_at = NOW()
      RETURNING *`,
      [
        JSON.stringify(input.ipBlocklist),
        JSON.stringify(input.ipAllowlist),
        JSON.stringify(input.blockedMethods),
        input.suspiciousThresholdPerMin,
        JSON.stringify(input.highRiskLimits),
        input.requestTimeoutMs
      ]
    );
    return mapNetworkPolicyRow(res.rows[0]);
  }

  async recordCredentialAccessAudit(
    input: Parameters<StorageRepository['recordCredentialAccessAudit']>[0]
  ): Promise<CredentialAccessAuditRecord> {
    const res = await this.pool.query(
      `INSERT INTO credential_access_audit (
        id, user_id, credential_id, requesting_service, access_purpose,
        authorization_decision, result, correlation_id
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [
        crypto.randomUUID(),
        input.userId,
        input.credentialId,
        input.requestingService,
        redactString(input.accessPurpose).slice(0, 240),
        input.authorizationDecision,
        input.result,
        input.correlationId ?? null
      ]
    );
    return mapCredentialAccessAuditRow(res.rows[0]!);
  }

  async listCredentialAccessAudits(userId: string, limit = 100): Promise<CredentialAccessAuditRecord[]> {
    const clamped = Math.max(1, Math.min(limit, 200));
    const res = await this.pool.query(
      `SELECT * FROM credential_access_audit WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [userId, clamped]
    );
    return res.rows.map(mapCredentialAccessAuditRow);
  }

  async listUserSessions(userId: string, currentTokenHash?: string): Promise<ActiveSessionSummary[]> {
    const res = await this.pool.query(
      `SELECT * FROM sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [userId]
    );
    return res.rows.map((r) => mapSessionSummaryRow(r, currentTokenHash));
  }

  async revokeSessionById(userId: string, sessionId: string, revokedAtIso: string): Promise<boolean> {
    const res = await this.pool.query(
      `UPDATE sessions SET revoked_at = $1 WHERE id = $2 AND user_id = $3 AND revoked_at IS NULL`,
      [revokedAtIso, sessionId, userId]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async revokeOtherSessions(userId: string, keepTokenHash: string, revokedAtIso: string): Promise<number> {
    const res = await this.pool.query(
      `UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND token_hash != $3 AND revoked_at IS NULL`,
      [revokedAtIso, userId, keepTokenHash]
    );
    return res.rowCount ?? 0;
  }

  async upsertSecurityThreatAlert(
    input: Parameters<StorageRepository['upsertSecurityThreatAlert']>[0]
  ): Promise<SecurityThreatAlertRecord> {
    const safeEvidence = redactSensitiveData(input.evidence);
    const res = await this.pool.query(
      `INSERT INTO security_threat_alerts (
        id, rule_id, category, severity, title, summary, occurrence_count,
        actor, target_resource, evidence_json, status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,'open')
      ON CONFLICT (rule_id) DO UPDATE SET
        severity = EXCLUDED.severity,
        title = EXCLUDED.title,
        summary = EXCLUDED.summary,
        occurrence_count = EXCLUDED.occurrence_count,
        actor = EXCLUDED.actor,
        target_resource = EXCLUDED.target_resource,
        evidence_json = EXCLUDED.evidence_json,
        updated_at = NOW()
      RETURNING *`,
      [
        crypto.randomUUID(),
        input.ruleId,
        input.category,
        input.severity,
        redactString(input.title),
        redactString(input.summary),
        input.occurrenceCount,
        input.actor ?? null,
        input.targetResource ?? null,
        JSON.stringify(safeEvidence)
      ]
    );
    return mapThreatAlertRow(res.rows[0]!);
  }

  async listSecurityThreatAlerts(limit = 100): Promise<SecurityThreatAlertRecord[]> {
    const clamped = Math.max(1, Math.min(limit, 200));
    const res = await this.pool.query(
      `SELECT * FROM security_threat_alerts ORDER BY updated_at DESC LIMIT $1`,
      [clamped]
    );
    return res.rows.map(mapThreatAlertRow);
  }

  async updateSecurityThreatAlertStatus(
    alertId: string,
    status: 'open' | 'acknowledged' | 'resolved'
  ): Promise<SecurityThreatAlertRecord | null> {
    const res = await this.pool.query(
      `UPDATE security_threat_alerts SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [status, alertId]
    );
    return res.rows[0] ? mapThreatAlertRow(res.rows[0]) : null;
  }
}
