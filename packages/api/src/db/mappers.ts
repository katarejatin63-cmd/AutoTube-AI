import type {
  ChannelConfigInput,
  ChannelRecord,
  ConnectionStatus,
  PublishingMode,
  RefreshTokenStatus,
  SecurityEventRecord,
  StorageAssetCategory,
  TaskEventRecord,
  TaskRecord,
  TaskState,
  UserSummary,
  VideoFormat,
  WorkerHeartbeatRecord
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
  subtopics: string[];
  targetAudience: string;
  audienceLevel: string;
  secondaryLanguages: string[];
  videoFormats: VideoFormat[];
  preferredDurationSec: number;
  narrationStyle: string;
  voicePreference: string;
  visualStyle: string;
  publishingFrequency: string;
  preferredTimes: string[];
  contentRestrictions: string[];
  topicsToAvoid: string[];
}

export function buildChannelConfigPayload(input: ChannelConfigInput): ChannelStoredConfig {
  return {
    subtopics: input.subtopics,
    targetAudience: input.targetAudience,
    audienceLevel: input.audienceLevel,
    secondaryLanguages: input.secondaryLanguages,
    videoFormats: input.videoFormats,
    preferredDurationSec: input.preferredDurationSec,
    narrationStyle: input.narrationStyle,
    voicePreference: input.voicePreference,
    visualStyle: input.visualStyle,
    publishingFrequency: input.publishingFrequency,
    preferredTimes: input.preferredTimes,
    contentRestrictions: input.contentRestrictions,
    topicsToAvoid: input.topicsToAvoid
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
  return {
    id: String(row.id),
    userId: String(row.user_id),
    channelId: row.channel_id ? String(row.channel_id) : null,
    channelName: String(row.channel_name),
    channelUrl: row.channel_url ? String(row.channel_url) : null,
    niche: String(row.niche),
    subtopics: Array.isArray(cfg.subtopics) ? cfg.subtopics : [],
    targetAudience: cfg.targetAudience ?? 'General viewers',
    audienceLevel: cfg.audienceLevel ?? 'general',
    language: String(row.language),
    secondaryLanguages: Array.isArray(cfg.secondaryLanguages) ? cfg.secondaryLanguages : [],
    videoFormats: Array.isArray(cfg.videoFormats) && cfg.videoFormats.length > 0 ? cfg.videoFormats : ['16:9'],
    preferredDurationSec: typeof cfg.preferredDurationSec === 'number' ? cfg.preferredDurationSec : 480,
    narrationStyle: cfg.narrationStyle ?? 'Clear educational documentary',
    voicePreference: cfg.voicePreference ?? 'Natural neutral voice',
    visualStyle: cfg.visualStyle ?? 'Cinematic illustrations and clean diagrams',
    publishingFrequency: cfg.publishingFrequency ?? '3 videos per week',
    preferredTimes: Array.isArray(cfg.preferredTimes) ? cfg.preferredTimes : ['18:00 IST'],
    contentRestrictions: Array.isArray(cfg.contentRestrictions) ? cfg.contentRestrictions : [],
    topicsToAvoid: Array.isArray(cfg.topicsToAvoid) ? cfg.topicsToAvoid : [],
    connectionStatus: normalizeConnectionStatus(row.connection_status),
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
    status: 'NOT STARTED' as const,
    note: 'Declarative SKILL.md inspection & topic memory planned for Phase 3.'
  },
  {
    module: 'Script, TTS, Visuals & FFmpeg Studio',
    phase: 'Phase 4–6',
    status: 'NOT STARTED' as const,
    note: 'Production pipelines execute on Linux/GitHub Actions cloud workers in Phases 4–6.'
  },
  {
    module: 'Publishing & Analytics Intelligence',
    phase: 'Phase 7–8',
    status: 'NOT STARTED' as const,
    note: 'Approval/Autopilot upload & YouTube analytics planned for Phases 7–8.'
  }
];
