import crypto from 'node:crypto';
import {
  resolveOutputOrigin,
  type AiProviderStateRecord,
  AiUsageRecord,
  type AudioNormalizationMetadata,
  ChannelBranding,
  ChannelConfigInput,
  ChannelMemoryRecord,
  ChannelRecord,
  ClaimVerificationRecord,
  ClaimVerificationStatus,
  ConnectionStatus,
  ContentCandidateRecord,
  ContentCandidateStatus,
  type FfprobeQaReport,
  GenerationHistoryRecord,
  type MediaAssetOrigin,
  type MediaAssetRecord,
  type MediaAssetType,
  type MediaGenerationHistoryRecord,
  type MediaJobRecord,
  type MediaJobState,
  type MediaJobStateHistoryEntry,
  type MediaJobType,
  type MediaValidationReport,
  MemoryCategory,
  MemoryConfirmationStatus,
  MemoryCorrectionEntry,
  ProfileSource,
  type PublicationScheduleState,
  PublishingMode,
  RefreshTokenStatus,
  type RenderFormat,
  type RenderJobRecord,
  type RenderManifest,
  type RenderOutputOrigin,
  type RenderProfileName,
  type RenderResourceUsage,
  ResearchSessionRecord,
  ResearchSourceRecord,
  ResearchSourceType,
  ScriptSection,
  ScriptVersionRecord,
  SecurityEventRecord,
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
  StoryboardRecord,
  StoryboardScene,
  type SubtitleFormat,
  TaskEventRecord,
  TaskRecord,
  TaskState,
  TopicIdeaRecord,
  TopicIdeaStatus,
  type UploadJobState,
  type UserConsentRecord,
  UserSummary,
  VideoFormat,
  VideoProjectRecord,
  WorkerHeartbeatRecord,
  type YoutubeMetadataInput,
  type YoutubePrivacyStatus,
  type YoutubePublicationScheduleRecord,
  type YoutubeUploadAttemptRecord,
  type YoutubeUploadEventRecord,
  type YoutubeUploadJobRecord
} from '@autotube/shared';
import type { StorageObjectRecord } from './types.js';

export function parseJsonColumn<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) {
    return fallback;
  }
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  return raw as T;
}

export function toIsoString(value: unknown): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  return String(value);
}

export interface ChannelStoredConfig {
  mainTopics: string[];
  subtopics: string[];
  targetAudience: string;
  audienceLevel: string;
  secondaryLanguages: string[];
  videoFormats: VideoFormat[];
  preferredDurationSec: number;
  narrationStyle: string;
  storytellingStructure: string;
  voicePreference: string;
  visualStyle: string;
  branding: ChannelBranding;
  publishingFrequency: string;
  preferredTimes: string[];
  contentRestrictions: string[];
  topicsToAvoid: string[];
}

export function buildChannelConfigPayload(input: ChannelConfigInput): ChannelStoredConfig {
  return {
    mainTopics: input.mainTopics,
    subtopics: input.subtopics,
    targetAudience: input.targetAudience,
    audienceLevel: input.audienceLevel,
    secondaryLanguages: input.secondaryLanguages,
    videoFormats: input.videoFormats,
    preferredDurationSec: input.preferredDurationSec,
    narrationStyle: input.narrationStyle,
    storytellingStructure: input.storytellingStructure,
    voicePreference: input.voicePreference,
    visualStyle: input.visualStyle,
    branding: input.branding,
    publishingFrequency: input.publishingFrequency,
    preferredTimes: input.preferredTimes,
    contentRestrictions: input.contentRestrictions,
    topicsToAvoid: input.topicsToAvoid
  };
}

export function mergeChannelConfigInput(
  existing: ChannelRecord,
  input: Partial<ChannelConfigInput>
): ChannelConfigInput {
  return {
    channelName: input.channelName ?? existing.channelName,
    channelUrl: input.channelUrl !== undefined ? input.channelUrl : existing.channelUrl ?? '',
    niche: input.niche ?? existing.niche,
    mainTopics: input.mainTopics ?? existing.mainTopics,
    subtopics: input.subtopics ?? existing.subtopics,
    targetAudience: input.targetAudience ?? existing.targetAudience,
    audienceLevel: (input.audienceLevel ?? existing.audienceLevel) as ChannelConfigInput['audienceLevel'],
    language: input.language ?? existing.language,
    secondaryLanguages: input.secondaryLanguages ?? existing.secondaryLanguages,
    videoFormats: input.videoFormats ?? existing.videoFormats,
    preferredDurationSec: input.preferredDurationSec ?? existing.preferredDurationSec,
    narrationStyle: input.narrationStyle ?? existing.narrationStyle,
    storytellingStructure: input.storytellingStructure ?? existing.storytellingStructure,
    voicePreference: input.voicePreference ?? existing.voicePreference,
    visualStyle: input.visualStyle ?? existing.visualStyle,
    branding: input.branding ?? existing.branding,
    publishingFrequency: input.publishingFrequency ?? existing.publishingFrequency,
    preferredTimes: input.preferredTimes ?? existing.preferredTimes,
    contentRestrictions: input.contentRestrictions ?? existing.contentRestrictions,
    topicsToAvoid: input.topicsToAvoid ?? existing.topicsToAvoid,
    publishingMode: input.publishingMode ?? existing.publishingMode,
    profileSource:
      existing.connectionStatus === 'CONNECTED'
        ? 'verified_youtube'
        : input.profileSource === 'dev_fixture'
        ? 'dev_fixture'
        : input.profileSource === 'manual_profile'
        ? 'manual_profile'
        : existing.profileSource
  };
}

export function mapUserSummary(row: Record<string, unknown>): UserSummary {
  return {
    id: String(row.id),
    email: String(row.email),
    displayName: row.display_name ? String(row.display_name) : null,
    authProvider: String(row.auth_provider),
    createdAt: toIsoString(row.created_at)
  };
}

function normalizeConnectionStatus(raw: unknown): ConnectionStatus {
  const s = typeof raw === 'string' ? raw.toUpperCase() : 'DISCONNECTED';
  switch (s) {
    case 'AUTHORIZATION_PENDING':
    case 'PENDING_AUTHORIZATION':
      return 'AUTHORIZATION_PENDING';
    case 'CONNECTED':
      return 'CONNECTED';
    case 'TOKEN_REFRESH_REQUIRED':
      return 'TOKEN_REFRESH_REQUIRED';
    case 'REAUTHORIZATION_REQUIRED':
    case 'REVOKED':
      return 'REAUTHORIZATION_REQUIRED';
    case 'PERMISSION_DENIED':
      return 'PERMISSION_DENIED';
    case 'PROVIDER_UNAVAILABLE':
      return 'PROVIDER_UNAVAILABLE';
    case 'ERROR':
      return 'ERROR';
    case 'DISCONNECTED':
    default:
      return 'DISCONNECTED';
  }
}

export function mapChannelRow(row: Record<string, unknown>): ChannelRecord {
  const cfg = parseJsonColumn<Partial<ChannelStoredConfig>>(row.configuration_json, {});
  const connectionStatus = normalizeConnectionStatus(row.connection_status);
  const rawProfileSource = (row.profile_source as ProfileSource | undefined) ?? 'manual_profile';
  const profileSource: ProfileSource =
    connectionStatus === 'CONNECTED' && row.channel_id
      ? 'verified_youtube'
      : rawProfileSource === 'verified_youtube'
      ? 'manual_profile'
      : rawProfileSource;

  return {
    id: String(row.id),
    userId: String(row.user_id),
    channelId: row.channel_id ? String(row.channel_id) : null,
    channelName: String(row.channel_name),
    channelUrl: row.channel_url ? String(row.channel_url) : null,
    niche: String(row.niche),
    mainTopics: Array.isArray(cfg.mainTopics) ? cfg.mainTopics : [],
    subtopics: Array.isArray(cfg.subtopics) ? cfg.subtopics : [],
    targetAudience: cfg.targetAudience ?? 'General viewers',
    audienceLevel: cfg.audienceLevel ?? 'general',
    language: String(row.language),
    secondaryLanguages: Array.isArray(cfg.secondaryLanguages) ? cfg.secondaryLanguages : [],
    videoFormats: Array.isArray(cfg.videoFormats) && cfg.videoFormats.length > 0 ? cfg.videoFormats : ['16:9'],
    preferredDurationSec: typeof cfg.preferredDurationSec === 'number' ? cfg.preferredDurationSec : 480,
    narrationStyle: cfg.narrationStyle ?? 'Clear educational documentary',
    storytellingStructure:
      cfg.storytellingStructure ?? 'Hook -> Curiosity Gap -> Core Concept -> Real Example -> Takeaways',
    voicePreference: cfg.voicePreference ?? 'Natural neutral voice',
    visualStyle: cfg.visualStyle ?? 'Cinematic illustrations and clean diagrams',
    branding: {
      tagline: cfg.branding?.tagline ?? '',
      colorPalette: cfg.branding?.colorPalette ?? 'Dark slate with blue & violet accents',
      watermarkText: cfg.branding?.watermarkText ?? ''
    },
    publishingFrequency: cfg.publishingFrequency ?? '3 videos per week',
    preferredTimes: Array.isArray(cfg.preferredTimes) ? cfg.preferredTimes : ['18:00 IST'],
    contentRestrictions: Array.isArray(cfg.contentRestrictions) ? cfg.contentRestrictions : [],
    topicsToAvoid: Array.isArray(cfg.topicsToAvoid) ? cfg.topicsToAvoid : [],
    profileSource,
    connectionStatus,
    verifiedChannelTitle: row.verified_channel_title ? String(row.verified_channel_title) : null,
    verifiedChannelHandle: row.verified_channel_handle ? String(row.verified_channel_handle) : null,
    verifiedChannelThumbnailUrl: row.verified_channel_thumbnail_url
      ? String(row.verified_channel_thumbnail_url)
      : null,
    verifiedSubscriberCount:
      row.verified_subscriber_count !== null && row.verified_subscriber_count !== undefined
        ? Number(row.verified_subscriber_count)
        : null,
    grantedScopes: parseJsonColumn<string[]>(row.granted_scopes_json, []),
    accessTokenExpiresAt: row.access_token_expires_at ? toIsoString(row.access_token_expires_at) : null,
    refreshTokenStatus: (row.refresh_token_status as RefreshTokenStatus) ?? 'missing',
    lastVerifiedAt: row.last_verified_at ? toIsoString(row.last_verified_at) : null,
    revokedAt: row.revoked_at ? toIsoString(row.revoked_at) : null,
    oauthErrorMessage: row.oauth_error_message ? String(row.oauth_error_message) : null,
    publishingMode: (row.publishing_mode as PublishingMode) ?? 'approval',
    automationActive: Boolean(row.active),
    pausedReason: row.paused_reason ? String(row.paused_reason) : null,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at)
  };
}

export function mapTaskEventRow(row: Record<string, unknown>): TaskEventRecord {
  return {
    id: String(row.id),
    taskId: String(row.task_id),
    event: String(row.event),
    verificationEvidence: parseJsonColumn<Record<string, unknown>>(row.verification_evidence_json, {}),
    timestamp: toIsoString(row.timestamp)
  };
}

export function mapTaskRow(row: Record<string, unknown>, events?: TaskEventRecord[]): TaskRecord {
  const reqs = parseJsonColumn<{ requiresFfmpeg?: boolean; maxDurationSec?: number }>(row.resource_reqs_json, {});
  return {
    id: String(row.id),
    channelId: row.channel_id ? String(row.channel_id) : null,
    objective: String(row.objective),
    triggerSource: String(row.trigger_source),
    state: row.state as TaskState,
    idempotencyKey: String(row.idempotency_key),
    skillRefs: parseJsonColumn<string[]>(row.skill_refs_json, []),
    resourceReqs: {
      requiresFfmpeg: Boolean(reqs.requiresFfmpeg),
      maxDurationSec: typeof reqs.maxDurationSec === 'number' ? reqs.maxDurationSec : 120
    },
    permissionState: String(row.permission_state),
    leasedByWorkerId: row.leased_by_worker_id ? String(row.leased_by_worker_id) : null,
    leaseExpiresAt: row.lease_expires_at ? toIsoString(row.lease_expires_at) : null,
    heartbeatAt: row.heartbeat_at ? toIsoString(row.heartbeat_at) : null,
    timeoutSec: row.timeout_sec !== undefined ? Number(row.timeout_sec) : 1800,
    retryCount: Number(row.retry_count ?? 0),
    maxRetries: Number(row.max_retries ?? 3),
    verificationMethod: String(row.verification_method ?? 'worker_evidence'),
    resultEvidence: row.result_evidence_json
      ? parseJsonColumn<Record<string, unknown>>(row.result_evidence_json, {})
      : null,
    errorInfo: row.error_info ? String(row.error_info) : null,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
    ...(events ? { events } : {})
  };
}

export function mapWorkerRow(row: Record<string, unknown>): WorkerHeartbeatRecord {
  return {
    workerId: String(row.worker_id),
    environment: String(row.environment),
    ffmpegVersion: row.ffmpeg_version ? String(row.ffmpeg_version) : null,
    capabilities: parseJsonColumn<string[]>(row.capabilities_json, []),
    status: String(row.status),
    lastSeenAt: toIsoString(row.last_seen_at),
    startedAt: toIsoString(row.started_at)
  };
}

export function mapSecurityEventRow(row: Record<string, unknown>): SecurityEventRecord {
  return {
    id: String(row.id),
    eventType: String(row.event_type),
    severity: (row.severity as SecurityEventRecord['severity']) ?? 'info',
    source: String(row.source),
    ipAddress: row.ip_address ? String(row.ip_address) : null,
    details: parseJsonColumn<Record<string, unknown>>(row.details_json, {}),
    timestamp: toIsoString(row.timestamp)
  };
}

export function mapStorageObjectRow(row: Record<string, unknown>): StorageObjectRecord {
  return {
    id: String(row.id),
    taskId: row.task_id ? String(row.task_id) : null,
    projectId: row.project_id ? String(row.project_id) : null,
    category: row.category as StorageAssetCategory,
    provider: String(row.provider),
    objectKey: String(row.object_key),
    sizeBytes: Number(row.size_bytes),
    mimeType: String(row.mime_type),
    checksumSha256: String(row.checksum_sha256),
    expiresAt: row.expires_at ? toIsoString(row.expires_at) : null,
    deletedAt: row.deleted_at ? toIsoString(row.deleted_at) : null,
    createdAt: toIsoString(row.created_at)
  };
}

export function mapChannelMemoryRow(row: Record<string, unknown>): ChannelMemoryRecord {
  return {
    id: String(row.id),
    channelId: String(row.channel_id),
    category: row.memory_type as MemoryCategory,
    content: parseJsonColumn<Record<string, unknown>>(row.content_json, {}),
    source: String(row.source),
    confidence: Number(row.confidence ?? 0.5),
    confirmationStatus: (row.confirmation_status as MemoryConfirmationStatus) ?? 'unverified',
    relatedProjectId: row.related_project_id ? String(row.related_project_id) : null,
    relatedVideoId: row.related_video_id ? String(row.related_video_id) : null,
    correctionHistory: parseJsonColumn<MemoryCorrectionEntry[]>(row.correction_history_json, []),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at)
  };
}

export function mapTopicIdeaRow(row: Record<string, unknown>): TopicIdeaRecord {
  const research = parseJsonColumn<{ notes?: string }>(row.research_json, {});
  return {
    id: String(row.id),
    channelId: String(row.channel_id),
    topic: String(row.topic),
    normalizedTopic: row.normalized_topic ? String(row.normalized_topic) : String(row.topic).toLowerCase(),
    status: (row.status as TopicIdeaStatus) ?? 'candidate',
    notes: typeof research.notes === 'string' ? research.notes : null,
    duplicateOverride: Boolean(row.duplicate_override),
    overrideReason: row.override_reason ? String(row.override_reason) : null,
    relevanceScore: Number(row.relevance_score ?? 0),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at)
  };
}

export function mapSkillRow(row: Record<string, unknown>): SkillRecord {
  const manifest = parseJsonColumn<SkillManifestData>(row.manifest_json, {
    format: 'SKILL.md',
    skillPath: 'SKILL.md',
    instructions: '',
    declaredTools: [],
    rawFrontmatter: {}
  });
  const inspectionReport = parseJsonColumn<SkillInspectionReport>(row.inspection_report_json, {
    inspectedFilesCount: 0,
    inspectedBytes: 0,
    hasExecutableCode: false,
    hasShellCommands: false,
    hasNetworkAccess: false,
    hasFileSystemAccess: false,
    hasEnvAccess: false,
    hasInstallScripts: false,
    hasPromptOverrideRisk: false,
    findings: []
  });
  const license = String(row.license ?? 'MISSING');
  return {
    id: String(row.id),
    skillName: String(row.skill_name),
    description: String(row.description),
    repositoryUrl: String(row.repository_url),
    pinnedCommit: String(row.commit_hash),
    version: String(row.version),
    license,
    licenseVerified: license !== 'MISSING' && license !== 'UNKNOWN' && license !== 'NOASSERTION',
    category: (row.category as SkillCategory) ?? 'research',
    executionMode: (row.execution_mode as SkillExecutionMode) ?? 'disabled_executable',
    manifest,
    requiredPermissions: parseJsonColumn<string[]>(row.permissions_json, []),
    dependencies: parseJsonColumn<SkillDependencyRecord[]>(row.dependencies_json, []),
    inspectionReport,
    securityStatus: (row.security_status as SkillSecurityStatus) ?? 'unverified',
    active: Boolean(row.active),
    installedAt: toIsoString(row.created_at),
    lastVerifiedAt: row.last_verified_at ? toIsoString(row.last_verified_at) : toIsoString(row.updated_at),
    changeHistory: parseJsonColumn<SkillChangeEntry[]>(row.change_history_json, [])
  };
}

export function mapSkillExecutionRow(row: Record<string, unknown>): SkillExecutionRecord {
  return {
    id: String(row.id),
    skillId: String(row.skill_id),
    channelId: row.channel_id ? String(row.channel_id) : null,
    providerId: String(row.provider_id),
    status: row.status as SkillExecutionRecord['status'],
    inputPayload: parseJsonColumn<Record<string, unknown>>(row.input_json, {}),
    outputPayload: parseJsonColumn<Record<string, unknown>>(row.output_json, {}),
    errorMessage: row.error_message ? String(row.error_message) : null,
    executedAt: toIsoString(row.executed_at)
  };
}

export function mapAiProviderStateRow(row: Record<string, unknown>): AiProviderStateRecord {
  return {
    providerId: String(row.provider_id),
    blocked: Boolean(row.blocked),
    blockedReason: row.blocked_reason ? String(row.blocked_reason) : null,
    consecutiveErrors: Number(row.consecutive_errors ?? 0),
    lastErrorCode: row.last_error_code ? String(row.last_error_code) : null,
    lastErrorAt: row.last_error_at ? toIsoString(row.last_error_at) : null,
    lastSuccessAt: row.last_success_at ? toIsoString(row.last_success_at) : null,
    updatedAt: toIsoString(row.updated_at)
  };
}

export function mapAiUsageRow(row: Record<string, unknown>): AiUsageRecord {
  return {
    id: String(row.id),
    userId: row.user_id ? String(row.user_id) : null,
    channelId: row.channel_id ? String(row.channel_id) : null,
    taskId: row.task_id ? String(row.task_id) : null,
    providerId: String(row.provider_id),
    modelId: String(row.model_id),
    operation: String(row.operation),
    status: String(row.status),
    errorCode: row.error_code ? String(row.error_code) : null,
    httpStatus: row.http_status !== null && row.http_status !== undefined ? Number(row.http_status) : null,
    inputTokens: Number(row.input_tokens ?? 0),
    outputTokens: Number(row.output_tokens ?? 0),
    totalTokens: Number(row.total_tokens ?? 0),
    durationMs: Number(row.duration_ms ?? 0),
    isFixture: Boolean(row.is_fixture),
    blockedProvider: Boolean(row.blocked_provider),
    details: parseJsonColumn<Record<string, unknown>>(row.details_json, {}),
    recordedAt: toIsoString(row.recorded_at)
  };
}

export function mapResearchSourceRow(row: Record<string, unknown>): ResearchSourceRecord {
  return {
    id: String(row.id),
    sessionId: String(row.session_id),
    sourceType: row.source_type as ResearchSourceType,
    url: row.url ? String(row.url) : null,
    title: String(row.title),
    publishedAt: row.published_at ? String(row.published_at) : null,
    retrievedAt: toIsoString(row.retrieved_at),
    contentExcerpt: String(row.content_excerpt ?? ''),
    contentSha256: row.content_sha256 ? String(row.content_sha256) : null,
    accessStatus: row.access_status as ResearchSourceRecord['accessStatus'],
    accessNote: row.access_note ? String(row.access_note) : null,
    outdatedFlag: Boolean(row.outdated_flag),
    claims: parseJsonColumn<string[]>(row.claims_json, []),
    isUntrustedData: row.is_untrusted_data === undefined ? true : Boolean(row.is_untrusted_data),
    createdAt: toIsoString(row.created_at)
  };
}

export function mapResearchSessionRow(
  row: Record<string, unknown>,
  sources: ResearchSourceRecord[] = []
): ResearchSessionRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    channelId: String(row.channel_id),
    taskId: row.task_id ? String(row.task_id) : null,
    topic: String(row.topic),
    status: row.status as ResearchSessionRecord['status'],
    summary: String(row.summary ?? ''),
    conflicts: parseJsonColumn<string[]>(row.conflicts_json, []),
    facts: parseJsonColumn<string[]>(row.facts_json, []),
    interpretations: parseJsonColumn<string[]>(row.interpretations_json, []),
    limitations: parseJsonColumn<string[]>(row.limitations_json, []),
    providerId: row.provider_id ? String(row.provider_id) : null,
    modelId: row.model_id ? String(row.model_id) : null,
    isFixture: Boolean(row.is_fixture),
    outputOrigin: resolveOutputOrigin({
      isFixture: Boolean(row.is_fixture),
      providerId: row.provider_id ? String(row.provider_id) : null,
      status: String(row.status ?? ''),
      researchOnly: !row.provider_id || row.status === 'sources_collected' || row.status === 'partial_sources'
    }),
    sources,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at)
  };
}

export function mapContentCandidateRow(row: Record<string, unknown>): ContentCandidateRecord {
  return {
    id: String(row.id),
    channelId: String(row.channel_id),
    researchSessionId: row.research_session_id ? String(row.research_session_id) : null,
    ideaId: row.idea_id ? String(row.idea_id) : null,
    title: String(row.title),
    mainAngle: String(row.main_angle),
    viewerBenefit: String(row.viewer_benefit),
    intendedAudience: String(row.intended_audience),
    researchRequirements: parseJsonColumn<string[]>(row.research_requirements_json, []),
    supportingReferences: parseJsonColumn<string[]>(row.supporting_references_json, []),
    estimatedComplexity: (row.estimated_complexity as 'low' | 'medium' | 'high') ?? 'medium',
    recommendedDurationSec: Number(row.recommended_duration_sec ?? 480),
    duplicateCheck: parseJsonColumn<Record<string, unknown>>(row.duplicate_check_json, {}),
    confidence: Number(row.confidence ?? 0.5),
    selectionExplanation: String(row.selection_explanation),
    rankingScore: Number(row.ranking_score ?? 0),
    status: (row.status as ContentCandidateStatus) ?? 'candidate',
    providerId: row.provider_id ? String(row.provider_id) : null,
    modelId: row.model_id ? String(row.model_id) : null,
    isFixture: Boolean(row.is_fixture),
    outputOrigin: resolveOutputOrigin({
      isFixture: Boolean(row.is_fixture),
      providerId: row.provider_id ? String(row.provider_id) : null,
      status: String(row.status ?? '')
    }),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at)
  };
}

export function mapVideoProjectRow(row: Record<string, unknown>): VideoProjectRecord {
  return {
    id: String(row.id),
    channelId: String(row.channel_id),
    ideaId: row.idea_id ? String(row.idea_id) : null,
    title: String(row.title),
    durationSec: Number(row.duration_sec ?? 0),
    format: (row.format as VideoFormat) ?? '16:9',
    status: String(row.status ?? 'draft'),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at)
  };
}

export function mapScriptVersionRow(row: Record<string, unknown>): ScriptVersionRecord {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    channelId: String(row.channel_id),
    versionNumber: Number(row.version_number ?? 1),
    status: (row.status as ScriptVersionRecord['status']) ?? 'draft',
    language: String(row.language ?? 'English'),
    title: String(row.title),
    hook: String(row.hook ?? ''),
    sections: parseJsonColumn<ScriptSection[]>(row.sections_json, []),
    fullText: String(row.full_text ?? ''),
    wordCount: Number(row.word_count ?? 0),
    estimatedDurationSec: Number(row.estimated_duration_sec ?? 0),
    providerId: row.provider_id ? String(row.provider_id) : null,
    modelId: row.model_id ? String(row.model_id) : null,
    skillId: row.skill_id ? String(row.skill_id) : null,
    isFixture: Boolean(row.is_fixture),
    outputOrigin: resolveOutputOrigin({
      isFixture: Boolean(row.is_fixture),
      providerId: row.provider_id ? String(row.provider_id) : null,
      status: String(row.status ?? '')
    }),
    notes: row.notes ? String(row.notes) : null,
    createdAt: toIsoString(row.created_at),
    approvedAt: row.approved_at ? toIsoString(row.approved_at) : null
  };
}

export function mapStoryboardRow(row: Record<string, unknown>): StoryboardRecord {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    scriptVersionId: String(row.script_version_id),
    channelId: String(row.channel_id),
    scenes: parseJsonColumn<StoryboardScene[]>(row.scenes_json, []),
    totalEstimatedDurationSec: Number(row.total_estimated_duration_sec ?? 0),
    requestedDurationSec: Number(row.requested_duration_sec ?? 0),
    durationVariancePct: Number(row.duration_variance_pct ?? 0),
    providerId: row.provider_id ? String(row.provider_id) : null,
    modelId: row.model_id ? String(row.model_id) : null,
    isFixture: Boolean(row.is_fixture),
    outputOrigin: resolveOutputOrigin({
      isFixture: Boolean(row.is_fixture),
      providerId: row.provider_id ? String(row.provider_id) : null
    }),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at)
  };
}

export function mapClaimVerificationRow(row: Record<string, unknown>): ClaimVerificationRecord {
  const rawStatus = String(row.status ?? 'INSUFFICIENT_EVIDENCE');
  const legacyMap: Record<string, ClaimVerificationStatus> = {
    supported: 'SOURCE_OVERLAP_FOUND',
    conflicting: 'SOURCE_CONFLICT',
    missing_evidence: 'INSUFFICIENT_EVIDENCE',
    uncertain: 'INSUFFICIENT_EVIDENCE',
    qualified: 'MANUALLY_CONFIRMED',
    excluded: 'INSUFFICIENT_EVIDENCE'
  };
  const status = (legacyMap[rawStatus] ?? rawStatus) as ClaimVerificationStatus;
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    scriptVersionId: String(row.script_version_id),
    researchSessionId: row.research_session_id ? String(row.research_session_id) : null,
    claimText: String(row.claim_text),
    supportingSourceId: row.supporting_source_id ? String(row.supporting_source_id) : null,
    supportingSourceUrl: row.supporting_source_url ? String(row.supporting_source_url) : null,
    status,
    evidenceExcerpt: row.evidence_excerpt ? String(row.evidence_excerpt) : null,
    verificationMethod: String(
      row.verification_method ?? 'deterministic_source_overlap_not_independent_verification'
    ),
    resolutionNote: row.resolution_note ? String(row.resolution_note) : null,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at)
  };
}

export function mapGenerationHistoryRow(row: Record<string, unknown>): GenerationHistoryRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    channelId: String(row.channel_id),
    projectId: row.project_id ? String(row.project_id) : null,
    taskId: row.task_id ? String(row.task_id) : null,
    operation: String(row.operation),
    providerId: row.provider_id ? String(row.provider_id) : null,
    modelId: row.model_id ? String(row.model_id) : null,
    skillId: row.skill_id ? String(row.skill_id) : null,
    status: String(row.status),
    isFixture: Boolean(row.is_fixture),
    outputOrigin: resolveOutputOrigin({
      isFixture: Boolean(row.is_fixture),
      providerId: row.provider_id ? String(row.provider_id) : null,
      status: String(row.status ?? ''),
      errorCode: row.error_code ? String(row.error_code) : null,
      researchOnly: String(row.status ?? '') === 'sources_only' || String(row.status ?? '') === 'research_only'
    }),
    inputSummary: parseJsonColumn<Record<string, unknown>>(row.input_summary_json, {}),
    outputSummary: parseJsonColumn<Record<string, unknown>>(row.output_summary_json, {}),
    errorCode: row.error_code ? String(row.error_code) : null,
    errorMessage: row.error_message ? String(row.error_message) : null,
    createdAt: toIsoString(row.created_at)
  };
}

export function mapMediaAssetRow(row: Record<string, unknown>): MediaAssetRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    channelId: String(row.channel_id),
    projectId: String(row.project_id),
    scriptVersionId: row.script_version_id ? String(row.script_version_id) : null,
    storyboardId: row.storyboard_id ? String(row.storyboard_id) : null,
    sceneId: String(row.scene_id),
    mediaType: String(row.media_type) as MediaAssetType,
    assetRole: String(row.asset_role ?? 'scene_asset'),
    title: String(row.title),
    storageProvider: String(row.storage_provider),
    objectKey: String(row.object_key),
    storageObjectId: row.storage_object_id ? String(row.storage_object_id) : null,
    mimeType: String(row.mime_type),
    fileExtension: String(row.file_extension),
    sizeBytes: Number(row.size_bytes ?? 0),
    checksumSha256: String(row.checksum_sha256),
    origin: String(row.origin) as MediaAssetOrigin,
    providerId: String(row.provider_id),
    sourceUrl: row.source_url ? String(row.source_url) : null,
    license: String(row.license),
    retrievedAt: row.retrieved_at ? toIsoString(row.retrieved_at) : null,
    language: row.language ? String(row.language) : null,
    voiceIdentity: row.voice_identity ? String(row.voice_identity) : null,
    durationMs: row.duration_ms !== null && row.duration_ms !== undefined ? Number(row.duration_ms) : null,
    sampleRateHz: row.sample_rate_hz !== null && row.sample_rate_hz !== undefined ? Number(row.sample_rate_hz) : null,
    channels: row.channels !== null && row.channels !== undefined ? Number(row.channels) : null,
    normalizationMeta: row.normalization_meta_json
      ? parseJsonColumn<AudioNormalizationMetadata | null>(row.normalization_meta_json, null)
      : null,
    width: row.width !== null && row.width !== undefined ? Number(row.width) : null,
    height: row.height !== null && row.height !== undefined ? Number(row.height) : null,
    subtitleFormat: row.subtitle_format ? (String(row.subtitle_format) as SubtitleFormat) : null,
    encoding: row.encoding ? String(row.encoding) : null,
    cueCount: row.cue_count !== null && row.cue_count !== undefined ? Number(row.cue_count) : null,
    validationStatus: String(row.validation_status ?? 'pending') as MediaAssetRecord['validationStatus'],
    validationReport: row.validation_report_json
      ? parseJsonColumn<MediaValidationReport | null>(row.validation_report_json, null)
      : null,
    status: String(row.status ?? 'pending') as MediaAssetRecord['status'],
    metadata: parseJsonColumn<Record<string, unknown>>(row.metadata_json, {}),
    expiresAt: row.expires_at ? toIsoString(row.expires_at) : null,
    deletedAt: row.deleted_at ? toIsoString(row.deleted_at) : null,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at)
  };
}

export function mapMediaJobRow(row: Record<string, unknown>): MediaJobRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    channelId: String(row.channel_id),
    projectId: String(row.project_id),
    scriptVersionId: row.script_version_id ? String(row.script_version_id) : null,
    storyboardId: row.storyboard_id ? String(row.storyboard_id) : null,
    sceneId: String(row.scene_id),
    taskId: row.task_id ? String(row.task_id) : null,
    jobType: String(row.job_type) as MediaJobType,
    state: String(row.state) as MediaJobState,
    idempotencyKey: String(row.idempotency_key),
    providerId: String(row.provider_id),
    requestedFormat: String(row.requested_format),
    requestedLanguage: row.requested_language ? String(row.requested_language) : null,
    inputPayload: parseJsonColumn<Record<string, unknown>>(row.input_payload_json, {}),
    outputAssetId: row.output_asset_id ? String(row.output_asset_id) : null,
    retryCount: Number(row.retry_count ?? 0),
    maxRetries: Number(row.max_retries ?? 3),
    leaseOwner: row.lease_owner ? String(row.lease_owner) : null,
    leaseExpiresAt: row.lease_expires_at ? toIsoString(row.lease_expires_at) : null,
    timeoutSec: Number(row.timeout_sec ?? 600),
    errorCode: row.error_code ? String(row.error_code) : null,
    errorMessage: row.error_message ? String(row.error_message) : null,
    verificationReport: row.verification_report_json
      ? parseJsonColumn<Record<string, unknown> | null>(row.verification_report_json, null)
      : null,
    stateHistory: parseJsonColumn<MediaJobStateHistoryEntry[]>(row.state_history_json, []),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at)
  };
}

export function mapMediaGenerationHistoryRow(row: Record<string, unknown>): MediaGenerationHistoryRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    channelId: String(row.channel_id),
    projectId: String(row.project_id),
    mediaJobId: row.media_job_id ? String(row.media_job_id) : null,
    mediaAssetId: row.media_asset_id ? String(row.media_asset_id) : null,
    operation: String(row.operation),
    providerId: String(row.provider_id),
    origin: String(row.origin) as MediaAssetOrigin,
    status: String(row.status),
    details: parseJsonColumn<Record<string, unknown>>(row.details_json, {}),
    errorCode: row.error_code ? String(row.error_code) : null,
    errorMessage: row.error_message ? String(row.error_message) : null,
    createdAt: toIsoString(row.created_at)
  };
}

export function mapRenderJobRow(row: Record<string, unknown>): RenderJobRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    channelId: String(row.channel_id),
    projectId: String(row.project_id),
    taskId: row.task_id ? String(row.task_id) : null,
    idempotencyKey: String(row.idempotency_key),
    state: String(row.state) as MediaJobState,
    profile: String(row.profile) as RenderProfileName,
    format: String(row.format) as RenderFormat,
    outputOrigin: String(row.output_origin) as RenderOutputOrigin,
    manifest: parseJsonColumn<RenderManifest>(row.manifest_json, {} as RenderManifest),
    inputAssetIds: parseJsonColumn<string[]>(row.input_asset_ids_json, []),
    workerId: row.worker_id ? String(row.worker_id) : null,
    leaseExpiresAt: row.lease_expires_at ? toIsoString(row.lease_expires_at) : null,
    startedAt: row.started_at ? toIsoString(row.started_at) : null,
    completedAt: row.completed_at ? toIsoString(row.completed_at) : null,
    renderDurationMs:
      row.render_duration_ms !== null && row.render_duration_ms !== undefined ? Number(row.render_duration_ms) : null,
    outputAssetId: row.output_asset_id ? String(row.output_asset_id) : null,
    outputStorageObjectId: row.output_storage_object_id ? String(row.output_storage_object_id) : null,
    outputObjectKey: row.output_object_key ? String(row.output_object_key) : null,
    outputChecksumSha256: row.output_checksum_sha256 ? String(row.output_checksum_sha256) : null,
    previewAssetId: row.preview_asset_id ? String(row.preview_asset_id) : null,
    thumbnailAssetId: row.thumbnail_asset_id ? String(row.thumbnail_asset_id) : null,
    subtitleSidecarAssetId: row.subtitle_sidecar_asset_id ? String(row.subtitle_sidecar_asset_id) : null,
    ffprobeReport: row.ffprobe_report_json
      ? parseJsonColumn<FfprobeQaReport | null>(row.ffprobe_report_json, null)
      : null,
    resourceUsage: row.resource_usage_json
      ? parseJsonColumn<RenderResourceUsage | null>(row.resource_usage_json, null)
      : null,
    retryCount: Number(row.retry_count ?? 0),
    maxRetries: Number(row.max_retries ?? 2),
    errorCode: row.error_code ? String(row.error_code) : null,
    errorMessage: row.error_message ? String(row.error_message) : null,
    stateHistory: parseJsonColumn<MediaJobStateHistoryEntry[]>(row.state_history_json, []),
    isRemoteCloudVerified: Boolean(row.is_remote_cloud_verified),
    stageLabel: String(row.stage_label ?? 'Queued'),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at)
  };
}

export function computeUploadApprovalSnapshotHash(input: {
  channelId: string;
  verifiedYoutubeChannelId: string | null;
  renderJobId: string;
  outputAssetId: string;
  thumbnailAssetId: string | null;
  metadata: YoutubeMetadataInput;
}): string {
  const canonical = JSON.stringify({
    channelId: input.channelId,
    verifiedYoutubeChannelId: input.verifiedYoutubeChannelId ?? null,
    renderJobId: input.renderJobId,
    outputAssetId: input.outputAssetId,
    thumbnailAssetId: input.thumbnailAssetId ?? null,
    metadata: {
      title: input.metadata.title,
      description: input.metadata.description ?? '',
      tags: input.metadata.tags ?? [],
      categoryId: input.metadata.categoryId,
      defaultLanguage: input.metadata.defaultLanguage,
      privacyStatus: input.metadata.privacyStatus,
      publishAt: input.metadata.publishAt ?? null,
      timezone: input.metadata.timezone,
      thumbnailAssetId: input.metadata.thumbnailAssetId ?? null,
      playlistId: input.metadata.playlistId ?? null,
      madeForKids: Boolean(input.metadata.madeForKids)
    }
  });
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export function mapUserConsentRow(row: Record<string, unknown>): UserConsentRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    channelId: row.channel_id ? String(row.channel_id) : null,
    policyVersion: String(row.policy_version),
    youtubeTosAccepted: Boolean(row.youtube_tos_accepted),
    googlePrivacyAccepted: Boolean(row.google_privacy_accepted),
    appPrivacyAccepted: Boolean(row.app_privacy_accepted),
    dataScopeAcknowledged: Boolean(row.data_scope_acknowledged),
    singleOwnerPersonalAppAcknowledged: Boolean(row.single_owner_personal_app_acknowledged),
    requestedScopes: parseJsonColumn<string[]>(row.requested_scopes_json, []),
    uploadPermissionGranted: Boolean(row.upload_permission_granted),
    publishingMode: String(row.publishing_mode ?? 'approval') as 'approval' | 'autopilot',
    defaultVisibility: String(row.default_visibility ?? 'private') as YoutubePrivacyStatus,
    scheduledPublishingAcknowledged: Boolean(row.scheduled_publishing_acknowledged),
    retentionDays: Number(row.retention_days ?? 90),
    consentHistory: parseJsonColumn<UserConsentRecord['consentHistory']>(row.consent_history_json, []),
    consentedAt: toIsoString(row.consented_at),
    revokedAt: row.revoked_at ? toIsoString(row.revoked_at) : null,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at)
  };
}

export function mapYoutubeUploadJobRow(row: Record<string, unknown>): YoutubeUploadJobRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    channelId: String(row.channel_id),
    verifiedYoutubeChannelId: row.verified_youtube_channel_id ? String(row.verified_youtube_channel_id) : null,
    projectId: String(row.project_id),
    renderJobId: String(row.render_job_id),
    outputAssetId: String(row.output_asset_id),
    thumbnailAssetId: row.thumbnail_asset_id ? String(row.thumbnail_asset_id) : null,
    taskId: row.task_id ? String(row.task_id) : null,
    idempotencyKey: String(row.idempotency_key),
    state: String(row.state) as UploadJobState,
    publishingMode: String(row.publishing_mode) as 'approval' | 'autopilot',
    metadata: parseJsonColumn<YoutubeMetadataInput>(row.metadata_json, {
      title: 'Untitled',
      description: '',
      tags: [],
      categoryId: '27',
      defaultLanguage: 'en',
      privacyStatus: 'private',
      timezone: 'Asia/Kolkata',
      madeForKids: false
    }),
    metadataRevision: Number(row.metadata_revision ?? 1),
    approvedByUserId: row.approved_by_user_id ? String(row.approved_by_user_id) : null,
    approvedAt: row.approved_at ? toIsoString(row.approved_at) : null,
    approvalSnapshotHash: row.approval_snapshot_hash ? String(row.approval_snapshot_hash) : null,
    approvalTokenUsedAt: row.approval_token_used_at ? toIsoString(row.approval_token_used_at) : null,
    youtubeVideoId: row.youtube_video_id ? String(row.youtube_video_id) : null,
    hasResumableSession: Boolean(row.resumable_session_encrypted),
    bytesUploaded: Number(row.bytes_uploaded ?? 0),
    totalBytes: Number(row.total_bytes ?? 0),
    chunkSizeBytes: Number(row.chunk_size_bytes ?? 1048576),
    privacyStatus: String(row.privacy_status ?? 'private') as YoutubePrivacyStatus,
    scheduledPublishAt: row.scheduled_publish_at ? toIsoString(row.scheduled_publish_at) : null,
    timezone: String(row.timezone ?? 'Asia/Kolkata'),
    verificationEvidence: row.verification_evidence_json
      ? parseJsonColumn<Record<string, unknown> | null>(row.verification_evidence_json, null)
      : null,
    workerId: row.worker_id ? String(row.worker_id) : null,
    leaseExpiresAt: row.lease_expires_at ? toIsoString(row.lease_expires_at) : null,
    retryCount: Number(row.retry_count ?? 0),
    maxRetries: Number(row.max_retries ?? 3),
    errorCode: row.error_code ? String(row.error_code) : null,
    errorMessage: row.error_message ? String(row.error_message) : null,
    paused: Boolean(row.paused),
    stateHistory: parseJsonColumn<YoutubeUploadJobRecord['stateHistory']>(row.state_history_json, []),
    isLiveYoutubeVerified: Boolean(row.is_live_youtube_verified),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at)
  };
}

export function mapYoutubePublicationScheduleRow(row: Record<string, unknown>): YoutubePublicationScheduleRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    channelId: String(row.channel_id),
    uploadJobId: String(row.upload_job_id),
    verifiedYoutubeChannelId: row.verified_youtube_channel_id ? String(row.verified_youtube_channel_id) : null,
    youtubeVideoId: row.youtube_video_id ? String(row.youtube_video_id) : null,
    scheduledDate: String(row.scheduled_date),
    scheduledTime: String(row.scheduled_time),
    timezone: String(row.timezone),
    scheduledUtcAt: toIsoString(row.scheduled_utc_at),
    publicationState: String(row.publication_state) as PublicationScheduleState,
    retryCount: Number(row.retry_count ?? 0),
    lastCheckedAt: row.last_checked_at ? toIsoString(row.last_checked_at) : null,
    verificationNotes: row.verification_notes ? String(row.verification_notes) : null,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at)
  };
}

export function mapYoutubeUploadAttemptRow(row: Record<string, unknown>): YoutubeUploadAttemptRecord {
  return {
    id: String(row.id),
    uploadJobId: String(row.upload_job_id),
    attemptNumber: Number(row.attempt_number ?? 1),
    workerId: row.worker_id ? String(row.worker_id) : null,
    startedAt: toIsoString(row.started_at),
    finishedAt: row.finished_at ? toIsoString(row.finished_at) : null,
    bytesTransferred: Number(row.bytes_transferred ?? 0),
    totalBytes: Number(row.total_bytes ?? 0),
    httpStatus: row.http_status !== null && row.http_status !== undefined ? Number(row.http_status) : null,
    status: String(row.status) as YoutubeUploadAttemptRecord['status'],
    errorCode: row.error_code ? String(row.error_code) : null,
    errorMessage: row.error_message ? String(row.error_message) : null
  };
}

export function mapYoutubeUploadEventRow(row: Record<string, unknown>): YoutubeUploadEventRecord {
  return {
    id: String(row.id),
    uploadJobId: String(row.upload_job_id),
    fromState: row.from_state ? (String(row.from_state) as UploadJobState) : null,
    toState: String(row.to_state) as UploadJobState,
    actor: String(row.actor),
    note: row.note ? String(row.note) : null,
    details: parseJsonColumn<Record<string, unknown>>(row.details_json, {}),
    createdAt: toIsoString(row.created_at)
  };
}

export const PHASE1_MODULE_STATUSES = [
  {
    module: 'Cloud API & Auth Foundation',
    phase: 'Phase 1',
    status: 'IMPLEMENTED' as const,
    note: 'Owner scrypt auth, bearer sessions, persistent channels & task queue.'
  },
  {
    module: 'AutoTube Shield (Baseline)',
    phase: 'Phase 1',
    status: 'IMPLEMENTED' as const,
    note: 'Helmet, strict CORS, rate limiting, Zod validation, secret redaction, security audit log.'
  },
  {
    module: 'YouTube OAuth & API v3',
    phase: 'Phase 2',
    status: 'IMPLEMENTED' as const,
    note: 'Server-side Google OAuth 2.0, AES-256-GCM token vault, channels.list identity & quota tracking (requires Google OAuth credentials).'
  },
  {
    module: 'Channel Brain & GitHub AI Skills',
    phase: 'Phase 3',
    status: 'IMPLEMENTED' as const,
    note: 'Persistent memory provenance, lexical topic deduplication, GitHub SKILL.md scanner, declarative-only registry & provider-independent AI interface.'
  },
  {
    module: 'AI Gateway, Research & Script Studio',
    phase: 'Phase 4–4.1',
    status: 'IMPLEMENTED' as const,
    note: 'Compliance-gated AI gateway (NullFreeAiProvider default, live AI BLOCKED), DNS-pinned SSRF research, immutable script versions & source-overlap claim checks.'
  },
  {
    module: 'Media Studio (Voice, Visual & Subtitles)',
    phase: 'Phase 5A',
    status: 'IMPLEMENTED' as const,
    note: 'Provider-independent media interfaces, Null TTS/Image/ASR defaults (BLOCKED), magic-byte/SVG security validator, Hindi SRT/VTT prep, storage quotas & worker media jobs.'
  },
  {
    module: 'FFmpeg Video Studio & QA Gate',
    phase: 'Phase 6',
    status: 'IMPLEMENTED' as const,
    note: 'Storyboard-driven 16:9/9:16 FFmpeg rendering (ECO/STANDARD), Hindi ASS subtitles, transitions, audio mix, poster extraction & FFprobe QA gate (remote cloud worker UNVERIFIED).'
  },
  {
    module: 'YouTube Publishing & Scheduling Engine',
    phase: 'Phase 7',
    status: 'IMPLEMENTED' as const,
    note: 'Incremental youtube.upload OAuth, resumable upload engine, metadata validation, Approval/Autopilot bounds & timezone schedules (live YouTube upload REQUIRES_AUTHORIZATION).'
  },
  {
    module: 'Analytics Intelligence & Credential Center',
    phase: 'Phase 8',
    status: 'IMPLEMENTED' as const,
    note: 'YouTube Analytics API v2 reports/retention, honest null metrics, deterministic insights, allowlisted Credential Center, key-versioned AES-256-GCM Vault & ₹0 failover engine (live integrations REQUIRES_AUTHORIZATION).'
  }
];
