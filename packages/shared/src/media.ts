import { z } from 'zod';

export const MEDIA_ASSET_TYPES = ['audio', 'visual', 'subtitle'] as const;
export const MediaAssetTypeSchema = z.enum(MEDIA_ASSET_TYPES);
export type MediaAssetType = z.infer<typeof MediaAssetTypeSchema>;

export const MEDIA_ASSET_ORIGINS = [
  'AI_GENERATED',
  'OWNER_UPLOADED',
  'ORIGINAL_FIXTURE',
  'EXTERNAL_LICENSED',
  'UNAVAILABLE'
] as const;
export const MediaAssetOriginSchema = z.enum(MEDIA_ASSET_ORIGINS);
export type MediaAssetOrigin = z.infer<typeof MediaAssetOriginSchema>;

export const MEDIA_JOB_TYPES = ['voice', 'visual', 'subtitle'] as const;
export const MediaJobTypeSchema = z.enum(MEDIA_JOB_TYPES);
export type MediaJobType = z.infer<typeof MediaJobTypeSchema>;

export const MEDIA_JOB_STATES = [
  'QUEUED',
  'PLANNED',
  'PROCESSING',
  'VALIDATING',
  'READY',
  'FAILED',
  'BLOCKED',
  'CANCELLED'
] as const;
export const MediaJobStateSchema = z.enum(MEDIA_JOB_STATES);
export type MediaJobState = z.infer<typeof MediaJobStateSchema>;

const ALLOWED_MEDIA_JOB_TRANSITIONS: Record<MediaJobState, ReadonlyArray<MediaJobState>> = {
  QUEUED: ['PLANNED', 'PROCESSING', 'BLOCKED', 'FAILED', 'CANCELLED'],
  PLANNED: ['PROCESSING', 'BLOCKED', 'FAILED', 'CANCELLED'],
  PROCESSING: ['VALIDATING', 'FAILED', 'BLOCKED', 'CANCELLED'],
  VALIDATING: ['READY', 'FAILED', 'BLOCKED', 'CANCELLED'],
  READY: [],
  FAILED: ['QUEUED', 'CANCELLED'],
  BLOCKED: ['QUEUED', 'CANCELLED'],
  CANCELLED: []
};

export function canTransitionMediaJobState(from: MediaJobState, to: MediaJobState): boolean {
  if (from === to) return true;
  return ALLOWED_MEDIA_JOB_TRANSITIONS[from].includes(to);
}

export function assertValidMediaJobTransition(from: MediaJobState, to: MediaJobState): void {
  if (!canTransitionMediaJobState(from, to)) {
    throw new Error(`Invalid media job state transition: ${from} -> ${to}`);
  }
}

export const AUDIO_FORMATS = ['wav', 'mp3'] as const;
export const AudioFormatSchema = z.enum(AUDIO_FORMATS);
export type AudioFormat = z.infer<typeof AudioFormatSchema>;

export const VISUAL_FORMATS = ['png', 'jpeg', 'webp', 'svg'] as const;
export const VisualFormatSchema = z.enum(VISUAL_FORMATS);
export type VisualFormat = z.infer<typeof VisualFormatSchema>;

export const SUBTITLE_FORMATS = ['srt', 'vtt'] as const;
export const SubtitleFormatSchema = z.enum(SUBTITLE_FORMATS);
export type SubtitleFormat = z.infer<typeof SubtitleFormatSchema>;

export const MediaProviderAvailabilitySchema = z.enum([
  'READY',
  'BLOCKED',
  'DISABLED_PENDING_COMPLIANCE',
  'UNAVAILABLE',
  'MOCK_TEST_ONLY'
]);
export type MediaProviderAvailability = z.infer<typeof MediaProviderAvailabilitySchema>;

export const MediaProviderErrorCodeSchema = z.enum([
  'VOICE_PROVIDER_NOT_CONFIGURED',
  'VISUAL_PROVIDER_NOT_CONFIGURED',
  'SUBTITLE_ASR_NOT_CONFIGURED',
  'MEDIA_PROVIDER_UNAVAILABLE',
  'MEDIA_VALIDATION_FAILED',
  'MIME_SPOOF_DETECTED',
  'UNSAFE_SVG_REJECTED',
  'MEDIA_FILE_TOO_LARGE',
  'STORAGE_QUOTA_EXCEEDED',
  'UNSAFE_STORAGE_PATH',
  'INVALID_SUBTITLE_TIMING',
  'JOB_TIMEOUT'
]);
export type MediaProviderErrorCode = z.infer<typeof MediaProviderErrorCodeSchema>;

export interface MediaProviderDescriptor {
  providerId: string;
  name: string;
  kind: 'voice' | 'visual' | 'subtitle' | 'audio_processing' | 'validation';
  availabilityState: MediaProviderAvailability;
  costPolicy: 'INR_0_FREE_ONLY';
  supportedFormats: string[];
  supportedLanguagesOrTypes: string[];
  resourceRequirements: {
    requiresFfmpeg: boolean;
    requiresCloudWorker: boolean;
    maxSingleFileBytes: number;
    estimatedMemoryMb: number;
  };
  executionTimeoutMs: number;
  errorStates: MediaProviderErrorCode[];
  verificationRequirements: string[];
  note: string;
}

export const VoiceGenerationInputSchema = z.object({
  projectId: z.string().uuid(),
  scriptVersionId: z.string().uuid().nullable().optional(),
  storyboardId: z.string().uuid().nullable().optional(),
  sceneId: z.string().trim().min(1).max(64),
  narrationText: z.string().trim().min(2).max(8000),
  language: z.string().trim().min(2).max(60).default('English'),
  voiceIdentity: z.string().trim().min(1).max(120).default('default_unconfigured'),
  format: AudioFormatSchema.default('wav'),
  targetSampleRateHz: z.number().int().min(8000).max(96000).default(44100),
  idempotencyKey: z.string().trim().min(4).max(128),
  fixtureMode: z.boolean().default(false)
});
export type VoiceGenerationInput = z.infer<typeof VoiceGenerationInputSchema>;

export interface VoiceGenerationOutput {
  ok: boolean;
  providerId: string;
  origin: MediaAssetOrigin;
  audioBuffer?: Uint8Array;
  mimeType?: string;
  fileExtension?: AudioFormat;
  durationMs?: number;
  sampleRateHz?: number;
  channels?: number;
  errorCode?: MediaProviderErrorCode;
  message?: string;
}

export const VisualGenerationInputSchema = z.object({
  projectId: z.string().uuid(),
  storyboardId: z.string().uuid().nullable().optional(),
  sceneId: z.string().trim().min(1).max(64),
  prompt: z.string().trim().min(5).max(1500),
  assetRole: z.enum(['illustration', 'diagram', 'chart', 'background', 'text_card', 'thumbnail_source']).default('illustration'),
  format: VisualFormatSchema.default('png'),
  width: z.number().int().min(64).max(4096).default(1280),
  height: z.number().int().min(64).max(4096).default(720),
  idempotencyKey: z.string().trim().min(4).max(128),
  fixtureMode: z.boolean().default(false)
});
export type VisualGenerationInput = z.infer<typeof VisualGenerationInputSchema>;

export interface VisualGenerationOutput {
  ok: boolean;
  providerId: string;
  origin: MediaAssetOrigin;
  imageBuffer?: Uint8Array;
  mimeType?: string;
  fileExtension?: VisualFormat;
  width?: number;
  height?: number;
  errorCode?: MediaProviderErrorCode;
  message?: string;
}

export const SubtitleCueSchema = z.object({
  index: z.number().int().min(1),
  startMs: z.number().int().min(0),
  endMs: z.number().int().min(1),
  text: z.string().trim().min(1).max(500)
});
export type SubtitleCue = z.infer<typeof SubtitleCueSchema>;

export const PrepareSubtitleInputSchema = z.object({
  projectId: z.string().uuid(),
  scriptVersionId: z.string().uuid().nullable().optional(),
  storyboardId: z.string().uuid().nullable().optional(),
  sceneId: z.string().trim().min(1).max(64).default('full_video'),
  title: z.string().trim().min(2).max(200).default('Subtitles'),
  format: SubtitleFormatSchema.default('srt'),
  language: z.string().trim().min(2).max(60).default('English'),
  origin: z.enum(['OWNER_UPLOADED', 'ORIGINAL_FIXTURE']).default('OWNER_UPLOADED'),
  narrationDurationMs: z.number().int().min(500).max(3_600_000).optional(),
  cues: z.array(SubtitleCueSchema).min(1).max(500).optional(),
  rawContent: z.string().min(5).max(512_000).optional(),
  useStoryboardScenes: z.boolean().default(false),
  license: z.string().trim().min(2).max(160).default('Owner original / project script')
});
export type PrepareSubtitleInput = z.infer<typeof PrepareSubtitleInputSchema>;

export const UpdateSubtitleAssetSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  format: SubtitleFormatSchema.optional(),
  language: z.string().trim().min(2).max(60).optional(),
  rawContent: z.string().min(5).max(512_000),
  narrationDurationMs: z.number().int().min(500).max(3_600_000).optional()
});

export interface SubtitleValidationReport {
  valid: boolean;
  format: SubtitleFormat;
  encoding: 'utf-8';
  cueCount: number;
  totalDurationMs: number;
  containsDevanagari: boolean;
  overlaps: Array<{ prevIndex: number; nextIndex: number }>;
  durationMismatchMs: number | null;
  errors: string[];
  warnings: string[];
}

export interface AudioNormalizationMetadata {
  integratedLufsEstimate: number | null;
  peakDbfs: number | null;
  rmsDbfs: number | null;
  targetLufs: number;
  recommendedGainDb: number | null;
  measuredVia: 'pcm_header_scan' | 'ffmpeg_volumedetect' | 'unavailable';
}

export interface MediaValidationReport {
  valid: boolean;
  mediaType: MediaAssetType;
  detectedMimeType: string | null;
  declaredMimeType: string | null;
  declaredExtension: string | null;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  sampleRateHz: number | null;
  channels: number | null;
  bitsPerSample: number | null;
  sanitizedSvg: boolean;
  subtitleValidation?: SubtitleValidationReport;
  normalization?: AudioNormalizationMetadata;
  errors: string[];
  warnings: string[];
  validatedAt: string;
}

export const UploadMediaAssetSchema = z.object({
  projectId: z.string().uuid(),
  scriptVersionId: z.string().uuid().nullable().optional(),
  storyboardId: z.string().uuid().nullable().optional(),
  sceneId: z.string().trim().min(1).max(64),
  mediaType: MediaAssetTypeSchema,
  assetRole: z.string().trim().min(2).max(64).default('scene_asset'),
  title: z.string().trim().min(2).max(200),
  filename: z.string().trim().min(3).max(200),
  declaredMimeType: z.string().trim().min(3).max(120),
  contentBase64: z.string().min(4).max(6_500_000),
  origin: z.enum(['OWNER_UPLOADED', 'ORIGINAL_FIXTURE', 'EXTERNAL_LICENSED']).default('OWNER_UPLOADED'),
  sourceUrl: z.string().trim().url().max(600).nullable().optional(),
  license: z.string().trim().min(2).max(200),
  language: z.string().trim().min(2).max(60).nullable().optional(),
  voiceIdentity: z.string().trim().min(1).max(120).nullable().optional(),
  metadata: z.record(z.unknown()).default({})
});
export type UploadMediaAssetInput = z.infer<typeof UploadMediaAssetSchema>;

export interface MediaJobStateHistoryEntry {
  from: MediaJobState | null;
  to: MediaJobState;
  at: string;
  actor: string;
  note?: string;
}

export interface MediaAssetRecord {
  id: string;
  userId: string;
  channelId: string;
  projectId: string;
  scriptVersionId: string | null;
  storyboardId: string | null;
  sceneId: string;
  mediaType: MediaAssetType;
  assetRole: string;
  title: string;
  storageProvider: string;
  objectKey: string;
  storageObjectId: string | null;
  mimeType: string;
  fileExtension: string;
  sizeBytes: number;
  checksumSha256: string;
  origin: MediaAssetOrigin;
  providerId: string;
  sourceUrl: string | null;
  license: string;
  retrievedAt: string | null;
  language: string | null;
  voiceIdentity: string | null;
  durationMs: number | null;
  sampleRateHz: number | null;
  channels: number | null;
  normalizationMeta: AudioNormalizationMetadata | null;
  width: number | null;
  height: number | null;
  subtitleFormat: SubtitleFormat | null;
  encoding: string | null;
  cueCount: number | null;
  validationStatus: 'pending' | 'valid' | 'invalid';
  validationReport: MediaValidationReport | null;
  status: 'ready' | 'pending' | 'invalid' | 'deleted';
  metadata: Record<string, unknown>;
  expiresAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MediaJobRecord {
  id: string;
  userId: string;
  channelId: string;
  projectId: string;
  scriptVersionId: string | null;
  storyboardId: string | null;
  sceneId: string;
  taskId: string | null;
  jobType: MediaJobType;
  state: MediaJobState;
  idempotencyKey: string;
  providerId: string;
  requestedFormat: string;
  requestedLanguage: string | null;
  inputPayload: Record<string, unknown>;
  outputAssetId: string | null;
  retryCount: number;
  maxRetries: number;
  leaseOwner: string | null;
  leaseExpiresAt: string | null;
  timeoutSec: number;
  errorCode: string | null;
  errorMessage: string | null;
  verificationReport: Record<string, unknown> | null;
  stateHistory: MediaJobStateHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface MediaGenerationHistoryRecord {
  id: string;
  userId: string;
  channelId: string;
  projectId: string;
  mediaJobId: string | null;
  mediaAssetId: string | null;
  operation: string;
  providerId: string;
  origin: MediaAssetOrigin;
  status: string;
  details: Record<string, unknown>;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface StorageUsageSummary {
  provider: string;
  activeBytes: number;
  maxTotalBytes: number;
  maxSingleFileBytes: number;
  objectCount: number;
  utilizationPct: number;
  quotaExceeded: boolean;
  pausedReason: string | null;
}

export const WorkerMediaJobLeaseSchema = z.object({
  workerId: z.string().trim().min(3).max(120),
  leaseSeconds: z.number().int().min(30).max(3600).default(300)
});

export const WorkerMediaJobHeartbeatSchema = z.object({
  workerId: z.string().trim().min(3).max(120),
  leaseSeconds: z.number().int().min(30).max(3600).default(300),
  progressNote: z.string().trim().max(300).optional()
});

export const WorkerMediaJobCompleteSchema = z.object({
  workerId: z.string().trim().min(3).max(120),
  state: z.enum(['READY', 'FAILED', 'BLOCKED']),
  outputAssetId: z.string().uuid().nullable().optional(),
  retryable: z.boolean().default(false),
  errorCode: z.string().trim().max(80).nullable().optional(),
  errorMessage: z.string().trim().max(1000).nullable().optional(),
  verificationReport: z.record(z.unknown()).default({})
});
