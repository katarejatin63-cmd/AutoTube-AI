import type {
  ChannelConfigInput,
  ChannelConfigUpdate,
  ChannelRecord,
  CreateTaskInput,
  DashboardOverviewResponse,
  SecurityEventRecord,
  TaskEventRecord,
  TaskRecord,
  TaskState,
  UserSummary,
  WorkerHeartbeatInput,
  WorkerHeartbeatRecord
} from '@autotube/shared';

export interface StoredUserRecord extends UserSummary {
  passwordHash: string;
}

export interface StoredSessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  revokedAt: string | null;
}

export interface CreateTaskResult {
  task: TaskRecord;
  created: boolean;
}

export interface StorageHealth {
  driver: 'postgres' | 'sqlite-dev';
  connected: boolean;
  error: string | null;
}

export interface StorageRepository {
  readonly driver: 'postgres' | 'sqlite-dev';
  initialize(): Promise<void>;
  ping(): Promise<StorageHealth>;
  close(): Promise<void>;

  getUserCount(): Promise<number>;
  createOwnerUser(input: {
    id: string;
    email: string;
    displayName: string | null;
    passwordHash: string;
  }): Promise<UserSummary>;
  findUserByEmail(email: string): Promise<StoredUserRecord | null>;
  findUserById(id: string): Promise<UserSummary | null>;

  createSession(input: {
    id: string;
    userId: string;
    tokenHash: string;
    userAgent: string | null;
    ipAddress: string | null;
    expiresAt: string;
  }): Promise<void>;
  findValidSession(tokenHash: string, nowIso: string): Promise<{ session: StoredSessionRecord; user: UserSummary } | null>;
  revokeSession(tokenHash: string, revokedAtIso: string): Promise<void>;

  listChannelsByUser(userId: string): Promise<ChannelRecord[]>;
  getChannelById(userId: string, channelId: string): Promise<ChannelRecord | null>;
  createChannel(userId: string, input: ChannelConfigInput): Promise<ChannelRecord>;
  updateChannel(userId: string, channelId: string, input: ChannelConfigUpdate): Promise<ChannelRecord | null>;
  deleteChannel(userId: string, channelId: string): Promise<boolean>;
  setChannelAutomationState(
    userId: string,
    channelId: string,
    active: boolean,
    reason: string | null
  ): Promise<ChannelRecord | null>;

  listTasksByUser(userId: string, stateFilter?: TaskState): Promise<TaskRecord[]>;
  getTaskById(userId: string, taskId: string): Promise<TaskRecord | null>;
  createTask(userId: string, input: CreateTaskInput): Promise<CreateTaskResult>;
  transitionTask(
    taskId: string,
    nextState: TaskState,
    options?: {
      eventName?: string;
      verificationEvidence?: Record<string, unknown>;
      errorInfo?: string | null;
      cancelledAt?: string | null;
      resultEvidence?: Record<string, unknown> | null;
    }
  ): Promise<TaskRecord | null>;
  claimNextQueuedTask(workerId: string): Promise<TaskRecord | null>;

  upsertWorkerHeartbeat(input: WorkerHeartbeatInput): Promise<WorkerHeartbeatRecord>;
  listWorkers(): Promise<WorkerHeartbeatRecord[]>;

  recordSecurityEvent(input: {
    eventType: string;
    severity: SecurityEventRecord['severity'];
    source: string;
    ipAddress: string | null;
    details: Record<string, unknown>;
  }): Promise<void>;
  listSecurityEvents(limit?: number): Promise<SecurityEventRecord[]>;

  getTaskEvents(taskId: string): Promise<TaskEventRecord[]>;
  getOverviewForUser(userId: string): Promise<DashboardOverviewResponse>;
}
