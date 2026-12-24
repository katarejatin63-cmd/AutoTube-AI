import { z } from 'zod';
import { FEATURE_STATUSES } from './security.js';
import { TASK_STATES } from './taskStateMachine.js';

export const VideoFormatSchema = z.enum(['16:9', '9:16']);
export type VideoFormat = z.infer<typeof VideoFormatSchema>;

export const PublishingModeSchema = z.enum(['approval', 'autopilot']);
export type PublishingMode = z.infer<typeof PublishingModeSchema>;

export const ConnectionStatusSchema = z.enum([
  'DISCONNECTED',
  'AUTHORIZATION_PENDING',
  'CONNECTED',
  'TOKEN_REFRESH_REQUIRED',
  'REAUTHORIZATION_REQUIRED',
  'PERMISSION_DENIED',
  'PROVIDER_UNAVAILABLE',
  'ERROR'
]);
export type ConnectionStatus = z.infer<typeof ConnectionStatusSchema>;

export const RefreshTokenStatusSchema = z.enum(['missing', 'valid', 'expired', 'revoked']);
export type RefreshTokenStatus = z.infer<typeof RefreshTokenStatusSchema>;

export const StartYoutubeOAuthSchema = z.object({
  channelProfileId: z.string().uuid(),
  forceConsent: z.boolean().default(false)
});

export const BootstrapOwnerSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(128),
  displayName: z.string().trim().min(1).max(80).optional()
});

export const LoginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128)
});

export const ChannelConfigInputSchema = z.object({
  channelName: z.string().trim().min(2).max(120),
  channelUrl: z
    .string()
    .trim()
    .url()
    .max(500)
    .optional()
    .or(z.literal('')),
  niche: z.string().trim().min(2).max(160),
  subtopics: z.array(z.string().trim().min(1).max(80)).max(25).default([]),
  targetAudience: z.string().trim().min(2).max(200),
  audienceLevel: z.enum(['beginner', 'students', 'intermediate', 'advanced', 'general']).default('general'),
  language: z.string().trim().min(2).max(60).default('English'),
  secondaryLanguages: z.array(z.string().trim().min(2).max(60)).max(10).default([]),
  videoFormats: z.array(VideoFormatSchema).min(1).max(2).default(['16:9']),
  preferredDurationSec: z.number().int().min(30).max(3600).default(480),
  narrationStyle: z.string().trim().min(2).max(160).default('Clear educational documentary'),
  voicePreference: z.string().trim().min(2).max(160).default('Natural neutral voice'),
  visualStyle: z.string().trim().min(2).max(200).default('Cinematic illustrations and clean diagrams'),
  publishingFrequency: z.string().trim().min(2).max(120).default('3 videos per week'),
  preferredTimes: z.array(z.string().trim().min(4).max(32)).max(14).default(['18:00 IST']),
  contentRestrictions: z.array(z.string().trim().min(1).max(160)).max(30).default([]),
  topicsToAvoid: z.array(z.string().trim().min(1).max(160)).max(50).default([]),
  publishingMode: PublishingModeSchema.default('approval')
});

export const ChannelConfigUpdateSchema = ChannelConfigInputSchema.partial();

export const CreateTaskSchema = z.object({
  channelId: z.string().uuid().nullable().optional(),
  objective: z.string().trim().min(3).max(500),
  triggerSource: z.enum(['manual', 'scheduler', 'system_probe', 'synthetic_ffmpeg_test']).default('manual'),
  idempotencyKey: z.string().trim().min(4).max(128),
  skillRefs: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
  resourceReqs: z
    .object({
      requiresFfmpeg: z.boolean().default(false),
      maxDurationSec: z.number().int().min(10).max(3600).default(120)
    })
    .default({ requiresFfmpeg: false, maxDurationSec: 120 })
});

export const StorageCategorySchema = z.enum([
  'temp_asset',
  'rendered_video',
  'video_preview',
  'thumbnail'
]);
export type StorageAssetCategory = z.infer<typeof StorageCategorySchema>;

export const WorkerLeaseRequestSchema = z.object({
  workerId: z.string().trim().min(3).max(120),
  leaseSeconds: z.number().int().min(30).max(3600).default(300)
});

export const WorkerTaskHeartbeatSchema = z.object({
  workerId: z.string().trim().min(3).max(120),
  leaseSeconds: z.number().int().min(30).max(3600).default(300),
  progressNote: z.string().trim().max(300).optional()
});

export const PauseAutomationSchema = z.object({
  reason: z.string().trim().min(2).max(300).default('Paused manually by owner')
});

export const WorkerHeartbeatSchema = z.object({
  workerId: z.string().trim().min(3).max(120),
  environment: z.string().trim().min(2).max(120),
  ffmpegVersion: z.string().trim().max(200).nullable().default(null),
  capabilities: z.array(z.string().trim().min(1).max(80)).max(30).default([])
});

export const WorkerTaskCompletionSchema = z.object({
  workerId: z.string().trim().min(3).max(120),
  status: z.enum(['RUNNING', 'ANALYZED', 'FAILED', 'BLOCKED']),
  retryable: z.boolean().default(false),
  verificationEvidence: z.record(z.unknown()).default({}),
  errorInfo: z.string().max(1000).nullable().optional()
});

export type ChannelConfigInput = z.infer<typeof ChannelConfigInputSchema>;
export type ChannelConfigUpdate = z.infer<typeof ChannelConfigUpdateSchema>;
export type CreateTaskInput = z.infer<typeof CreateTaskSchema>;
export type WorkerHeartbeatInput = z.infer<typeof WorkerHeartbeatSchema>;

export interface UserSummary {
  id: string;
  email: string;
  displayName: string | null;
  authProvider: string;
  createdAt: string;
}

export interface ChannelRecord {
  id: string;
  userId: string;
  channelId: string | null;
  channelName: string;
  channelUrl: string | null;
  niche: string;
  subtopics: string[];
  targetAudience: string;
  audienceLevel: string;
  language: string;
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
  connectionStatus: ConnectionStatus;
  verifiedChannelTitle: string | null;
  verifiedChannelHandle: string | null;
  verifiedChannelThumbnailUrl: string | null;
  verifiedSubscriberCount: number | null;
  grantedScopes: string[];
  accessTokenExpiresAt: string | null;
  refreshTokenStatus: RefreshTokenStatus;
  lastVerifiedAt: string | null;
  revokedAt: string | null;
  oauthErrorMessage: string | null;
  publishingMode: PublishingMode;
  automationActive: boolean;
  pausedReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskEventRecord {
  id: string;
  taskId: string;
  event: string;
  verificationEvidence: Record<string, unknown>;
  timestamp: string;
}

export interface TaskRecord {
  id: string;
  channelId: string | null;
  objective: string;
  triggerSource: string;
  state: (typeof TASK_STATES)[number];
  idempotencyKey: string;
  skillRefs: string[];
  resourceReqs: {
    requiresFfmpeg: boolean;
    maxDurationSec: number;
  };
  permissionState: string;
  leasedByWorkerId?: string | null;
  leaseExpiresAt?: string | null;
  heartbeatAt?: string | null;
  timeoutSec?: number;
  retryCount: number;
  maxRetries: number;
  verificationMethod: string;
  resultEvidence: Record<string, unknown> | null;
  errorInfo: string | null;
  createdAt: string;
  updatedAt: string;
  events?: TaskEventRecord[];
}

export interface WorkerHeartbeatRecord {
  workerId: string;
  environment: string;
  ffmpegVersion: string | null;
  capabilities: string[];
  status: string;
  lastSeenAt: string;
  startedAt: string;
}

export interface SecurityEventRecord {
  id: string;
  eventType: string;
  severity: 'info' | 'low' | 'medium' | 'high' | 'critical';
  source: string;
  ipAddress: string | null;
  details: Record<string, unknown>;
  timestamp: string;
}

export interface HealthStatusResponse {
  status: 'ok' | 'degraded';
  service: string;
  version: string;
  database: {
    driver: 'postgres' | 'sqlite-dev';
    connected: boolean;
    error: string | null;
  };
  timestamp: string;
}

export interface DashboardOverviewResponse {
  channels: ChannelRecord[];
  taskSummary: {
    queued: number;
    running: number;
    waitingApproval: number;
    completed: number;
    failed: number;
    total: number;
  };
  recentTasks: TaskRecord[];
  workers: WorkerHeartbeatRecord[];
  recentSecurityEventsCount: number;
  moduleStatuses: Array<{
    module: string;
    phase: string;
    status: (typeof FEATURE_STATUSES)[number];
    note: string;
  }>;
}
