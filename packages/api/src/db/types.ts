import type {
  ChannelConfigInput,
  ChannelConfigUpdate,
  ChannelRecord,
  ConnectionStatus,
  CreateTaskInput,
  DashboardOverviewResponse,
  RefreshTokenStatus,
  SecurityEventRecord,
  StorageAssetCategory,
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

export type BootstrapResult =
  | { status: 'created'; user: UserSummary }
  | { status: 'already_exists' };

export type LeaseMutationResult =
  | { status: 'updated'; task: TaskRecord }
  | { status: 'not_found' }
  | { status: 'lease_ownership_mismatch'; currentOwner: string | null }
  | { status: 'invalid_state'; currentState: TaskState };

export interface ConsumedOAuthState {
  userId: string;
  channelProfileId: string;
  requestedScopes: string[];
}

export interface ChannelOAuthSecretRow {
  channel: ChannelRecord;
  oauthTokensEncrypted: string | null;
}

export interface StorageObjectRecord {
  id: string;
  taskId: string | null;
  projectId: string | null;
  category: StorageAssetCategory;
  provider: string;
  objectKey: string;
  sizeBytes: number;
  mimeType: string;
  checksumSha256: string;
  expiresAt: string | null;
  deletedAt: string | null;
  createdAt: string;
}

export interface StorageRepository {
  readonly driver: 'postgres' | 'sqlite-dev';
  initialize(): Promise<void>;
  ping(): Promise<StorageHealth>;
  close(): Promise<void>;

  getUserCount(): Promise<number>;
  bootstrapOwnerIfEmpty(input: {
    userId: string;
    email: string;
    displayName: string | null;
    passwordHash: string;
    sessionId: string;
    tokenHash: string;
    userAgent: string | null;
    ipAddress: string | null;
    expiresAt: string;
  }): Promise<BootstrapResult>;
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

  createOAuthState(input: {
    stateHash: string;
    userId: string;
    channelProfileId: string;
    requestedScopes: string[];
    expiresAt: string;
  }): Promise<void>;
  consumeValidOAuthState(stateHash: string, nowIso: string): Promise<ConsumedOAuthState | null>;
  getChannelWithSecrets(userId: string, channelProfileId: string): Promise<ChannelOAuthSecretRow | null>;
  setChannelOAuthPending(userId: string, channelProfileId: string): Promise<ChannelRecord | null>;
  saveVerifiedYoutubeConnection(input: {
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
  }): Promise<ChannelRecord>;
  updateChannelOAuthState(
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
  ): Promise<ChannelRecord | null>;
  disconnectYoutubeChannel(userId: string, channelProfileId: string, revokedAtIso: string): Promise<ChannelRecord | null>;
  recordApiQuotaUsage(input: {
    provider: string;
    operation: string;
    units: number;
    channelProfileId?: string | null;
    httpStatus?: number | null;
  }): Promise<void>;
  getDailyApiQuotaUsed(provider: string, sinceIso: string): Promise<number>;

  listTasksByUser(userId: string, stateFilter?: TaskState): Promise<TaskRecord[]>;
  getTaskById(userId: string, taskId: string): Promise<TaskRecord | null>;
  countQueuedTasks(): Promise<number>;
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
  claimNextQueuedTask(workerId: string, leaseSeconds?: number): Promise<TaskRecord | null>;
  renewTaskLease(
    taskId: string,
    workerId: string,
    leaseSeconds: number,
    progressNote?: string
  ): Promise<LeaseMutationResult>;
  completeLeasedTask(
    taskId: string,
    workerId: string,
    nextState: 'RUNNING' | 'ANALYZED' | 'FAILED' | 'BLOCKED',
    options?: {
      retryable?: boolean;
      verificationEvidence?: Record<string, unknown>;
      errorInfo?: string | null;
    }
  ): Promise<LeaseMutationResult>;
  reclaimExpiredLeases(nowIso?: string): Promise<TaskRecord[]>;

  upsertWorkerHeartbeat(input: WorkerHeartbeatInput): Promise<WorkerHeartbeatRecord>;
  listWorkers(): Promise<WorkerHeartbeatRecord[]>;

  recordWorkerDispatchRun(input: {
    triggerSource: string;
    taskId: string | null;
    status: string;
    details?: Record<string, unknown>;
  }): Promise<void>;
  countWorkerDispatchRunsSince(sinceIso: string): Promise<number>;

  recordStorageObject(input: {
    taskId?: string | null;
    projectId?: string | null;
    category: StorageAssetCategory;
    provider: string;
    objectKey: string;
    sizeBytes: number;
    mimeType: string;
    checksumSha256: string;
    expiresAt: string | null;
  }): Promise<StorageObjectRecord>;
  getStorageObjectByKey(objectKey: string): Promise<StorageObjectRecord | null>;
  listExpiredStorageObjects(nowIso: string): Promise<StorageObjectRecord[]>;
  markStorageObjectDeleted(id: string, deletedAtIso: string): Promise<void>;
  getActiveStorageUsageBytes(provider?: string): Promise<number>;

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
