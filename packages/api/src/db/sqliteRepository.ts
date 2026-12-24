import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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

const SQLITE_SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT,
  password_hash TEXT NOT NULL,
  auth_provider TEXT NOT NULL DEFAULT 'local_owner',
  preferences_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  user_agent TEXT,
  ip_address TEXT,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS youtube_channels (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT UNIQUE,
  channel_name TEXT NOT NULL,
  channel_url TEXT,
  niche TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'English',
  configuration_json TEXT NOT NULL DEFAULT '{}',
  connection_status TEXT NOT NULL DEFAULT 'disconnected',
  oauth_tokens_encrypted TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS automation_settings (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL UNIQUE REFERENCES youtube_channels(id) ON DELETE CASCADE,
  publishing_mode TEXT NOT NULL DEFAULT 'approval',
  frequency_json TEXT NOT NULL DEFAULT '{}',
  limits_json TEXT NOT NULL DEFAULT '{}',
  preferences_json TEXT NOT NULL DEFAULT '{}',
  active INTEGER NOT NULL DEFAULT 0,
  paused_reason TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT REFERENCES youtube_channels(id) ON DELETE SET NULL,
  project_id TEXT,
  objective TEXT NOT NULL,
  trigger_source TEXT NOT NULL,
  state TEXT NOT NULL,
  input_refs_json TEXT NOT NULL DEFAULT '{}',
  skill_refs_json TEXT NOT NULL DEFAULT '[]',
  resource_reqs_json TEXT NOT NULL DEFAULT '{}',
  permission_state TEXT NOT NULL DEFAULT 'authorized_owner',
  idempotency_key TEXT NOT NULL UNIQUE,
  deadline_at TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3,
  expected_outputs_json TEXT NOT NULL DEFAULT '{}',
  verification_method TEXT NOT NULL DEFAULT 'worker_evidence',
  result_evidence_json TEXT,
  error_info TEXT,
  cancelled_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS job_events (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  event TEXT NOT NULL,
  verification_evidence_json TEXT NOT NULL DEFAULT '{}',
  timestamp TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS worker_heartbeats (
  worker_id TEXT PRIMARY KEY,
  environment TEXT NOT NULL,
  ffmpeg_version TEXT,
  capabilities_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'online',
  last_seen_at TEXT NOT NULL,
  started_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS security_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  severity TEXT NOT NULL,
  source TEXT NOT NULL,
  ip_address TEXT,
  details_json TEXT NOT NULL DEFAULT '{}',
  timestamp TEXT NOT NULL
);
`;

export class SqliteDevRepository implements StorageRepository {
  public readonly driver = 'sqlite-dev' as const;
  private db: DatabaseSync | null = null;
  private readonly dbPath: string;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
  }

  private getDb(): DatabaseSync {
    if (!this.db) {
      throw new Error('Database connection is closed');
    }
    return this.db;
  }

  async initialize(): Promise<void> {
    if (this.dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(this.dbPath)), { recursive: true });
    }
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec(SQLITE_SCHEMA_SQL);
  }

  async ping(): Promise<StorageHealth> {
    try {
      const db = this.getDb();
      db.prepare('SELECT 1 AS ok').get();
      return { driver: this.driver, connected: true, error: null };
    } catch (err) {
      return {
        driver: this.driver,
        connected: false,
        error: redactString(err instanceof Error ? err.message : 'Database connection error')
      };
    }
  }

  async close(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  async getUserCount(): Promise<number> {
    const row = this.getDb().prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
    return Number(row?.count ?? 0);
  }

  async createOwnerUser(input: {
    id: string;
    email: string;
    displayName: string | null;
    passwordHash: string;
  }): Promise<UserSummary> {
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `INSERT INTO users (id, email, display_name, password_hash, auth_provider, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'local_owner', ?, ?)`
      )
      .run(input.id, input.email.toLowerCase(), input.displayName, input.passwordHash, now, now);
    const created = await this.findUserById(input.id);
    if (!created) throw new Error('Failed to read created owner user');
    return created;
  }

  async findUserByEmail(email: string): Promise<StoredUserRecord | null> {
    const row = this.getDb()
      .prepare(
        `SELECT id, email, display_name, password_hash, auth_provider, created_at
         FROM users WHERE email = ?`
      )
      .get(email.toLowerCase()) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      ...mapUserSummary(row),
      passwordHash: String(row.password_hash)
    };
  }

  async findUserById(id: string): Promise<UserSummary | null> {
    const row = this.getDb()
      .prepare(`SELECT id, email, display_name, auth_provider, created_at FROM users WHERE id = ?`)
      .get(id) as Record<string, unknown> | undefined;
    return row ? mapUserSummary(row) : null;
  }

  async createSession(input: {
    id: string;
    userId: string;
    tokenHash: string;
    userAgent: string | null;
    ipAddress: string | null;
    expiresAt: string;
  }): Promise<void> {
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `INSERT INTO sessions (id, user_id, token_hash, user_agent, ip_address, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(input.id, input.userId, input.tokenHash, input.userAgent, input.ipAddress, input.expiresAt, now);
  }

  async findValidSession(
    tokenHash: string,
    nowIso: string
  ): Promise<{ session: StoredSessionRecord; user: UserSummary } | null> {
    const row = this.getDb()
      .prepare(
        `SELECT s.id AS s_id, s.user_id, s.token_hash, s.expires_at, s.revoked_at,
                u.id, u.email, u.display_name, u.auth_provider, u.created_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?`
      )
      .get(tokenHash, nowIso) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      session: {
        id: String(row.s_id),
        userId: String(row.user_id),
        tokenHash: String(row.token_hash),
        expiresAt: String(row.expires_at),
        revokedAt: row.revoked_at ? String(row.revoked_at) : null
      },
      user: mapUserSummary(row)
    };
  }

  async revokeSession(tokenHash: string, revokedAtIso: string): Promise<void> {
    this.getDb().prepare(`UPDATE sessions SET revoked_at = ? WHERE token_hash = ?`).run(revokedAtIso, tokenHash);
  }

  async listChannelsByUser(userId: string): Promise<ChannelRecord[]> {
    const rows = this.getDb()
      .prepare(
        `SELECT c.*, a.publishing_mode, a.active, a.paused_reason
         FROM youtube_channels c
         LEFT JOIN automation_settings a ON a.channel_id = c.id
         WHERE c.user_id = ?
         ORDER BY c.created_at DESC`
      )
      .all(userId) as Record<string, unknown>[];
    return rows.map(mapChannelRow);
  }

  async getChannelById(userId: string, channelId: string): Promise<ChannelRecord | null> {
    const row = this.getDb()
      .prepare(
        `SELECT c.*, a.publishing_mode, a.active, a.paused_reason
         FROM youtube_channels c
         LEFT JOIN automation_settings a ON a.channel_id = c.id
         WHERE c.user_id = ? AND c.id = ?`
      )
      .get(userId, channelId) as Record<string, unknown> | undefined;
    return row ? mapChannelRow(row) : null;
  }

  async createChannel(userId: string, input: ChannelConfigInput): Promise<ChannelRecord> {
    const db = this.getDb();
    const channelUuid = crypto.randomUUID();
    const settingsUuid = crypto.randomUUID();
    const now = new Date().toISOString();
    const payload = buildChannelConfigPayload(input);
    db.exec('BEGIN');
    try {
      db.prepare(
        `INSERT INTO youtube_channels
         (id, user_id, channel_name, channel_url, niche, language, configuration_json, connection_status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'disconnected', ?, ?)`
      ).run(
        channelUuid,
        userId,
        input.channelName,
        input.channelUrl || null,
        input.niche,
        input.language,
        JSON.stringify(payload),
        now,
        now
      );
      db.prepare(
        `INSERT INTO automation_settings (id, channel_id, publishing_mode, active, paused_reason, updated_at)
         VALUES (?, ?, ?, 0, 'Automation not yet started', ?)`
      ).run(settingsUuid, channelUuid, input.publishingMode, now);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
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
    const now = new Date().toISOString();
    const db = this.getDb();
    db.exec('BEGIN');
    try {
      db.prepare(
        `UPDATE youtube_channels
         SET channel_name = ?, channel_url = ?, niche = ?, language = ?, configuration_json = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      ).run(
        merged.channelName,
        merged.channelUrl || null,
        merged.niche,
        merged.language,
        JSON.stringify(buildChannelConfigPayload(merged)),
        now,
        channelId,
        userId
      );
      db.prepare(`UPDATE automation_settings SET publishing_mode = ?, updated_at = ? WHERE channel_id = ?`).run(
        merged.publishingMode,
        now,
        channelId
      );
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return this.getChannelById(userId, channelId);
  }

  async deleteChannel(userId: string, channelId: string): Promise<boolean> {
    const res = this.getDb()
      .prepare(`DELETE FROM youtube_channels WHERE id = ? AND user_id = ?`)
      .run(channelId, userId);
    return Number(res.changes) > 0;
  }

  async setChannelAutomationState(
    userId: string,
    channelId: string,
    active: boolean,
    reason: string | null
  ): Promise<ChannelRecord | null> {
    const existing = await this.getChannelById(userId, channelId);
    if (!existing) return null;
    this.getDb()
      .prepare(`UPDATE automation_settings SET active = ?, paused_reason = ?, updated_at = ? WHERE channel_id = ?`)
      .run(active ? 1 : 0, reason, new Date().toISOString(), channelId);
    return this.getChannelById(userId, channelId);
  }

  async listTasksByUser(userId: string, stateFilter?: TaskState): Promise<TaskRecord[]> {
    const rows = (
      stateFilter
        ? this.getDb()
            .prepare(`SELECT * FROM tasks WHERE user_id = ? AND state = ? ORDER BY created_at DESC LIMIT 100`)
            .all(userId, stateFilter)
        : this.getDb()
            .prepare(`SELECT * FROM tasks WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`)
            .all(userId)
    ) as Record<string, unknown>[];
    const results: TaskRecord[] = [];
    for (const row of rows) {
      const events = await this.getTaskEvents(String(row.id));
      results.push(mapTaskRow(row, events));
    }
    return results;
  }

  async getTaskById(userId: string, taskId: string): Promise<TaskRecord | null> {
    const row = this.getDb()
      .prepare(`SELECT * FROM tasks WHERE id = ? AND user_id = ?`)
      .get(taskId, userId) as Record<string, unknown> | undefined;
    if (!row) return null;
    const events = await this.getTaskEvents(taskId);
    return mapTaskRow(row, events);
  }

  async createTask(userId: string, input: CreateTaskInput): Promise<CreateTaskResult> {
    const db = this.getDb();
    const existing = db
      .prepare(`SELECT * FROM tasks WHERE idempotency_key = ?`)
      .get(input.idempotencyKey) as Record<string, unknown> | undefined;
    if (existing) {
      if (String(existing.user_id) !== userId) {
        throw new Error('Idempotency key conflict');
      }
      const events = await this.getTaskEvents(String(existing.id));
      return { task: mapTaskRow(existing, events), created: false };
    }
    const taskId = crypto.randomUUID();
    const now = new Date().toISOString();
    db.exec('BEGIN');
    try {
      db.prepare(
        `INSERT INTO tasks
         (id, user_id, channel_id, objective, trigger_source, state, skill_refs_json, resource_reqs_json, idempotency_key, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'QUEUED', ?, ?, ?, ?, ?)`
      ).run(
        taskId,
        userId,
        input.channelId ?? null,
        input.objective,
        input.triggerSource,
        JSON.stringify(input.skillRefs),
        JSON.stringify(input.resourceReqs),
        input.idempotencyKey,
        now,
        now
      );
      db.prepare(
        `INSERT INTO job_events (id, task_id, event, verification_evidence_json, timestamp)
         VALUES (?, ?, 'STATE_QUEUED', ?, ?)`
      ).run(crypto.randomUUID(), taskId, JSON.stringify({ triggerSource: input.triggerSource }), now);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    const created = await this.getTaskById(userId, taskId);
    if (!created) throw new Error('Failed to load created task');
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
    const db = this.getDb();
    let userId: string | null = null;
    db.exec('BEGIN IMMEDIATE');
    try {
      const row = db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(taskId) as Record<string, unknown> | undefined;
      if (!row) {
        db.exec('ROLLBACK');
        return null;
      }
      userId = String(row.user_id);
      assertValidTaskTransition(row.state as TaskState, nextState);
      const now = new Date().toISOString();
      db.prepare(
        `UPDATE tasks
         SET state = ?,
             error_info = COALESCE(?, error_info),
             cancelled_at = COALESCE(?, cancelled_at),
             result_evidence_json = COALESCE(?, result_evidence_json),
             updated_at = ?
         WHERE id = ?`
      ).run(
        nextState,
        options?.errorInfo ?? null,
        options?.cancelledAt ?? null,
        options?.resultEvidence ? JSON.stringify(redactSensitiveData(options.resultEvidence)) : null,
        now,
        taskId
      );
      db.prepare(
        `INSERT INTO job_events (id, task_id, event, verification_evidence_json, timestamp)
         VALUES (?, ?, ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        taskId,
        options?.eventName ?? `STATE_${nextState}`,
        JSON.stringify(redactSensitiveData(options?.verificationEvidence ?? {})),
        now
      );
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return userId ? this.getTaskById(userId, taskId) : null;
  }

  async claimNextQueuedTask(workerId: string): Promise<TaskRecord | null> {
    const db = this.getDb();
    let claimedId: string | null = null;
    let userId: string | null = null;
    db.exec('BEGIN IMMEDIATE');
    try {
      const row = db
        .prepare(`SELECT * FROM tasks WHERE state = 'QUEUED' ORDER BY created_at ASC LIMIT 1`)
        .get() as Record<string, unknown> | undefined;
      if (!row) {
        db.exec('COMMIT');
        return null;
      }
      claimedId = String(row.id);
      userId = String(row.user_id);
      const now = new Date().toISOString();
      db.prepare(`UPDATE tasks SET state = 'RUNNING', updated_at = ? WHERE id = ?`).run(now, claimedId);
      db.prepare(
        `INSERT INTO job_events (id, task_id, event, verification_evidence_json, timestamp)
         VALUES (?, ?, 'LEASE_CLAIMED', ?, ?)`
      ).run(crypto.randomUUID(), claimedId, JSON.stringify({ workerId }), now);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return claimedId && userId ? this.getTaskById(userId, claimedId) : null;
  }

  async upsertWorkerHeartbeat(input: WorkerHeartbeatInput): Promise<WorkerHeartbeatRecord> {
    const now = new Date().toISOString();
    const db = this.getDb();
    db.prepare(
      `INSERT INTO worker_heartbeats (worker_id, environment, ffmpeg_version, capabilities_json, status, last_seen_at, started_at)
       VALUES (?, ?, ?, ?, 'online', ?, ?)
       ON CONFLICT(worker_id) DO UPDATE SET
         environment = excluded.environment,
         ffmpeg_version = excluded.ffmpeg_version,
         capabilities_json = excluded.capabilities_json,
         status = 'online',
         last_seen_at = excluded.last_seen_at`
    ).run(input.workerId, input.environment, input.ffmpegVersion, JSON.stringify(input.capabilities), now, now);
    const row = db
      .prepare(`SELECT * FROM worker_heartbeats WHERE worker_id = ?`)
      .get(input.workerId) as Record<string, unknown>;
    return mapWorkerRow(row);
  }

  async listWorkers(): Promise<WorkerHeartbeatRecord[]> {
    const rows = this.getDb()
      .prepare(`SELECT * FROM worker_heartbeats ORDER BY last_seen_at DESC`)
      .all() as Record<string, unknown>[];
    return rows.map(mapWorkerRow);
  }

  async recordSecurityEvent(input: {
    eventType: string;
    severity: SecurityEventRecord['severity'];
    source: string;
    ipAddress: string | null;
    details: Record<string, unknown>;
  }): Promise<void> {
    this.getDb()
      .prepare(
        `INSERT INTO security_events (id, event_type, severity, source, ip_address, details_json, timestamp)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        input.eventType,
        input.severity,
        input.source,
        input.ipAddress,
        JSON.stringify(redactSensitiveData(input.details)),
        new Date().toISOString()
      );
  }

  async listSecurityEvents(limit = 50): Promise<SecurityEventRecord[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const rows = this.getDb()
      .prepare(`SELECT * FROM security_events ORDER BY timestamp DESC LIMIT ?`)
      .all(safeLimit) as Record<string, unknown>[];
    return rows.map(mapSecurityEventRow);
  }

  async getTaskEvents(taskId: string): Promise<TaskEventRecord[]> {
    const rows = this.getDb()
      .prepare(`SELECT * FROM job_events WHERE task_id = ? ORDER BY timestamp ASC`)
      .all(taskId) as Record<string, unknown>[];
    return rows.map(mapTaskEventRow);
  }

  async getOverviewForUser(userId: string): Promise<DashboardOverviewResponse> {
    const [channels, tasks, workers] = await Promise.all([
      this.listChannelsByUser(userId),
      this.listTasksByUser(userId),
      this.listWorkers()
    ]);
    const secCount = this.getDb().prepare(`SELECT COUNT(*) AS count FROM security_events`).get() as { count: number };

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
      recentSecurityEventsCount: Number(secCount?.count ?? 0),
      moduleStatuses: PHASE1_MODULE_STATUSES
    };
  }
}
