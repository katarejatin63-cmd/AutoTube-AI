import { z } from 'zod';
import { MediaAssetOriginSchema, MediaJobStateSchema, type MediaJobState, type MediaJobStateHistoryEntry } from './media.js';

export const RenderFormatSchema = z.enum(['landscape', 'vertical']);
export type RenderFormat = z.infer<typeof RenderFormatSchema>;

export const RenderProfileNameSchema = z.enum(['eco', 'standard']);
export type RenderProfileName = z.infer<typeof RenderProfileNameSchema>;

export const RenderTransitionSchema = z.enum(['none', 'fade', 'crossfade']);
export type RenderTransition = z.infer<typeof RenderTransitionSchema>;

export const SceneMotionSchema = z.enum(['static', 'zoom_in', 'zoom_out', 'pan_left', 'pan_right']);
export type SceneMotion = z.infer<typeof SceneMotionSchema>;

export const SubtitleStylePresetSchema = z.enum(['clean_bottom', 'bold_box', 'shorts_center']);
export type SubtitleStylePreset = z.infer<typeof SubtitleStylePresetSchema>;

export const RenderOutputOriginSchema = z.enum([
  'ORIGINAL_FIXTURE',
  'OWNER_UPLOADED',
  'MIXED_SOURCE',
  'EXTERNAL_LICENSED',
  'AI_GENERATED'
]);
export type RenderOutputOrigin = z.infer<typeof RenderOutputOriginSchema>;

export interface RenderProfileSpec {
  name: RenderProfileName;
  label: string;
  landscape: { width: number; height: number };
  vertical: { width: number; height: number };
  fps: number;
  videoCodec: 'libx264';
  audioCodec: 'aac';
  crf: number;
  preset: 'ultrafast' | 'superfast' | 'veryfast' | 'faster';
  threads: number;
  audioBitrate: string;
  maxDurationSec: number;
  maxInputAssetBytes: number;
  maxOutputBytes: number;
  maxConcurrentJobs: number;
  timeoutSec: number;
  estimatedMemoryMb: number;
}

export const RENDER_PROFILES: Record<RenderProfileName, RenderProfileSpec> = {
  eco: {
    name: 'eco',
    label: 'ECO (Free-Tier Safe CPU)',
    landscape: { width: 1280, height: 720 },
    vertical: { width: 720, height: 1280 },
    fps: 30,
    videoCodec: 'libx264',
    audioCodec: 'aac',
    crf: 28,
    preset: 'veryfast',
    threads: 2,
    audioBitrate: '96k',
    maxDurationSec: 300,
    maxInputAssetBytes: 25 * 1024 * 1024,
    maxOutputBytes: 45 * 1024 * 1024,
    maxConcurrentJobs: 1,
    timeoutSec: 300,
    estimatedMemoryMb: 768
  },
  standard: {
    name: 'standard',
    label: 'STANDARD (1080p Controlled CPU)',
    landscape: { width: 1920, height: 1080 },
    vertical: { width: 1080, height: 1920 },
    fps: 30,
    videoCodec: 'libx264',
    audioCodec: 'aac',
    crf: 23,
    preset: 'faster',
    threads: 2,
    audioBitrate: '128k',
    maxDurationSec: 900,
    maxInputAssetBytes: 50 * 1024 * 1024,
    maxOutputBytes: 500 * 1024 * 1024,
    maxConcurrentJobs: 1,
    timeoutSec: 900,
    estimatedMemoryMb: 1536
  }
};

export const RenderSceneSpecSchema = z.object({
  sceneId: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/),
  order: z.number().int().min(0).max(200),
  visualAssetId: z.string().uuid(),
  audioAssetId: z.string().uuid().nullable().optional(),
  durationSec: z.number().min(1).max(300),
  motion: SceneMotionSchema.default('static'),
  onScreenText: z.string().trim().max(160).nullable().optional(),
  transition: RenderTransitionSchema.default('fade'),
  transitionDurationSec: z.number().min(0).max(2).default(0.4),
  subtitleRef: z.string().trim().max(120).nullable().optional(),
  assetOrigin: MediaAssetOriginSchema.default('OWNER_UPLOADED')
});
export type RenderSceneSpec = z.infer<typeof RenderSceneSpecSchema>;

export const RenderAudioConfigSchema = z.object({
  allowSilentPreview: z.boolean().default(false),
  backgroundMusicAssetId: z.string().uuid().nullable().optional(),
  backgroundMusicVolume: z.number().min(0).max(0.35).default(0.12),
  normalizeLoudness: z.boolean().default(true),
  targetLufs: z.number().min(-24).max(-10).default(-16),
  fadeInSec: z.number().min(0).max(5).default(0.3),
  fadeOutSec: z.number().min(0).max(5).default(0.5)
});
export type RenderAudioConfig = z.infer<typeof RenderAudioConfigSchema>;

export const RenderSubtitleConfigSchema = z.object({
  subtitleAssetId: z.string().uuid().nullable().optional(),
  burnIn: z.boolean().default(true),
  keepSidecar: z.boolean().default(true),
  style: SubtitleStylePresetSchema.default('clean_bottom'),
  fontName: z.string().trim().max(80).nullable().optional(),
  language: z.string().trim().min(2).max(60).default('English'),
  marginV: z.number().int().min(10).max(300).optional()
});
export type RenderSubtitleConfig = z.infer<typeof RenderSubtitleConfigSchema>;

export const RenderBrandingConfigSchema = z.object({
  channelWatermarkText: z.string().trim().max(80).nullable().optional(),
  showTitleCard: z.boolean().default(false),
  accentColorHex: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default('#6366f1')
});
export type RenderBrandingConfig = z.infer<typeof RenderBrandingConfigSchema>;

export const RenderThumbnailConfigSchema = z.object({
  extractPoster: z.boolean().default(true),
  sceneId: z.string().trim().max(64).nullable().optional(),
  offsetSec: z.number().min(0).max(3600).optional()
});
export type RenderThumbnailConfig = z.infer<typeof RenderThumbnailConfigSchema>;

export const RenderManifestSchema = z.object({
  version: z.literal('1.0').default('1.0'),
  projectId: z.string().uuid(),
  channelId: z.string().uuid(),
  storyboardId: z.string().uuid().nullable().optional(),
  scriptVersionId: z.string().uuid().nullable().optional(),
  format: RenderFormatSchema,
  profile: RenderProfileNameSchema,
  resolution: z.object({
    width: z.number().int().min(320).max(3840),
    height: z.number().int().min(320).max(3840)
  }),
  fps: z.number().int().min(15).max(60).default(30),
  scenes: z.array(RenderSceneSpecSchema).min(1).max(60),
  audio: RenderAudioConfigSchema,
  subtitles: RenderSubtitleConfigSchema,
  branding: RenderBrandingConfigSchema,
  thumbnail: RenderThumbnailConfigSchema,
  resourceLimits: z.object({
    maxDurationSec: z.number().int().min(5).max(1800),
    maxInputAssetBytes: z.number().int().min(1024).max(100 * 1024 * 1024),
    maxOutputBytes: z.number().int().min(1024).max(600 * 1024 * 1024),
    timeoutSec: z.number().int().min(30).max(1800),
    maxConcurrentJobs: z.number().int().min(1).max(2)
  }),
  totalExpectedDurationSec: z.number().min(1).max(1800),
  outputOrigin: RenderOutputOriginSchema
});
export type RenderManifest = z.infer<typeof RenderManifestSchema>;

export const CreateRenderJobSchema = z.object({
  projectId: z.string().uuid(),
  storyboardId: z.string().uuid().nullable().optional(),
  scriptVersionId: z.string().uuid().nullable().optional(),
  format: RenderFormatSchema.default('landscape'),
  profile: RenderProfileNameSchema.default('eco'),
  resolution: z
    .object({
      width: z.number().int().min(320).max(3840),
      height: z.number().int().min(320).max(3840)
    })
    .optional(),
  fps: z.union([z.literal(24), z.literal(25), z.literal(30)]).default(30),
  scenes: z
    .array(
      z.object({
        sceneId: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/),
        order: z.number().int().min(0).max(200),
        visualAssetId: z.string().uuid(),
        audioAssetId: z.string().uuid().nullable().optional(),
        durationSec: z.number().min(1).max(300),
        motion: SceneMotionSchema.default('static'),
        onScreenText: z.string().trim().max(160).nullable().optional(),
        transition: RenderTransitionSchema.default('fade'),
        transitionDurationSec: z.number().min(0).max(2).default(0.4),
        subtitleRef: z.string().trim().max(120).nullable().optional()
      })
    )
    .min(1)
    .max(60),
  audio: RenderAudioConfigSchema.default({
    allowSilentPreview: false,
    backgroundMusicVolume: 0.12,
    normalizeLoudness: true,
    targetLufs: -16,
    fadeInSec: 0.3,
    fadeOutSec: 0.5
  }),
  subtitles: RenderSubtitleConfigSchema.default({
    burnIn: true,
    keepSidecar: true,
    style: 'clean_bottom',
    language: 'English'
  }),
  branding: RenderBrandingConfigSchema.default({
    showTitleCard: false,
    accentColorHex: '#6366f1'
  }),
  thumbnail: RenderThumbnailConfigSchema.default({
    extractPoster: true
  }),
  idempotencyKey: z.string().trim().min(4).max(128)
});
export type CreateRenderJobInput = z.infer<typeof CreateRenderJobSchema>;

export interface FfprobeQaCheck {
  name: string;
  passed: boolean;
  expected: string;
  actual: string;
  message: string;
}

export interface FfprobeQaReport {
  passed: boolean;
  fileExists: boolean;
  sizeBytes: number;
  containerFormat: string | null;
  hasVideoStream: boolean;
  hasAudioStream: boolean;
  videoCodec: string | null;
  audioCodec: string | null;
  width: number;
  height: number;
  aspectRatio: string;
  fps: number;
  durationSec: number;
  audioDurationSec: number | null;
  avSyncDriftSec: number | null;
  expectedWidth: number;
  expectedHeight: number;
  expectedDurationSec: number;
  durationDriftSec: number;
  subtitleExpected: boolean;
  subtitleFontResolved: string | null;
  subtitleLanguage: string | null;
  hindiFontVerified: boolean;
  sha256: string | null;
  checks: FfprobeQaCheck[];
  errors: string[];
  warnings: string[];
  probedAt: string;
}

export interface RenderResourceUsage {
  wallTimeMs: number;
  ffmpegVersion: string | null;
  encoderUsed: string | null;
  audioEncoderUsed: string | null;
  cpuThreads: number;
  peakTempBytes: number;
  outputBytes: number;
  executionEnvironment: string;
  isRemoteCloudExecution: boolean;
}

export interface RenderJobRecord {
  id: string;
  userId: string;
  channelId: string;
  projectId: string;
  taskId: string | null;
  idempotencyKey: string;
  state: MediaJobState;
  profile: RenderProfileName;
  format: RenderFormat;
  outputOrigin: RenderOutputOrigin;
  manifest: RenderManifest;
  inputAssetIds: string[];
  workerId: string | null;
  leaseExpiresAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  renderDurationMs: number | null;
  outputAssetId: string | null;
  outputStorageObjectId: string | null;
  outputObjectKey: string | null;
  outputChecksumSha256: string | null;
  previewAssetId: string | null;
  thumbnailAssetId: string | null;
  subtitleSidecarAssetId: string | null;
  ffprobeReport: FfprobeQaReport | null;
  resourceUsage: RenderResourceUsage | null;
  retryCount: number;
  maxRetries: number;
  errorCode: string | null;
  errorMessage: string | null;
  stateHistory: MediaJobStateHistoryEntry[];
  isRemoteCloudVerified: boolean;
  stageLabel: string;
  createdAt: string;
  updatedAt: string;
}

export const WorkerRenderJobLeaseSchema = z.object({
  workerId: z.string().trim().min(3).max(120),
  leaseSeconds: z.number().int().min(60).max(3600).default(900)
});

export const WorkerRenderJobHeartbeatSchema = z.object({
  workerId: z.string().trim().min(3).max(120),
  leaseSeconds: z.number().int().min(60).max(3600).default(900),
  stageLabel: z.string().trim().min(2).max(120).optional()
});

export const WorkerRenderOutputUploadSchema = z.object({
  workerId: z.string().trim().min(3).max(120),
  kind: z.enum(['rendered_video', 'video_preview', 'thumbnail', 'subtitle_sidecar']),
  filename: z.string().trim().min(3).max(120),
  mimeType: z.enum(['video/mp4', 'image/png', 'application/x-subrip', 'text/vtt']),
  checksumSha256: z.string().trim().regex(/^[0-9a-f]{64}$/),
  contentBase64: z.string().min(4)
});

export const WorkerRenderJobCompleteSchema = z.object({
  workerId: z.string().trim().min(3).max(120),
  state: z.enum(['READY', 'FAILED', 'BLOCKED']),
  retryable: z.boolean().default(false),
  outputAssetId: z.string().uuid().nullable().optional(),
  previewAssetId: z.string().uuid().nullable().optional(),
  thumbnailAssetId: z.string().uuid().nullable().optional(),
  subtitleSidecarAssetId: z.string().uuid().nullable().optional(),
  outputChecksumSha256: z.string().trim().regex(/^[0-9a-f]{64}$/).nullable().optional(),
  ffprobeReport: z.record(z.unknown()).nullable().optional(),
  resourceUsage: z.record(z.unknown()).nullable().optional(),
  errorCode: z.string().trim().max(80).nullable().optional(),
  errorMessage: z.string().trim().max(1000).nullable().optional(),
  stageLabel: z.string().trim().max(120).optional()
});

export const RenderJobStateFilterSchema = MediaJobStateSchema;
