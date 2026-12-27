import type {
  ActiveSessionSummary,
  AiProviderStateRecord,
  AiUsageRecord,
  AnalyticsDataFreshness,
  AnalyticsInsightRecord,
  AnalyticsMetricHistoryRecord,
  AnalyticsReportRecord,
  AnalyticsSyncJobRecord,
  AnalyticsSyncState,
  AnalyticsVerificationStatus,
  AudioNormalizationMetadata,
  AutopilotPolicy,
  ChannelAnalyticsSnapshotRecord,
  ChannelConfigInput,
  ChannelConfigUpdate,
  ChannelMemoryRecord,
  ChannelRecord,
  ClaimVerificationRecord,
  ClaimVerificationStatus,
  ConnectionStatus,
  ConsentAcceptanceInput,
  CredentialAccessAuditRecord,
  ContentCandidateRecord,
  ContentCandidateStatus,
  CreateChannelMemorySchema,
  CreateTaskInput,
  CredentialHistoryRecord,
  DashboardOverviewResponse,
  DataDeletionCategory,
  DataDeletionResult,
  FfprobeQaReport,
  GenerationHistoryRecord,
  IntegrationCategory,
  IntegrationConnectionState,
  IntegrationPricingClassification,
  IntegrationSecretKind,
  MediaAssetOrigin,
  MediaAssetRecord,
  MediaAssetType,
  MediaGenerationHistoryRecord,
  MediaJobRecord,
  MediaJobState,
  MediaJobStateHistoryEntry,
  MediaJobType,
  MediaValidationReport,
  MemoryCategory,
  MemoryConfirmationStatus,
  NetworkProtectionPolicyInput,
  NetworkProtectionPolicyRecord,
  PrivacyInventorySummary,
  ProviderSelectionPolicyInput,
  ProviderSelectionPolicyRecord,
  ProviderSwitchEventRecord,
  PublicationScheduleState,
  RefreshTokenStatus,
  RenderFormat,
  RenderJobRecord,
  RenderManifest,
  RenderOutputOrigin,
  RenderProfileName,
  RenderResourceUsage,
  ResearchSessionRecord,
  ResearchSourceRecord,
  ResearchSourceType,
  RetentionPoint,
  ScriptSection,
  ScriptVersionRecord,
  SecurityEventRecord,
  SecurityEmergencyStateRecord,
  SecurityThreatAlertRecord,
  SkillCategory,
  SkillChangeEntry,
  SkillDependencyRecord,
  SkillExecutionMode,
  SkillExecutionRecord,
  SkillInspectionReport,
  SkillManifestData,
  SkillRecord,
  SkillSecurityStatus,
  StorageAssetCategory,
  StoredCredentialSummary,
  StoryboardRecord,
  StoryboardScene,
  SubtitleFormat,
  TaskEventRecord,
  TaskRecord,
  TaskState,
  ThreatSeverity,
  TopicIdeaRecord,
  TopicIdeaStatus,
  UploadJobState,
  UserConsentRecord,
  UserSummary,
  VideoAnalyticsRecord,
  VideoFormat,
  VideoProjectRecord,
  WorkerHeartbeatInput,
  WorkerHeartbeatRecord,
  YoutubeMetadataInput,
  YoutubePublicationScheduleRecord,
  YoutubeUploadAttemptRecord,
  YoutubeUploadEventRecord,
  YoutubeUploadJobRecord
} from '@autotube/shared';
import type { z } from 'zod';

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
  getLatestWorkerDispatchAt(): Promise<string | null>;
  hasActiveWorkerLease(nowIso?: string): Promise<boolean>;
  estimateMonthlyWorkerMinutesSince(sinceIso: string): Promise<number>;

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

  createChannelMemory(
    channelId: string,
    input: z.output<typeof CreateChannelMemorySchema>
  ): Promise<ChannelMemoryRecord>;
  listChannelMemory(
    channelId: string,
    filters?: { category?: MemoryCategory; confirmationStatus?: MemoryConfirmationStatus }
  ): Promise<ChannelMemoryRecord[]>;
  getChannelMemoryById(channelId: string, memoryId: string): Promise<ChannelMemoryRecord | null>;
  correctChannelMemory(
    channelId: string,
    memoryId: string,
    input: {
      content?: Record<string, unknown>;
      confirmationStatus?: MemoryConfirmationStatus;
      confidence?: number;
      reason: string;
    }
  ): Promise<ChannelMemoryRecord | null>;
  deleteChannelMemory(channelId: string, memoryId: string): Promise<boolean>;

  createTopicIdea(input: {
    channelId: string;
    topic: string;
    normalizedTopic: string;
    status: TopicIdeaStatus;
    notes: string | null;
    duplicateOverride: boolean;
    overrideReason: string | null;
    relevanceScore?: number;
  }): Promise<TopicIdeaRecord>;
  listTopicIdeas(channelId: string, statusFilter?: TopicIdeaStatus): Promise<TopicIdeaRecord[]>;
  deleteTopicIdea(channelId: string, ideaId: string): Promise<boolean>;

  upsertSkill(input: {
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
  }): Promise<SkillRecord>;
  listSkills(): Promise<SkillRecord[]>;
  getSkillById(skillId: string): Promise<SkillRecord | null>;
  setSkillActive(skillId: string, active: boolean, reason: string): Promise<SkillRecord | null>;
  deleteSkill(skillId: string): Promise<boolean>;
  recordSkillExecution(input: {
    skillId: string;
    channelId: string | null;
    providerId: string;
    status: SkillExecutionRecord['status'];
    inputPayload: Record<string, unknown>;
    outputPayload: Record<string, unknown>;
    errorMessage?: string | null;
  }): Promise<SkillExecutionRecord>;
  listSkillExecutions(skillId?: string, limit?: number): Promise<SkillExecutionRecord[]>;

  // Phase 4: AI Provider Governance
  getAiProviderState(providerId: string): Promise<AiProviderStateRecord | null>;
  listAiProviderStates(): Promise<AiProviderStateRecord[]>;
  recordAiProviderOutcome(input: {
    providerId: string;
    succeeded: boolean;
    errorCode?: string | null;
    blockProvider?: boolean;
    blockedReason?: string | null;
  }): Promise<AiProviderStateRecord>;
  clearAiProviderBlock(providerId: string): Promise<AiProviderStateRecord | null>;
  recordAiUsage(input: {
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
  }): Promise<AiUsageRecord>;
  listAiUsage(limit?: number): Promise<AiUsageRecord[]>;
  getAiUsageTotalsSince(
    sinceIso: string,
    providerId?: string
  ): Promise<{ requests: number; tokens: number }>;

  // Phase 4: Research Engine
  createResearchSession(input: {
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
  }): Promise<ResearchSessionRecord>;
  listResearchSessions(channelId: string, limit?: number): Promise<ResearchSessionRecord[]>;
  getResearchSessionById(channelId: string, sessionId: string): Promise<ResearchSessionRecord | null>;

  // Phase 4: Content Candidates
  createContentCandidate(input: {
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
  }): Promise<ContentCandidateRecord>;
  listContentCandidates(
    channelId: string,
    statusFilter?: ContentCandidateStatus
  ): Promise<ContentCandidateRecord[]>;
  getContentCandidateById(channelId: string, candidateId: string): Promise<ContentCandidateRecord | null>;
  updateContentCandidate(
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
  ): Promise<ContentCandidateRecord | null>;

  // Phase 4: Projects, Scripts, Storyboards, Claims & Generation History
  createVideoProject(input: {
    channelId: string;
    ideaId?: string | null;
    title: string;
    durationSec: number;
    format: VideoFormat;
    status?: string;
  }): Promise<VideoProjectRecord>;
  listVideoProjects(channelId: string): Promise<VideoProjectRecord[]>;
  getVideoProjectById(userId: string, projectId: string): Promise<VideoProjectRecord | null>;
  updateVideoProjectStatus(projectId: string, status: string): Promise<void>;

  createScriptVersion(input: {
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
  }): Promise<ScriptVersionRecord>;
  listScriptVersions(projectId: string): Promise<ScriptVersionRecord[]>;
  getScriptVersionById(projectId: string, versionId: string): Promise<ScriptVersionRecord | null>;
  approveScriptVersion(projectId: string, versionId: string): Promise<ScriptVersionRecord | null>;

  createStoryboard(input: {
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
  }): Promise<StoryboardRecord>;
  listStoryboards(projectId: string): Promise<StoryboardRecord[]>;

  replaceClaimVerifications(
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
  ): Promise<ClaimVerificationRecord[]>;
  listClaimVerifications(projectId: string, scriptVersionId?: string): Promise<ClaimVerificationRecord[]>;
  updateClaimVerification(
    projectId: string,
    claimId: string,
    updates: { status: ClaimVerificationStatus; resolutionNote: string }
  ): Promise<ClaimVerificationRecord | null>;

  recordGenerationHistory(input: {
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
  }): Promise<GenerationHistoryRecord>;
  listGenerationHistory(channelId: string, projectId?: string, limit?: number): Promise<GenerationHistoryRecord[]>;

  // Phase 5A: Voice, Visual Assets, Subtitles & Media Jobs
  getActiveStorageObjectCount(provider?: string): Promise<number>;
  createMediaAsset(input: {
    userId: string;
    channelId: string;
    projectId: string;
    scriptVersionId?: string | null;
    storyboardId?: string | null;
    sceneId: string;
    mediaType: MediaAssetType;
    assetRole: string;
    title: string;
    storageProvider: string;
    objectKey: string;
    storageObjectId?: string | null;
    mimeType: string;
    fileExtension: string;
    sizeBytes: number;
    checksumSha256: string;
    origin: MediaAssetOrigin;
    providerId: string;
    sourceUrl?: string | null;
    license: string;
    retrievedAt?: string | null;
    language?: string | null;
    voiceIdentity?: string | null;
    durationMs?: number | null;
    sampleRateHz?: number | null;
    channels?: number | null;
    normalizationMeta?: AudioNormalizationMetadata | null;
    width?: number | null;
    height?: number | null;
    subtitleFormat?: SubtitleFormat | null;
    encoding?: string | null;
    cueCount?: number | null;
    validationStatus: 'pending' | 'valid' | 'invalid';
    validationReport?: MediaValidationReport | null;
    status: 'ready' | 'pending' | 'invalid' | 'deleted';
    metadata?: Record<string, unknown>;
    expiresAt?: string | null;
  }): Promise<MediaAssetRecord>;
  listMediaAssets(
    userId: string,
    filters?: { projectId?: string; channelId?: string; mediaType?: MediaAssetType }
  ): Promise<MediaAssetRecord[]>;
  getMediaAssetById(userId: string, assetId: string): Promise<MediaAssetRecord | null>;
  updateMediaAsset(
    userId: string,
    assetId: string,
    updates: {
      title?: string;
      sizeBytes?: number;
      checksumSha256?: string;
      mimeType?: string;
      fileExtension?: string;
      language?: string | null;
      durationMs?: number | null;
      subtitleFormat?: SubtitleFormat | null;
      encoding?: string | null;
      cueCount?: number | null;
      validationStatus?: 'pending' | 'valid' | 'invalid';
      validationReport?: MediaValidationReport | null;
      status?: 'ready' | 'pending' | 'invalid' | 'deleted';
      metadata?: Record<string, unknown>;
    }
  ): Promise<MediaAssetRecord | null>;
  markMediaAssetDeleted(userId: string, assetId: string, deletedAtIso: string): Promise<boolean>;

  createMediaJob(input: {
    userId: string;
    channelId: string;
    projectId: string;
    scriptVersionId?: string | null;
    storyboardId?: string | null;
    sceneId: string;
    taskId?: string | null;
    jobType: MediaJobType;
    state: MediaJobState;
    idempotencyKey: string;
    providerId: string;
    requestedFormat: string;
    requestedLanguage?: string | null;
    inputPayload?: Record<string, unknown>;
    maxRetries?: number;
    timeoutSec?: number;
    errorCode?: string | null;
    errorMessage?: string | null;
    stateHistory?: MediaJobStateHistoryEntry[];
  }): Promise<{ job: MediaJobRecord; created: boolean }>;
  listMediaJobs(
    userId: string,
    filters?: { projectId?: string; state?: MediaJobState }
  ): Promise<MediaJobRecord[]>;
  getMediaJobById(userId: string, jobId: string): Promise<MediaJobRecord | null>;
  getMediaJobByIdInternal(jobId: string): Promise<MediaJobRecord | null>;
  transitionMediaJob(
    userId: string,
    jobId: string,
    nextState: MediaJobState,
    options: {
      actor: string;
      note?: string;
      outputAssetId?: string | null;
      errorCode?: string | null;
      errorMessage?: string | null;
      incrementRetry?: boolean;
      verificationReport?: Record<string, unknown> | null;
    }
  ): Promise<MediaJobRecord | null>;
  reclaimExpiredMediaJobLeases(): Promise<number>;
  claimNextQueuedMediaJob(workerId: string, leaseSeconds: number): Promise<MediaJobRecord | null>;
  renewMediaJobLease(
    jobId: string,
    workerId: string,
    leaseSeconds: number,
    progressNote?: string
  ): Promise<
    | { status: 'updated'; job: MediaJobRecord }
    | { status: 'not_found' }
    | { status: 'lease_ownership_mismatch'; currentOwner: string | null }
    | { status: 'invalid_state'; currentState: MediaJobState }
  >;
  completeLeasedMediaJob(
    jobId: string,
    workerId: string,
    targetState: 'READY' | 'FAILED' | 'BLOCKED',
    options: {
      outputAssetId?: string | null;
      retryable: boolean;
      errorCode?: string | null;
      errorMessage?: string | null;
      verificationReport: Record<string, unknown>;
    }
  ): Promise<
    | { status: 'updated'; job: MediaJobRecord }
    | { status: 'not_found' }
    | { status: 'lease_ownership_mismatch'; currentOwner: string | null }
    | { status: 'invalid_state'; currentState: MediaJobState }
    | { status: 'missing_valid_output' }
  >;

  recordMediaGenerationHistory(input: {
    userId: string;
    channelId: string;
    projectId: string;
    mediaJobId?: string | null;
    mediaAssetId?: string | null;
    operation: string;
    providerId: string;
    origin: MediaAssetOrigin;
    status: string;
    details?: Record<string, unknown>;
    errorCode?: string | null;
    errorMessage?: string | null;
  }): Promise<MediaGenerationHistoryRecord>;
  listMediaGenerationHistory(
    userId: string,
    filters?: { channelId?: string; projectId?: string; limit?: number }
  ): Promise<MediaGenerationHistoryRecord[]>;

  // Phase 6: Cloud FFmpeg Video Render Jobs & QA Verification
  countQueuedRenderJobs(): Promise<number>;
  countActiveRenderJobs(userId: string): Promise<number>;
  createRenderJob(input: {
    userId: string;
    channelId: string;
    projectId: string;
    taskId?: string | null;
    idempotencyKey: string;
    state: MediaJobState;
    profile: RenderProfileName;
    format: RenderFormat;
    outputOrigin: RenderOutputOrigin;
    manifest: RenderManifest;
    inputAssetIds: string[];
    maxRetries?: number;
    errorCode?: string | null;
    errorMessage?: string | null;
    stageLabel?: string;
  }): Promise<{ job: RenderJobRecord; created: boolean }>;
  listRenderJobs(
    userId: string,
    filters?: { projectId?: string; state?: MediaJobState }
  ): Promise<RenderJobRecord[]>;
  getRenderJobById(userId: string, jobId: string): Promise<RenderJobRecord | null>;
  getRenderJobByIdInternal(jobId: string): Promise<RenderJobRecord | null>;
  transitionRenderJob(
    userId: string,
    jobId: string,
    nextState: MediaJobState,
    options: {
      actor: string;
      note?: string;
      stageLabel?: string;
      errorCode?: string | null;
      errorMessage?: string | null;
      incrementRetry?: boolean;
    }
  ): Promise<RenderJobRecord | null>;
  reclaimExpiredRenderJobLeases(nowIso?: string): Promise<RenderJobRecord[]>;
  claimNextQueuedRenderJob(workerId: string, leaseSeconds: number): Promise<RenderJobRecord | null>;
  renewRenderJobLease(
    jobId: string,
    workerId: string,
    leaseSeconds: number,
    stageLabel?: string
  ): Promise<
    | { status: 'updated'; job: RenderJobRecord }
    | { status: 'not_found' }
    | { status: 'lease_ownership_mismatch'; currentOwner: string | null }
    | { status: 'lease_expired'; expiredAt: string }
    | { status: 'invalid_state'; currentState: MediaJobState }
  >;
  completeLeasedRenderJob(
    jobId: string,
    workerId: string,
    targetState: 'READY' | 'FAILED' | 'BLOCKED',
    options: {
      retryable: boolean;
      outputAssetId?: string | null;
      previewAssetId?: string | null;
      thumbnailAssetId?: string | null;
      subtitleSidecarAssetId?: string | null;
      outputChecksumSha256?: string | null;
      ffprobeReport?: FfprobeQaReport | null;
      resourceUsage?: RenderResourceUsage | null;
      errorCode?: string | null;
      errorMessage?: string | null;
      stageLabel?: string;
    }
  ): Promise<
    | { status: 'updated'; job: RenderJobRecord }
    | { status: 'not_found' }
    | { status: 'lease_ownership_mismatch'; currentOwner: string | null }
    | { status: 'lease_expired'; expiredAt: string }
    | { status: 'invalid_state'; currentState: MediaJobState }
    | { status: 'qa_validation_required'; reason: string }
  >;

  getTaskEvents(taskId: string): Promise<TaskEventRecord[]>;
  getOverviewForUser(userId: string): Promise<DashboardOverviewResponse>;

  // Phase 7: YouTube Upload, Publication Scheduling & Autopilot Policies
  getAutopilotPolicy(userId: string, channelId: string): Promise<AutopilotPolicy | null>;
  saveAutopilotPolicy(userId: string, channelId: string, policy: AutopilotPolicy): Promise<AutopilotPolicy | null>;
  getYoutubeQuotaBreakdown(sinceIso: string): Promise<{
    generalUnitsUsed: number;
    uploadCallsToday: number;
    failedUploadAttemptsToday: number;
  }>;
  countChannelUploadsSince(channelId: string, sinceIso: string): Promise<number>;
  countQueuedUploadJobs(): Promise<number>;
  createYoutubeUploadJob(input: {
    userId: string;
    channelId: string;
    verifiedYoutubeChannelId: string | null;
    projectId: string;
    renderJobId: string;
    outputAssetId: string;
    thumbnailAssetId: string | null;
    taskId?: string | null;
    idempotencyKey: string;
    state: UploadJobState;
    publishingMode: 'approval' | 'autopilot';
    metadata: YoutubeMetadataInput;
    totalBytes: number;
    chunkSizeBytes: number;
    approvedByUserId?: string | null;
    approvedAt?: string | null;
    errorCode?: string | null;
    errorMessage?: string | null;
    note?: string;
  }): Promise<{ job: YoutubeUploadJobRecord; created: boolean }>;
  listYoutubeUploadJobs(
    userId: string,
    filters?: { channelId?: string; projectId?: string; state?: UploadJobState }
  ): Promise<YoutubeUploadJobRecord[]>;
  getYoutubeUploadJobById(userId: string, jobId: string): Promise<YoutubeUploadJobRecord | null>;
  getYoutubeUploadJobByIdInternal(jobId: string): Promise<YoutubeUploadJobRecord | null>;
  getYoutubeUploadJobEncryptedSession(jobId: string): Promise<string | null>;
  updateYoutubeUploadMetadata(
    userId: string,
    jobId: string,
    metadata: YoutubeMetadataInput
  ): Promise<YoutubeUploadJobRecord | null>;
  approveYoutubeUploadJob(
    userId: string,
    jobId: string,
    approvedAtIso: string
  ): Promise<{ job: YoutubeUploadJobRecord; approvalToken: string } | null>;
  verifyAndConsumeYoutubeUploadApprovalToken(
    userId: string,
    jobId: string,
    options: { approvalToken?: string; consume: boolean }
  ): Promise<{ status: 'ok' | 'invalid_token' | 'replayed' | 'missing' }>;
  transitionYoutubeUploadJob(
    jobId: string,
    nextState: UploadJobState,
    options: {
      actor: string;
      note?: string;
      details?: Record<string, unknown>;
      youtubeVideoId?: string | null;
      resumableSessionEncrypted?: string | null;
      bytesUploaded?: number;
      totalBytes?: number;
      chunkSizeBytes?: number;
      verificationEvidence?: Record<string, unknown> | null;
      workerId?: string | null;
      leaseExpiresAt?: string | null;
      incrementRetry?: boolean;
      errorCode?: string | null;
      errorMessage?: string | null;
      paused?: boolean;
      isLiveYoutubeVerified?: boolean;
    }
  ): Promise<YoutubeUploadJobRecord | null>;
  claimNextQueuedUploadJob(workerId: string, leaseSeconds: number): Promise<YoutubeUploadJobRecord | null>;
  reclaimExpiredUploadJobLeases(nowIso?: string): Promise<YoutubeUploadJobRecord[]>;
  recordYoutubeUploadAttempt(input: {
    uploadJobId: string;
    attemptNumber: number;
    workerId?: string | null;
    totalBytes: number;
  }): Promise<YoutubeUploadAttemptRecord>;
  finishYoutubeUploadAttempt(
    attemptId: string,
    input: {
      bytesTransferred: number;
      httpStatus: number | null;
      status: 'interrupted' | 'completed' | 'failed';
      errorCode?: string | null;
      errorMessage?: string | null;
    }
  ): Promise<void>;
  listYoutubeUploadAttempts(uploadJobId: string): Promise<YoutubeUploadAttemptRecord[]>;
  listYoutubeUploadEvents(uploadJobId: string): Promise<YoutubeUploadEventRecord[]>;
  upsertYoutubePublicationSchedule(input: {
    userId: string;
    channelId: string;
    uploadJobId: string;
    verifiedYoutubeChannelId: string | null;
    youtubeVideoId: string | null;
    scheduledDate: string;
    scheduledTime: string;
    timezone: string;
    scheduledUtcAt: string;
    publicationState: PublicationScheduleState;
    retryCount?: number;
    lastCheckedAt?: string | null;
    verificationNotes?: string | null;
  }): Promise<YoutubePublicationScheduleRecord>;
  listYoutubePublicationSchedules(
    userId: string,
    filters?: { channelId?: string }
  ): Promise<YoutubePublicationScheduleRecord[]>;
  getYoutubePublicationScheduleByUploadJob(uploadJobId: string): Promise<YoutubePublicationScheduleRecord | null>;

  // Phase 7.1: Compliance, Consent & Owner Data Retention / Deletion
  getUserConsentRecord(userId: string, channelId?: string | null): Promise<UserConsentRecord | null>;
  upsertUserConsentRecord(
    userId: string,
    input: ConsentAcceptanceInput & { policyVersion: string }
  ): Promise<UserConsentRecord>;
  revokeUserConsentRecord(userId: string, channelId?: string | null): Promise<void>;
  getPrivacyInventory(userId: string): Promise<PrivacyInventorySummary>;
  deleteOwnerData(
    userId: string,
    input: { categories: DataDeletionCategory[]; channelId?: string }
  ): Promise<{
    counts: Record<string, number>;
    deletedObjectKeys: string[];
    preservedAuditEventsCount: number;
  }>;

  // Phase 8: Analytics Intelligence Engine
  createOrGetAnalyticsSyncJob(input: {
    userId: string;
    channelId: string;
    idempotencyKey: string;
    syncMode: 'manual' | 'scheduled' | 'incremental';
    state: AnalyticsSyncState;
    startDate: string;
    endDate: string;
    sourceApi: string;
    metricsRequested: string[];
  }): Promise<{ job: AnalyticsSyncJobRecord; created: boolean }>;
  finishAnalyticsSyncJob(
    jobId: string,
    input: {
      state: AnalyticsSyncState;
      rowsSynced: number;
      quotaUnitsUsed: number;
      errorCode?: string | null;
      errorMessage?: string | null;
      incrementRetry?: boolean;
    }
  ): Promise<AnalyticsSyncJobRecord | null>;
  listAnalyticsSyncJobs(userId: string, channelId: string, limit?: number): Promise<AnalyticsSyncJobRecord[]>;
  upsertChannelAnalyticsSnapshot(input: {
    userId: string;
    channelId: string;
    periodStart: string;
    periodEnd: string;
    sourceApi: string;
    views: number | null;
    estimatedMinutesWatched: number | null;
    averageViewDurationSec: number | null;
    subscribersGained: number | null;
    subscribersLost: number | null;
    likes: number | null;
    comments: number | null;
    shares: number | null;
    impressions: number | null;
    impressionCtr: number | null;
    verificationStatus: AnalyticsVerificationStatus;
    dataFreshness: AnalyticsDataFreshness;
    rawMetadata?: Record<string, unknown>;
  }): Promise<ChannelAnalyticsSnapshotRecord>;
  listChannelAnalyticsSnapshots(userId: string, channelId: string, limit?: number): Promise<ChannelAnalyticsSnapshotRecord[]>;
  upsertVideoAnalytics(input: {
    userId: string;
    channelId: string;
    youtubeVideoId: string;
    title: string;
    publishedAt: string | null;
    periodStart: string;
    periodEnd: string;
    sourceApi: string;
    views: number | null;
    estimatedMinutesWatched: number | null;
    averageViewDurationSec: number | null;
    audienceWatchRatioAvg: number | null;
    impressions: number | null;
    impressionCtr: number | null;
    subscribersGained: number | null;
    likes: number | null;
    comments: number | null;
    shares: number | null;
    topicTag: string | null;
    language: string | null;
    format: string | null;
    verificationStatus: AnalyticsVerificationStatus;
    dataFreshness: AnalyticsDataFreshness;
    retentionCurve: RetentionPoint[];
  }): Promise<VideoAnalyticsRecord>;
  listVideoAnalytics(userId: string, channelId: string): Promise<VideoAnalyticsRecord[]>;
  upsertAnalyticsMetricHistory(input: {
    userId: string;
    channelId: string;
    youtubeVideoId?: string | null;
    metricName: string;
    metricValue: number | null;
    reportingPeriodStart: string;
    reportingPeriodEnd: string;
    sourceApi: string;
    verificationStatus: AnalyticsVerificationStatus;
    dataFreshness: AnalyticsDataFreshness;
  }): Promise<void>;
  listAnalyticsMetricHistory(userId: string, channelId: string, limit?: number): Promise<AnalyticsMetricHistoryRecord[]>;
  createAnalyticsInsight(input: {
    userId: string;
    channelId: string;
    insightType: AnalyticsInsightRecord['insightType'];
    title: string;
    summary: string;
    evidence: Record<string, unknown>;
    sampleSize: number;
    confidenceLabel: AnalyticsInsightRecord['confidenceLabel'];
    isDeterministic: boolean;
    suggestedTopic: string | null;
    correlationWarning: string;
  }): Promise<AnalyticsInsightRecord>;
  listAnalyticsInsights(userId: string, channelId: string): Promise<AnalyticsInsightRecord[]>;
  updateAnalyticsInsightStatus(
    userId: string,
    channelId: string,
    insightId: string,
    status: 'confirmed' | 'dismissed'
  ): Promise<AnalyticsInsightRecord | null>;
  createAnalyticsReport(input: {
    userId: string;
    channelId: string;
    reportType: string;
    periodStart: string;
    periodEnd: string;
    summary: Record<string, unknown>;
    isDeterministic: boolean;
    sourceNote: string;
  }): Promise<AnalyticsReportRecord>;
  listAnalyticsReports(userId: string, channelId: string, limit?: number): Promise<AnalyticsReportRecord[]>;

  // Phase 8: Credential Vault, Health & Provider Selection
  listIntegrationCredentials(userId: string): Promise<StoredCredentialSummary[]>;
  getIntegrationCredentialSummary(userId: string, integrationId: string): Promise<StoredCredentialSummary | null>;
  getIntegrationCredentialWithSecret(
    userId: string,
    integrationId: string
  ): Promise<{ summary: StoredCredentialSummary; encryptedPayload: string } | null>;
  upsertIntegrationCredential(input: {
    userId: string;
    integrationId: string;
    category: IntegrationCategory;
    providerName: string;
    secretKind: IntegrationSecretKind;
    maskedIdentifier: string;
    lastFour: string | null;
    encryptedPayload: string;
    keyVersion: string;
    expectedVersionNumber?: number;
    expiresAt: string | null;
    rotationReminderAt: string | null;
    healthState: IntegrationConnectionState;
    pricingClassification: IntegrationPricingClassification;
    ownerAuthorized: boolean;
    actor: string;
    action: string;
    note?: string;
  }): Promise<{ status: 'saved'; credential: StoredCredentialSummary } | { status: 'version_conflict'; currentVersion: number }>;
  updateIntegrationCredentialHealth(input: {
    userId: string;
    integrationId: string;
    healthState: IntegrationConnectionState;
    quotaState?: string;
    errorCategory?: string | null;
    errorMessage?: string | null;
    markVerified?: boolean;
    markSuccessOp?: boolean;
    markFailure?: boolean;
    latencyMs?: number | null;
    actor: string;
    note?: string;
  }): Promise<StoredCredentialSummary | null>;
  deleteIntegrationCredential(userId: string, integrationId: string, actor: string, action?: 'deleted' | 'disconnected'): Promise<boolean>;
  listCredentialHistory(userId: string, limit?: number): Promise<CredentialHistoryRecord[]>;
  getProviderSelectionPolicy(userId: string, featureKey: string): Promise<ProviderSelectionPolicyRecord | null>;
  listProviderSelectionPolicies(userId: string): Promise<ProviderSelectionPolicyRecord[]>;
  upsertProviderSelectionPolicy(
    userId: string,
    featureKey: string,
    input: ProviderSelectionPolicyInput & { activeProviderId?: string | null }
  ): Promise<ProviderSelectionPolicyRecord>;
  recordProviderSwitchEvent(input: {
    userId: string;
    featureKey: string;
    previousProviderId: string | null;
    newProviderId: string | null;
    reason: string;
    costClassification: IntegrationPricingClassification;
    authorizationDecision: string;
    result: string;
  }): Promise<ProviderSwitchEventRecord>;
  listProviderSwitchEvents(userId: string, limit?: number): Promise<ProviderSwitchEventRecord[]>;

  // Phase 9: AutoTube Shield Advanced Security, Emergency Mode & Auditing
  getEmergencySecurityState(): Promise<SecurityEmergencyStateRecord>;
  saveEmergencySecurityState(state: Omit<SecurityEmergencyStateRecord, 'updatedAt'>): Promise<SecurityEmergencyStateRecord>;
  pauseAllAutopilotForUser(userId: string, reason: string): Promise<number>;
  getNetworkProtectionPolicy(): Promise<NetworkProtectionPolicyRecord>;
  saveNetworkProtectionPolicy(input: NetworkProtectionPolicyInput): Promise<NetworkProtectionPolicyRecord>;
  recordCredentialAccessAudit(input: {
    userId: string;
    credentialId: string;
    requestingService: string;
    accessPurpose: string;
    authorizationDecision: 'allow' | 'deny';
    result: 'succeeded' | 'denied' | 'failed';
    correlationId?: string | null;
  }): Promise<CredentialAccessAuditRecord>;
  listCredentialAccessAudits(userId: string, limit?: number): Promise<CredentialAccessAuditRecord[]>;
  listUserSessions(userId: string, currentTokenHash?: string): Promise<ActiveSessionSummary[]>;
  revokeSessionById(userId: string, sessionId: string, revokedAtIso: string): Promise<boolean>;
  revokeOtherSessions(userId: string, keepTokenHash: string, revokedAtIso: string): Promise<number>;
  upsertSecurityThreatAlert(input: {
    ruleId: string;
    category: string;
    severity: ThreatSeverity;
    title: string;
    summary: string;
    occurrenceCount: number;
    actor?: string | null;
    targetResource?: string | null;
    evidence: Record<string, unknown>;
  }): Promise<SecurityThreatAlertRecord>;
  listSecurityThreatAlerts(limit?: number): Promise<SecurityThreatAlertRecord[]>;
  updateSecurityThreatAlertStatus(
    alertId: string,
    status: 'open' | 'acknowledged' | 'resolved'
  ): Promise<SecurityThreatAlertRecord | null>;
}
