import { z } from 'zod';

export const YOUTUBE_READONLY_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
export const YOUTUBE_UPLOAD_SCOPE = 'https://www.googleapis.com/auth/youtube.upload';
export const YOUTUBE_TERMS_OF_SERVICE_URL = 'https://www.youtube.com/t/terms';
export const GOOGLE_PRIVACY_POLICY_URL = 'https://policies.google.com/privacy';
export const AUTOTUBE_POLICY_VERSION = '2026-12-26-v1';
export const DATA_DELETION_CONFIRM_PHRASE = 'DELETE SELECTED DATA';

export const YOUTUBE_QUOTA_COSTS = {
  channelsList: 1,
  videosList: 1,
  thumbnailsSet: 50,
  playlistItemsInsert: 50,
  videosInsertBucketCost: 1,
  defaultGeneralDailyPool: 10_000,
  defaultUploadDailyBucketLimit: 100
} as const;

export const UPLOAD_JOB_STATES = [
  'QUEUED',
  'VALIDATING',
  'WAITING_FOR_APPROVAL',
  'AUTHORIZING',
  'UPLOAD_INITIALIZING',
  'UPLOADING',
  'UPLOAD_INTERRUPTED',
  'UPLOAD_RESUMING',
  'UPLOAD_VERIFICATION',
  'UPLOADED_PRIVATE',
  'SCHEDULED',
  'PUBLISHED',
  'FAILED',
  'BLOCKED',
  'CANCELLED'
] as const;

export type UploadJobState = (typeof UPLOAD_JOB_STATES)[number];

export const TERMINAL_UPLOAD_JOB_STATES: ReadonlySet<UploadJobState> = new Set([
  'PUBLISHED',
  'CANCELLED'
]);

const ALLOWED_UPLOAD_TRANSITIONS: Record<UploadJobState, ReadonlyArray<UploadJobState>> = {
  QUEUED: ['VALIDATING', 'WAITING_FOR_APPROVAL', 'BLOCKED', 'FAILED', 'CANCELLED'],
  VALIDATING: ['WAITING_FOR_APPROVAL', 'AUTHORIZING', 'BLOCKED', 'FAILED', 'CANCELLED'],
  WAITING_FOR_APPROVAL: ['QUEUED', 'VALIDATING', 'AUTHORIZING', 'BLOCKED', 'CANCELLED'],
  AUTHORIZING: ['UPLOAD_INITIALIZING', 'BLOCKED', 'FAILED', 'CANCELLED'],
  UPLOAD_INITIALIZING: ['UPLOADING', 'UPLOAD_INTERRUPTED', 'BLOCKED', 'FAILED', 'CANCELLED'],
  UPLOADING: ['UPLOAD_INTERRUPTED', 'UPLOAD_VERIFICATION', 'BLOCKED', 'FAILED', 'CANCELLED'],
  UPLOAD_INTERRUPTED: ['UPLOAD_RESUMING', 'QUEUED', 'BLOCKED', 'FAILED', 'CANCELLED'],
  UPLOAD_RESUMING: ['UPLOADING', 'UPLOAD_INTERRUPTED', 'UPLOAD_VERIFICATION', 'BLOCKED', 'FAILED', 'CANCELLED'],
  UPLOAD_VERIFICATION: ['UPLOADED_PRIVATE', 'SCHEDULED', 'PUBLISHED', 'FAILED', 'BLOCKED', 'CANCELLED'],
  UPLOADED_PRIVATE: ['SCHEDULED', 'PUBLISHED', 'FAILED', 'CANCELLED'],
  SCHEDULED: ['PUBLISHED', 'FAILED', 'CANCELLED'],
  PUBLISHED: [],
  FAILED: ['QUEUED', 'UPLOAD_RESUMING', 'CANCELLED'],
  BLOCKED: ['QUEUED', 'WAITING_FOR_APPROVAL', 'CANCELLED'],
  CANCELLED: []
};

export function canTransitionUploadJobState(from: UploadJobState, to: UploadJobState): boolean {
  if (from === to) return true;
  return ALLOWED_UPLOAD_TRANSITIONS[from].includes(to);
}

export function assertValidUploadJobTransition(from: UploadJobState, to: UploadJobState): void {
  if (!canTransitionUploadJobState(from, to)) {
    throw new Error(`Invalid YouTube upload job transition: ${from} -> ${to}`);
  }
}

export const YoutubePrivacyStatusSchema = z.enum(['private', 'unlisted', 'public']);
export type YoutubePrivacyStatus = z.infer<typeof YoutubePrivacyStatusSchema>;

export function isValidIanaTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const YoutubeMetadataSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Video title is required')
      .max(100, 'YouTube title cannot exceed 100 characters')
      .refine((v) => !/[<>]/.test(v), 'YouTube title cannot contain < or > characters'),
    description: z
      .string()
      .trim()
      .max(5000, 'YouTube description cannot exceed 5000 characters')
      .refine((v) => new TextEncoder().encode(v).byteLength <= 5000, 'YouTube description exceeds 5000 UTF-8 bytes')
      .refine((v) => !/[<>]/.test(v), 'YouTube description cannot contain < or > characters')
      .default(''),
    tags: z
      .array(
        z
          .string()
          .trim()
          .min(1)
          .max(100)
          .refine((v) => !/[<>]/.test(v), 'Tag cannot contain < or > characters')
      )
      .max(30)
      .default([])
      .refine((tags) => tags.join(',').length <= 500, 'Combined YouTube tags cannot exceed 500 characters'),
    categoryId: z
      .string()
      .trim()
      .regex(/^\d{1,3}$/, 'categoryId must be a valid numeric YouTube category ID')
      .default('27'),
    defaultLanguage: z
      .string()
      .trim()
      .regex(/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/, 'defaultLanguage must be a valid BCP-47 tag')
      .default('en'),
    privacyStatus: YoutubePrivacyStatusSchema,
    publishAt: z.string().datetime({ offset: true }).nullable().optional(),
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .refine(isValidIanaTimezone, 'Invalid IANA timezone identifier')
      .default('Asia/Kolkata'),
    thumbnailAssetId: z.string().uuid().nullable().optional(),
    playlistId: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{8,64}$/)
      .nullable()
      .optional(),
    madeForKids: z.boolean().default(false)
  })
  .superRefine((data, ctx) => {
    if (data.publishAt && data.privacyStatus !== 'private') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['publishAt'],
        message: 'YouTube Data API v3 requires privacyStatus="private" when publishAt is specified'
      });
    }
  });

export type YoutubeMetadataInput = z.infer<typeof YoutubeMetadataSchema>;

export const AutopilotTimeWindowSchema = z
  .object({
    daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1).max(7),
    startHourLocal: z.number().int().min(0).max(23),
    endHourLocal: z.number().int().min(1).max(24),
    timezone: z.string().trim().refine(isValidIanaTimezone, 'Invalid IANA timezone').default('Asia/Kolkata')
  })
  .refine((w) => w.endHourLocal > w.startHourLocal, {
    message: 'endHourLocal must be greater than startHourLocal'
  });

export const AutopilotPolicySchema = z.object({
  enabled: z.boolean().default(false),
  maxVideosPerDay: z.number().int().min(1).max(5).default(1),
  maxVideosPerWeek: z.number().int().min(1).max(21).default(3),
  permittedWindows: z
    .array(AutopilotTimeWindowSchema)
    .max(7)
    .default([{ daysOfWeek: [1, 3, 5], startHourLocal: 17, endHourLocal: 21, timezone: 'Asia/Kolkata' }]),
  defaultLanguage: z.string().trim().min(2).max(15).default('en'),
  allowedTopics: z.array(z.string().trim().min(1).max(160)).max(50).default([]),
  defaultVisibility: z.enum(['private', 'unlisted', 'public']).default('private'),
  failureBehavior: z.enum(['pause_autopilot', 'block_and_notify', 'retry_then_pause']).default('pause_autopilot'),
  approvalExceptions: z
    .object({
      requireManualForPublic: z.boolean().default(true),
      requireManualForNewTopics: z.boolean().default(true),
      maxAutoPublishDurationSec: z.number().int().min(30).max(3600).default(900)
    })
    .default({}),
  pausedReason: z.string().trim().max(300).nullable().optional()
});

export type AutopilotPolicy = z.infer<typeof AutopilotPolicySchema>;

export const CreateUploadJobSchema = z.object({
  renderJobId: z.string().uuid(),
  publishingMode: z.enum(['approval', 'autopilot']).default('approval'),
  metadata: YoutubeMetadataSchema,
  idempotencyKey: z.string().trim().min(3).max(120)
});
export type CreateUploadJobInput = z.infer<typeof CreateUploadJobSchema>;

export const UpdateUploadMetadataSchema = z.object({
  metadata: YoutubeMetadataSchema
});

export const SchedulePublicationSchema = z.object({
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'scheduledDate must be YYYY-MM-DD'),
  scheduledTime: z.string().regex(/^\d{2}:\d{2}$/, 'scheduledTime must be HH:mm (24h)'),
  timezone: z.string().trim().refine(isValidIanaTimezone, 'Invalid IANA timezone')
});

export const ApproveUploadSchema = z.object({
  confirmedSummary: z.literal(true, {
    errorMap: () => ({ message: 'Explicit pre-upload summary confirmation (confirmedSummary: true) is required' })
  }),
  expectedMetadataRevision: z.number().int().min(1).optional()
});

export const TriggerUploadExecutionSchema = z.object({
  chunkSizeBytes: z.number().int().min(262_144).max(16 * 1024 * 1024).default(1024 * 1024),
  queueOnly: z.boolean().default(false),
  approvalToken: z.string().trim().min(16).max(256).optional()
});

export interface UploadPreconditionCheck {
  code: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface UploadPreconditionReport {
  eligible: boolean;
  checks: UploadPreconditionCheck[];
  blockingReasons: string[];
}

export type PublicationScheduleState =
  | 'pending_upload'
  | 'scheduled_on_youtube'
  | 'published'
  | 'paused'
  | 'failed'
  | 'cancelled';

export interface YoutubeUploadJobRecord {
  id: string;
  userId: string;
  channelId: string;
  verifiedYoutubeChannelId: string | null;
  projectId: string;
  renderJobId: string;
  outputAssetId: string;
  thumbnailAssetId: string | null;
  taskId: string | null;
  idempotencyKey: string;
  state: UploadJobState;
  publishingMode: 'approval' | 'autopilot';
  metadata: YoutubeMetadataInput;
  metadataRevision: number;
  approvedByUserId: string | null;
  approvedAt: string | null;
  approvalSnapshotHash: string | null;
  approvalTokenUsedAt: string | null;
  youtubeVideoId: string | null;
  hasResumableSession: boolean;
  bytesUploaded: number;
  totalBytes: number;
  chunkSizeBytes: number;
  privacyStatus: YoutubePrivacyStatus;
  scheduledPublishAt: string | null;
  timezone: string;
  verificationEvidence: Record<string, unknown> | null;
  workerId: string | null;
  leaseExpiresAt: string | null;
  retryCount: number;
  maxRetries: number;
  errorCode: string | null;
  errorMessage: string | null;
  paused: boolean;
  stateHistory: Array<{ from: UploadJobState | null; to: UploadJobState; at: string; actor: string; note?: string }>;
  isLiveYoutubeVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface YoutubePublicationScheduleRecord {
  id: string;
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
  retryCount: number;
  lastCheckedAt: string | null;
  verificationNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface YoutubeUploadAttemptRecord {
  id: string;
  uploadJobId: string;
  attemptNumber: number;
  workerId: string | null;
  startedAt: string;
  finishedAt: string | null;
  bytesTransferred: number;
  totalBytes: number;
  httpStatus: number | null;
  status: 'running' | 'interrupted' | 'completed' | 'failed';
  errorCode: string | null;
  errorMessage: string | null;
}

export interface YoutubeUploadEventRecord {
  id: string;
  uploadJobId: string;
  fromState: UploadJobState | null;
  toState: UploadJobState;
  actor: string;
  note: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface YoutubeQuotaSummary {
  provider: string;
  generalDailyUnitsUsed: number;
  generalDailyUnitsLimit: number;
  uploadCallsToday: number;
  uploadDailyBucketLimit: number;
  failedUploadAttemptsToday: number;
  quotaExhausted: boolean;
  quotaWindowStartIso: string;
  nextResetAtIso: string;
}

// Phase 7.1: Compliance, User Consent & Data Retention / Deletion Contracts
export const DATA_DELETION_CATEGORIES = [
  'channel_profile',
  'analytics_data',
  'channel_memory',
  'scripts_and_projects',
  'media_and_video_assets',
  'publishing_history',
  'oauth_tokens'
] as const;

export type DataDeletionCategory = (typeof DATA_DELETION_CATEGORIES)[number];
export const DataDeletionCategorySchema = z.enum(DATA_DELETION_CATEGORIES);

export const ConsentAcceptanceInputSchema = z.object({
  channelId: z.string().uuid().nullable().optional(),
  youtubeTosAccepted: z.literal(true, {
    errorMap: () => ({ message: 'Must accept YouTube Terms of Service (https://www.youtube.com/t/terms)' })
  }),
  googlePrivacyAccepted: z.literal(true, {
    errorMap: () => ({ message: 'Must acknowledge Google Privacy Policy (https://policies.google.com/privacy)' })
  }),
  appPrivacyAccepted: z.literal(true, {
    errorMap: () => ({ message: 'Must accept AutoTube AI Privacy Policy & Terms of Service' })
  }),
  dataScopeAcknowledged: z.literal(true, {
    errorMap: () => ({ message: 'Must acknowledge YouTube API data collection, encryption, and provider disclosure' })
  }),
  singleOwnerPersonalAppAcknowledged: z.literal(true, {
    errorMap: () => ({ message: 'Must acknowledge V1 personal single-owner YouTube API project restrictions' })
  }),
  requestedScopes: z.array(z.string().trim().min(1).max(200)).min(1).max(10).default([YOUTUBE_READONLY_SCOPE]),
  uploadPermissionGranted: z.boolean().default(false),
  publishingMode: z.enum(['approval', 'autopilot']).default('approval'),
  defaultVisibility: YoutubePrivacyStatusSchema.default('private'),
  scheduledPublishingAcknowledged: z.boolean().default(true),
  retentionDays: z.number().int().min(7).max(3650).default(90)
});

export type ConsentAcceptanceInput = z.infer<typeof ConsentAcceptanceInputSchema>;

export interface UserConsentRecord {
  id: string;
  userId: string;
  channelId: string | null;
  policyVersion: string;
  youtubeTosAccepted: boolean;
  googlePrivacyAccepted: boolean;
  appPrivacyAccepted: boolean;
  dataScopeAcknowledged: boolean;
  singleOwnerPersonalAppAcknowledged: boolean;
  requestedScopes: string[];
  uploadPermissionGranted: boolean;
  publishingMode: 'approval' | 'autopilot';
  defaultVisibility: YoutubePrivacyStatus;
  scheduledPublishingAcknowledged: boolean;
  retentionDays: number;
  consentHistory: Array<{
    policyVersion: string;
    consentedAt: string;
    requestedScopes: string[];
    uploadPermissionGranted: boolean;
    publishingMode: 'approval' | 'autopilot';
    retentionDays: number;
  }>;
  consentedAt: string;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const DeleteOwnerDataInputSchema = z.object({
  channelId: z.string().uuid().optional(),
  categories: z.array(DataDeletionCategorySchema).min(1).max(7),
  confirmPhrase: z.literal(DATA_DELETION_CONFIRM_PHRASE, {
    errorMap: () => ({ message: `Confirmation phrase must equal "${DATA_DELETION_CONFIRM_PHRASE}"` })
  }),
  reason: z.string().trim().min(3).max(300).optional()
});

export type DeleteOwnerDataInput = z.infer<typeof DeleteOwnerDataInputSchema>;

export interface PrivacyInventorySummary {
  channelsCount: number;
  verifiedConnectedChannelsCount: number;
  analyticsCount: number;
  channelMemoryCount: number;
  scriptsAndProjectsCount: number;
  mediaAssetsCount: number;
  renderJobsCount: number;
  uploadJobsCount: number;
  schedulesCount: number;
  activeUploadLockCount: number;
  storedOAuthTokenChannelsCount: number;
  retainedSecurityAuditCount: number;
  retentionDays: number;
}

export interface DataDeletionResult {
  deletedCategories: DataDeletionCategory[];
  counts: Record<string, number>;
  remoteTokenRevocations: Array<{ channelId: string; remoteRevoked: boolean }>;
  preservedAuditEventsCount: number;
  externalDeletionLimitation: string;
}
