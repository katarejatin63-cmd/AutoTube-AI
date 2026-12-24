import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import {
  assertValidTaskTransition,
  redactSensitiveData,
  redactString,
  type ChannelConfigInput,
  type ChannelConfigUpdate,
  type ChannelRecord,
  type CreateTaskInput,
  type DashboardOverviewResponse,
  type SecurityEventRecord,
  type TaskEventRecord,
  type TaskRecord,
  type TaskState,
  type UserSummary,
  type WorkerHeartbeatInput,
  type WorkerHeartbeatRecord
} from '@autotube/shared';
import {
  buildChannelConfigPayload,
  mapChannelRow,
  mapSecurityEventRow,
  mapTaskEventRow,
  mapTaskRow,
  mapUserSummary,
  mapWorkerRow,
  PHASE1_MODULE_STATUSES
} from './mappers.js';
import type {
  CreateTaskResult,
  StorageHealth,
  StorageRepository,
  StoredSessionRecord,
  StoredUserRecord
} from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

export class PostgresRepository implements StorageRepository {
  public readonly driver = 'postgres' as const;
  private readonly pool: Pool;

  constructor(databaseUrl: string) {
    this.pool = new Pool({
      connectionString: databaseUrl,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000
    });
  }

  async initialize(): Promise<void> {
    const files = (await fs.readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
    const client = await this.pool.connect();
    try {
      for (const file of files) {
        const sql = await fs.readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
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
    await this.pool.end();
  }

  async getUserCount(): Promise<number> {
    const res = await this.pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM users');
    return Number(res.rows[0]?.count ?? 0);
  }

  async createOwnerUser(input: {
    id: string;
    email: string;
    displayName: string | null;
    passwordHash: string;
  }): Promise<UserSummary> {
    const res = await this.pool.query(
      `INSERT INTO users (id, email, display_name, password_hash, auth_provider)
       VALUES ($1, $2, $3, $4, 'local_owner')
       RETURNING id, email, display_name, auth_provider, created_at`,
      [input.id, input.email.toLowerCase(), input.displayName, input.passwordHash]
    );
    return mapUserSummary(res.rows[0]!);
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
         (id, user_id, channel_name, channel_url, niche, language, configuration_json, connection_status)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 'disconnected')`,
        [
          channelUuid,
          userId,
          input.channelName,
          input.channelUrl || null,
          input.niche,
          input.language,
          JSON.stringify(configPayload)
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
    const merged: ChannelConfigInput = {
      channelName: input.channelName ?? existing.channelName,
      channelUrl: input.channelUrl !== undefined ? input.channelUrl : existing.channelUrl ?? '',
      niche: input.niche ?? existing.niche,
      subtopics: input.subtopics ?? existing.subtopics,
      targetAudience: input.targetAudience ?? existing.targetAudience,
      audienceLevel: (input.audienceLevel ?? existing.audienceLevel) as ChannelConfigInput['audienceLevel'],
      language: input.language ?? existing.language,
      secondaryLanguages: input.secondaryLanguages ?? existing.secondaryLanguages,
      videoFormats: input.videoFormats ?? existing.videoFormats,
      preferredDurationSec: input.preferredDurationSec ?? existing.preferredDurationSec,
      narrationStyle: input.narrationStyle ?? existing.narrationStyle,
      voicePreference: input.voicePreference ?? existing.voicePreference,
      visualStyle: input.visualStyle ?? existing.visualStyle,
      publishingFrequency: input.publishingFrequency ?? existing.publishingFrequency,
      preferredTimes: input.preferredTimes ?? existing.preferredTimes,
      contentRestrictions: input.contentRestrictions ?? existing.contentRestrictions,
      topicsToAvoid: input.topicsToAvoid ?? existing.topicsToAvoid,
      publishingMode: input.publishingMode ?? existing.publishingMode
    };
    const payload = buildChannelConfigPayload(merged);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE youtube_channels
         SET channel_name = $1, channel_url = $2, niche = $3, language = $4,
             configuration_json = $5::jsonb, updated_at = NOW()
         WHERE id = $6 AND user_id = $7`,
        [
          merged.channelName,
          merged.channelUrl || null,
          merged.niche,
          merged.language,
          JSON.stringify(payload),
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
      await client.query(
        `UPDATE tasks
         SET state = $1,
             error_info = COALESCE($2, error_info),
             cancelled_at = COALESCE($3, cancelled_at),
             result_evidence_json = COALESCE($4::jsonb, result_evidence_json),
             updated_at = NOW()
         WHERE id = $5`,
        [
          nextState,
          options?.errorInfo ?? null,
          options?.cancelledAt ?? null,
          options?.resultEvidence ? JSON.stringify(redactSensitiveData(options.resultEvidence)) : null,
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

  async claimNextQueuedTask(workerId: string): Promise<TaskRecord | null> {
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
      await client.query(`UPDATE tasks SET state = 'RUNNING', updated_at = NOW() WHERE id = $1`, [claimedId]);
      await client.query(
        `INSERT INTO job_events (id, task_id, event, verification_evidence_json)
         VALUES ($1, $2, 'LEASE_CLAIMED', $3::jsonb)`,
        [crypto.randomUUID(), claimedId, JSON.stringify({ workerId })]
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
}
