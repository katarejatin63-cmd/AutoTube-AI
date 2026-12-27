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
  forceConsent: z.boolean().default(false),
  includeUploadScope: z.boolean().default(false),
  includeAnalyticsScope: z.boolean().default(false)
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

export const ProfileSourceSchema = z.enum(['verified_youtube', 'manual_profile', 'dev_fixture']);
export type ProfileSource = z.infer<typeof ProfileSourceSchema>;

export const ChannelBrandingSchema = z.object({
  tagline: z.string().trim().max(160).default(''),
  colorPalette: z.string().trim().max(120).default('Dark slate with blue & violet accents'),
  watermarkText: z.string().trim().max(80).default('')
});
export type ChannelBranding = z.infer<typeof ChannelBrandingSchema>;

export const MemoryCategorySchema = z.enum([
  'channel_identity',
  'content_preferences',
  'audience_preferences',
  'previous_topics',
  'approved_content',
  'rejected_content',
  'published_video_history',
  'user_corrections',
  'production_preferences',
  'content_strategy_decisions'
]);
export type MemoryCategory = z.infer<typeof MemoryCategorySchema>;

export const MemoryConfirmationStatusSchema = z.enum([
  'confirmed',
  'ai_assumed',
  'inferred',
  'unverified'
]);
export type MemoryConfirmationStatus = z.infer<typeof MemoryConfirmationStatusSchema>;

export const CreateChannelMemorySchema = z.object({
  category: MemoryCategorySchema,
  content: z.record(z.unknown()),
  source: z.string().trim().min(2).max(120).default('owner_manual'),
  confidence: z.number().min(0).max(1).default(1),
  confirmationStatus: MemoryConfirmationStatusSchema.default('confirmed'),
  relatedProjectId: z.string().uuid().nullable().optional(),
  relatedVideoId: z.string().trim().max(120).nullable().optional()
});

export const CorrectChannelMemorySchema = z.object({
  content: z.record(z.unknown()).optional(),
  confirmationStatus: MemoryConfirmationStatusSchema.optional(),
  confidence: z.number().min(0).max(1).optional(),
  reason: z.string().trim().min(2).max(300)
});

export const TopicIdeaStatusSchema = z.enum(['candidate', 'approved', 'rejected', 'published']);
export type TopicIdeaStatus = z.infer<typeof TopicIdeaStatusSchema>;

export const CheckTopicSimilaritySchema = z.object({
  candidateTopic: z.string().trim().min(3).max(300),
  similarityThreshold: z.number().min(0.1).max(0.99).default(0.55)
});

export const RecordTopicIdeaSchema = z.object({
  topic: z.string().trim().min(3).max(300),
  status: TopicIdeaStatusSchema.default('candidate'),
  notes: z.string().trim().max(1000).optional(),
  overrideDuplicate: z.boolean().default(false),
  overrideReason: z.string().trim().max(300).optional(),
  similarityThreshold: z.number().min(0.1).max(0.99).default(0.55)
});

export const SkillCategorySchema = z.enum([
  'research',
  'topic_discovery',
  'content_strategy',
  'scriptwriting',
  'storytelling',
  'youtube_seo',
  'title_generation',
  'thumbnail_planning',
  'fact_checking',
  'video_production_planning',
  'subtitle_preparation',
  'content_quality_evaluation',
  'analytics_interpretation'
]);
export type SkillCategory = z.infer<typeof SkillCategorySchema>;

export const SkillExecutionModeSchema = z.enum([
  'declarative_prompt_only',
  'disabled_executable'
]);
export type SkillExecutionMode = z.infer<typeof SkillExecutionModeSchema>;

export const SkillSecurityStatusSchema = z.enum([
  'inspected_safe_declarative',
  'rejected_malicious',
  'disabled_executable_unsupported',
  'missing_license',
  'unverified'
]);
export type SkillSecurityStatus = z.infer<typeof SkillSecurityStatusSchema>;

export const RegisterSkillSchema = z.object({
  repositoryUrl: z.string().trim().url().max(400),
  commitRef: z.string().trim().min(1).max(80).optional(),
  skillPath: z.string().trim().min(1).max(200).optional(),
  category: SkillCategorySchema.default('research')
});

export const ExecuteSkillSchema = z.object({
  channelId: z.string().uuid().nullable().optional(),
  taskInput: z.string().trim().min(2).max(2000),
  providerId: z.string().trim().min(2).max(80).optional()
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
  mainTopics: z.array(z.string().trim().min(1).max(100)).max(25).default([]),
  subtopics: z.array(z.string().trim().min(1).max(80)).max(25).default([]),
  targetAudience: z.string().trim().min(2).max(200),
  audienceLevel: z.enum(['beginner', 'students', 'intermediate', 'advanced', 'general']).default('general'),
  language: z.string().trim().min(2).max(60).default('English'),
  secondaryLanguages: z.array(z.string().trim().min(2).max(60)).max(10).default([]),
  videoFormats: z.array(VideoFormatSchema).min(1).max(2).default(['16:9']),
  preferredDurationSec: z.number().int().min(30).max(3600).default(480),
  narrationStyle: z.string().trim().min(2).max(160).default('Clear educational documentary'),
  storytellingStructure: z
    .string()
    .trim()
    .min(2)
    .max(300)
    .default('Hook -> Curiosity Gap -> Core Concept -> Real Example -> Takeaways'),
  voicePreference: z.string().trim().min(2).max(160).default('Natural neutral voice'),
  visualStyle: z.string().trim().min(2).max(200).default('Cinematic illustrations and clean diagrams'),
  branding: ChannelBrandingSchema.default({}),
  publishingFrequency: z.string().trim().min(2).max(120).default('3 videos per week'),
  preferredTimes: z.array(z.string().trim().min(4).max(32)).max(14).default(['18:00 IST']),
  contentRestrictions: z.array(z.string().trim().min(1).max(160)).max(30).default([]),
  topicsToAvoid: z.array(z.string().trim().min(1).max(160)).max(50).default([]),
  publishingMode: PublishingModeSchema.default('approval'),
  profileSource: ProfileSourceSchema.default('manual_profile')
});

export const ChannelConfigUpdateSchema = ChannelConfigInputSchema.partial();

export const CreateTaskSchema = z.object({
  channelId: z.string().uuid().nullable().optional(),
  objective: z.string().trim().min(3).max(500),
  triggerSource: z
    .enum([
      'manual',
      'scheduler',
      'system_probe',
      'synthetic_ffmpeg_test',
      'media_voice_job',
      'media_visual_job',
      'media_subtitle_job',
      'video_render_job',
      'youtube_upload_job'
    ])
    .default('manual'),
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
  'thumbnail',
  'audio_asset',
  'visual_asset',
  'subtitle_asset'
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
  mainTopics: string[];
  subtopics: string[];
  targetAudience: string;
  audienceLevel: string;
  language: string;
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
  profileSource: ProfileSource;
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

export interface MemoryCorrectionEntry {
  correctedAt: string;
  previousContent: Record<string, unknown>;
  previousConfirmationStatus: MemoryConfirmationStatus;
  reason: string;
}

export interface ChannelMemoryRecord {
  id: string;
  channelId: string;
  category: MemoryCategory;
  content: Record<string, unknown>;
  source: string;
  confidence: number;
  confirmationStatus: MemoryConfirmationStatus;
  relatedProjectId: string | null;
  relatedVideoId: string | null;
  correctionHistory: MemoryCorrectionEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface TopicIdeaRecord {
  id: string;
  channelId: string;
  topic: string;
  normalizedTopic: string;
  status: TopicIdeaStatus;
  notes: string | null;
  duplicateOverride: boolean;
  overrideReason: string | null;
  relevanceScore: number;
  createdAt: string;
  updatedAt: string;
}

export interface TopicSimilarityMatch {
  topicId: string;
  sourceType: 'topic_history' | 'channel_memory';
  existingTopic: string;
  normalizedExisting: string;
  similarityScore: number;
  matchedTerms: string[];
  status: string;
}

export interface TopicSimilarityCheckResult {
  candidateTopic: string;
  normalizedCandidate: string;
  isNearDuplicate: boolean;
  excessiveRepetitionFlag: boolean;
  repetitionCount: number;
  threshold: number;
  comparisonMethod: 'deterministic_lexical_similarity';
  semanticAdapterStatus: 'NOT_CONFIGURED';
  matches: TopicSimilarityMatch[];
}

export interface SkillDependencyRecord {
  name: string;
  version: string;
  source: string;
}

export interface SkillInspectionFinding {
  severity: 'info' | 'warning' | 'critical';
  category: string;
  file: string;
  detail: string;
}

export interface SkillInspectionReport {
  inspectedFilesCount: number;
  inspectedBytes: number;
  hasExecutableCode: boolean;
  hasShellCommands: boolean;
  hasNetworkAccess: boolean;
  hasFileSystemAccess: boolean;
  hasEnvAccess: boolean;
  hasInstallScripts: boolean;
  hasPromptOverrideRisk: boolean;
  findings: SkillInspectionFinding[];
}

export interface SkillManifestData {
  format: 'SKILL.md' | 'manifest_json' | 'readme_only';
  skillPath: string;
  instructions: string;
  declaredTools: string[];
  rawFrontmatter: Record<string, unknown>;
}

export interface SkillChangeEntry {
  timestamp: string;
  action: string;
  pinnedCommit: string;
  note: string;
}

export interface SkillRecord {
  id: string;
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
  installedAt: string;
  lastVerifiedAt: string;
  changeHistory: SkillChangeEntry[];
}

export interface SkillExecutionRecord {
  id: string;
  skillId: string;
  channelId: string | null;
  providerId: string;
  status: 'completed' | 'not_configured' | 'provider_unavailable' | 'blocked';
  inputPayload: Record<string, unknown>;
  outputPayload: Record<string, unknown>;
  errorMessage: string | null;
  executedAt: string;
}

export const OutputOriginStatusSchema = z.enum([
  'REAL_AI_GENERATED',
  'DETERMINISTIC_FIXTURE',
  'MANUALLY_EDITED',
  'RESEARCH_ONLY',
  'AI_PROVIDER_NOT_CONFIGURED',
  'AI_PROVIDER_UNAVAILABLE'
]);
export type OutputOriginStatus = z.infer<typeof OutputOriginStatusSchema>;

export function resolveOutputOrigin(params: {
  isFixture?: boolean;
  providerId?: string | null;
  status?: string | null;
  errorCode?: string | null;
  researchOnly?: boolean;
}): OutputOriginStatus {
  if (params.providerId === 'owner_manual_edit' || params.status === 'manual_edit') {
    return 'MANUALLY_EDITED';
  }
  if (params.isFixture || params.providerId === 'deterministic_test_fixture') {
    return 'DETERMINISTIC_FIXTURE';
  }
  if (
    params.errorCode === 'AI_PROVIDER_NOT_CONFIGURED' ||
    params.status === 'not_configured' ||
    params.providerId === 'unconfigured_zero_cost'
  ) {
    return 'AI_PROVIDER_NOT_CONFIGURED';
  }
  if (
    params.status === 'failed' ||
    params.status === 'blocked' ||
    params.status === 'rejected' ||
    params.status === 'quota_exhausted' ||
    (params.errorCode && params.errorCode.startsWith('AI_PROVIDER_'))
  ) {
    return 'AI_PROVIDER_UNAVAILABLE';
  }
  if (
    params.researchOnly ||
    params.status === 'sources_collected' ||
    params.status === 'partial_sources' ||
    params.status === 'research_only' ||
    params.status === 'sources_only' ||
    !params.providerId
  ) {
    return 'RESEARCH_ONLY';
  }
  return 'REAL_AI_GENERATED';
}

export interface AiProviderStatus {
  id: string;
  name: string;
  configured: boolean;
  costPolicy: 'INR_0_FREE_ONLY';
  mode: 'live_free_api' | 'not_configured' | 'deterministic_test_fixture';
  availabilityState?: 'BLOCKED' | 'DISABLED_PENDING_COMPLIANCE' | 'MOCK_TEST_ONLY' | 'READY';
  modelId?: string | null;
  freeTierEligible?: boolean;
  blocked?: boolean;
  blockedReason?: string | null;
  dataHandlingNote?: string;
  rateLimitNote?: string;
  limits?: {
    dailyRequestLimit: number;
    monthlyRequestLimit: number;
    maxInputChars: number;
    maxOutputTokens: number;
    maxJobTokens: number;
    requestTimeoutMs: number;
    maxRetries: number;
  };
  usage?: {
    dailyRequestsUsed: number;
    monthlyRequestsUsed: number;
    dailyTokensUsed: number;
    monthlyTokensUsed: number;
  };
}

export const AiErrorCodeSchema = z.enum([
  'AI_PROVIDER_NOT_CONFIGURED',
  'AI_PROVIDER_QUOTA_EXHAUSTED',
  'AI_PROVIDER_UNAVAILABLE',
  'AI_PROVIDER_RATE_LIMITED',
  'AI_PROVIDER_BILLING_BLOCKED',
  'AI_PROVIDER_MODEL_REJECTED',
  'AI_PROVIDER_INVALID_RESPONSE',
  'AI_PROVIDER_TIMEOUT',
  'AI_PROVIDER_TOKEN_BUDGET_EXCEEDED',
  'AI_PROVIDER_UNAUTHORIZED'
]);
export type AiErrorCode = z.infer<typeof AiErrorCodeSchema>;

export const AiOperationSchema = z.enum([
  'skill_execution',
  'topic_discovery',
  'research_synthesis',
  'script_generation',
  'script_section_regeneration',
  'storyboard_generation',
  'claim_verification'
]);
export type AiOperation = z.infer<typeof AiOperationSchema>;

export interface AiProviderStateRecord {
  providerId: string;
  blocked: boolean;
  blockedReason: string | null;
  consecutiveErrors: number;
  lastErrorCode: string | null;
  lastErrorAt: string | null;
  lastSuccessAt: string | null;
  updatedAt: string;
}

export interface AiUsageRecord {
  id: string;
  userId: string | null;
  channelId: string | null;
  taskId: string | null;
  providerId: string;
  modelId: string;
  operation: AiOperation | string;
  status: string;
  errorCode: string | null;
  httpStatus: number | null;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  durationMs: number;
  isFixture: boolean;
  blockedProvider: boolean;
  details: Record<string, unknown>;
  recordedAt: string;
}

export const ResearchSourceTypeSchema = z.enum([
  'owner_url',
  'public_website',
  'rss_feed',
  'existing_reference'
]);
export type ResearchSourceType = z.infer<typeof ResearchSourceTypeSchema>;

export const CreateResearchSessionSchema = z.object({
  topic: z.string().trim().min(3).max(300),
  sourceUrls: z.array(z.string().trim().url().max(600)).max(8).default([]),
  rssFeedUrls: z.array(z.string().trim().url().max(600)).max(4).default([]),
  existingReferences: z
    .array(
      z.object({
        title: z.string().trim().min(2).max(200),
        url: z.string().trim().url().max(600).optional(),
        excerpt: z.string().trim().min(10).max(4000),
        publishedAt: z.string().trim().max(64).optional()
      })
    )
    .max(8)
    .default([]),
  synthesizeWithAi: z.boolean().default(true),
  skillId: z.string().uuid().optional(),
  providerId: z.string().trim().min(2).max(80).optional()
});

export interface ResearchSourceRecord {
  id: string;
  sessionId: string;
  sourceType: ResearchSourceType;
  url: string | null;
  title: string;
  publishedAt: string | null;
  retrievedAt: string;
  contentExcerpt: string;
  contentSha256: string | null;
  accessStatus: 'accessible' | 'blocked' | 'unreachable' | 'invalid_url' | 'owner_provided';
  accessNote: string | null;
  outdatedFlag: boolean;
  claims: string[];
  isUntrustedData: boolean;
  createdAt: string;
}

export interface ResearchSessionRecord {
  id: string;
  userId: string;
  channelId: string;
  taskId: string | null;
  topic: string;
  status: 'sources_collected' | 'synthesized' | 'partial_sources' | 'blocked';
  summary: string;
  conflicts: string[];
  facts: string[];
  interpretations: string[];
  limitations: string[];
  providerId: string | null;
  modelId: string | null;
  isFixture: boolean;
  outputOrigin: OutputOriginStatus;
  sources: ResearchSourceRecord[];
  createdAt: string;
  updatedAt: string;
}

export const ContentCandidateStatusSchema = z.enum(['candidate', 'approved', 'rejected']);
export type ContentCandidateStatus = z.infer<typeof ContentCandidateStatusSchema>;

export const GenerateTopicsSchema = z.object({
  count: z.number().int().min(1).max(8).default(4),
  focusArea: z.string().trim().max(240).optional(),
  researchSessionId: z.string().uuid().optional(),
  skillId: z.string().uuid().optional(),
  providerId: z.string().trim().min(2).max(80).optional()
});

export const UpdateContentCandidateSchema = z.object({
  title: z.string().trim().min(3).max(240).optional(),
  mainAngle: z.string().trim().min(3).max(500).optional(),
  viewerBenefit: z.string().trim().min(3).max(400).optional(),
  intendedAudience: z.string().trim().min(2).max(200).optional(),
  recommendedDurationSec: z.number().int().min(30).max(3600).optional(),
  status: ContentCandidateStatusSchema.optional(),
  overrideDuplicate: z.boolean().default(false),
  overrideReason: z.string().trim().max(300).optional(),
  createProject: z.boolean().default(true)
});

export const GeneratedTopicCandidateItemSchema = z.object({
  title: z.string().trim().min(5).max(240),
  mainAngle: z.string().trim().min(5).max(500),
  viewerBenefit: z.string().trim().min(5).max(400),
  intendedAudience: z.string().trim().min(2).max(200),
  researchRequirements: z.array(z.string().trim().min(2).max(240)).max(8).default([]),
  supportingReferences: z.array(z.string().trim().min(2).max(400)).max(8).default([]),
  estimatedComplexity: z.enum(['low', 'medium', 'high']).default('medium'),
  recommendedDurationSec: z.number().int().min(30).max(3600).default(480),
  confidence: z.number().min(0).max(1).default(0.6),
  selectionExplanation: z.string().trim().min(5).max(600)
});

export const GeneratedTopicsEnvelopeSchema = z.object({
  candidates: z.array(GeneratedTopicCandidateItemSchema).min(1).max(10)
});

export interface ContentCandidateRecord {
  id: string;
  channelId: string;
  researchSessionId: string | null;
  ideaId: string | null;
  title: string;
  mainAngle: string;
  viewerBenefit: string;
  intendedAudience: string;
  researchRequirements: string[];
  supportingReferences: string[];
  estimatedComplexity: 'low' | 'medium' | 'high';
  recommendedDurationSec: number;
  duplicateCheck: TopicSimilarityCheckResult | Record<string, unknown>;
  confidence: number;
  selectionExplanation: string;
  rankingScore: number;
  status: ContentCandidateStatus;
  providerId: string | null;
  modelId: string | null;
  isFixture: boolean;
  outputOrigin: OutputOriginStatus;
  createdAt: string;
  updatedAt: string;
}

export const CreateVideoProjectSchema = z.object({
  title: z.string().trim().min(3).max(240),
  ideaId: z.string().uuid().nullable().optional(),
  researchSessionId: z.string().uuid().nullable().optional(),
  durationSec: z.number().int().min(30).max(3600).default(480),
  format: VideoFormatSchema.default('16:9')
});

export const ScriptSectionSchema = z.object({
  sectionId: z.string().trim().min(1).max(64),
  heading: z.string().trim().min(2).max(160),
  purpose: z.string().trim().min(2).max(120).default('core'),
  narration: z.string().trim().min(10).max(8000),
  estimatedDurationSec: z.number().int().min(5).max(1200),
  sourceReferences: z.array(z.string().trim().max(400)).max(12).default([])
});
export type ScriptSection = z.infer<typeof ScriptSectionSchema>;

export const GeneratedScriptPayloadSchema = z.object({
  title: z.string().trim().min(5).max(240),
  language: z.string().trim().min(2).max(60),
  hook: z.string().trim().min(10).max(1200),
  sections: z.array(ScriptSectionSchema).min(2).max(18),
  claims: z
    .array(
      z.object({
        claimText: z.string().trim().min(5).max(500),
        citedSourceUrl: z.string().trim().max(600).nullable().optional()
      })
    )
    .max(30)
    .default([])
});

export const GenerateScriptSchema = z.object({
  language: z.string().trim().min(2).max(60).optional(),
  targetDurationSec: z.number().int().min(30).max(3600).optional(),
  researchSessionId: z.string().uuid().optional(),
  additionalInstructions: z.string().trim().max(1000).optional(),
  skillId: z.string().uuid().optional(),
  providerId: z.string().trim().min(2).max(80).optional()
});

export const RegenerateScriptSectionSchema = z.object({
  sectionId: z.string().trim().min(1).max(64),
  instruction: z.string().trim().min(3).max(600),
  skillId: z.string().uuid().optional(),
  providerId: z.string().trim().min(2).max(80).optional()
});

export const SaveScriptVersionSchema = z.object({
  title: z.string().trim().min(3).max(240),
  language: z.string().trim().min(2).max(60).default('English'),
  hook: z.string().trim().min(3).max(1200),
  sections: z.array(ScriptSectionSchema).min(1).max(24),
  notes: z.string().trim().max(400).optional()
});

export const StoryboardSceneSchema = z.object({
  sceneId: z.string().trim().min(1).max(64),
  sceneTitle: z.string().trim().min(2).max(160),
  narration: z.string().trim().min(5).max(4000),
  estimatedDurationSec: z.number().int().min(3).max(600),
  visualDescription: z.string().trim().min(10).max(1000),
  onScreenText: z.string().trim().max(160).nullable().default(null),
  transitionSuggestion: z.string().trim().min(2).max(80).default('crossfade'),
  sourceReferences: z.array(z.string().trim().max(400)).max(10).default([]),
  requiredAssetTypes: z
    .array(z.enum(['illustration', 'diagram', 'chart', 'stock_image', 'background', 'text_card', 'animation_cue']))
    .min(1)
    .max(5)
    .default(['illustration'])
});
export type StoryboardScene = z.infer<typeof StoryboardSceneSchema>;

export const StoryboardPayloadSchema = z.object({
  scenes: z.array(StoryboardSceneSchema).min(1).max(60)
});

export const GenerateStoryboardSchema = z.object({
  scriptVersionId: z.string().uuid(),
  requestedDurationSec: z.number().int().min(30).max(3600).optional(),
  skillId: z.string().uuid().optional(),
  providerId: z.string().trim().min(2).max(80).optional()
});

export const ClaimVerificationStatusSchema = z.enum([
  'SOURCE_OVERLAP_FOUND',
  'NUMERIC_CONFLICT_DETECTED',
  'INSUFFICIENT_EVIDENCE',
  'SOURCE_CONFLICT',
  'MANUALLY_CONFIRMED',
  'INDEPENDENTLY_VERIFIED'
]);
export type ClaimVerificationStatus = z.infer<typeof ClaimVerificationStatusSchema>;

export const VerifyClaimsSchema = z.object({
  scriptVersionId: z.string().uuid(),
  researchSessionId: z.string().uuid().optional()
});

export const UpdateClaimVerificationSchema = z.object({
  status: z.enum(['MANUALLY_CONFIRMED', 'INSUFFICIENT_EVIDENCE', 'SOURCE_CONFLICT']),
  resolutionNote: z.string().trim().min(3).max(500)
});

export interface VideoProjectRecord {
  id: string;
  channelId: string;
  ideaId: string | null;
  title: string;
  durationSec: number;
  format: VideoFormat;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface ScriptVersionRecord {
  id: string;
  projectId: string;
  channelId: string;
  versionNumber: number;
  status: 'draft' | 'approved' | 'superseded';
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
  outputOrigin: OutputOriginStatus;
  notes: string | null;
  createdAt: string;
  approvedAt: string | null;
}

export interface StoryboardRecord {
  id: string;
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
  outputOrigin: OutputOriginStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ClaimVerificationRecord {
  id: string;
  projectId: string;
  scriptVersionId: string;
  researchSessionId: string | null;
  claimText: string;
  supportingSourceId: string | null;
  supportingSourceUrl: string | null;
  status: ClaimVerificationStatus;
  evidenceExcerpt: string | null;
  verificationMethod: string;
  resolutionNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GenerationHistoryRecord {
  id: string;
  userId: string;
  channelId: string;
  projectId: string | null;
  taskId: string | null;
  operation: string;
  providerId: string | null;
  modelId: string | null;
  skillId: string | null;
  status: string;
  isFixture: boolean;
  outputOrigin: OutputOriginStatus;
  inputSummary: Record<string, unknown>;
  outputSummary: Record<string, unknown>;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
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
  worker?: {
    status: 'CONNECTED' | 'UNAVAILABLE' | 'UNKNOWN';
    activeCount: number;
  };
  scheduler?: {
    status: 'CONFIGURED' | 'UNAVAILABLE' | 'UNKNOWN';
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
