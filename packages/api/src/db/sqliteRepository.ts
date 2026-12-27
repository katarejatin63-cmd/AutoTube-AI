import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  assertValidMediaJobTransition,
  assertValidTaskTransition,
  assertValidUploadJobTransition,
  AutopilotPolicySchema,
  redactSensitiveData,
  redactString,
  type ActiveSessionSummary,
  type AiProviderStateRecord,
  type AiUsageRecord,
  type AnalyticsDataFreshness,
  type AnalyticsInsightRecord,
  type AnalyticsMetricHistoryRecord,
  type AnalyticsReportRecord,
  type AnalyticsSyncJobRecord,
  type AnalyticsSyncState,
  type AnalyticsVerificationStatus,
  type AudioNormalizationMetadata,
  type AutopilotPolicy,
  type ChannelAnalyticsSnapshotRecord,
  type ChannelConfigInput,
  type ChannelConfigUpdate,
  type ChannelMemoryRecord,
  type ChannelRecord,
  type ClaimVerificationRecord,
  type ClaimVerificationStatus,
  type ConnectionStatus,
  type ConsentAcceptanceInput,
  type CredentialAccessAuditRecord,
  type ContentCandidateRecord,
  type ContentCandidateStatus,
  type CreateChannelMemorySchema,
  type CreateTaskInput,
  type CredentialHistoryRecord,
  type DashboardOverviewResponse,
  type DataDeletionCategory,
  type FfprobeQaReport,
  type GenerationHistoryRecord,
  type IntegrationCategory,
  type IntegrationConnectionState,
  type IntegrationPricingClassification,
  type IntegrationSecretKind,
  type MediaAssetOrigin,
  type MediaAssetRecord,
  type MediaAssetType,
  type MediaGenerationHistoryRecord,
  type MediaJobRecord,
  type MediaJobState,
  type MediaJobStateHistoryEntry,
  type MediaJobType,
  type MediaValidationReport,
  type MemoryCategory,
  type MemoryConfirmationStatus,
  type NetworkProtectionPolicyInput,
  type NetworkProtectionPolicyRecord,
  type PrivacyInventorySummary,
  type ProviderSelectionPolicyInput,
  type ProviderSelectionPolicyRecord,
  type ProviderSwitchEventRecord,
  type PublicationScheduleState,
  type RefreshTokenStatus,
  type RenderFormat,
  type RenderJobRecord,
  type RenderManifest,
  type RenderOutputOrigin,
  type RenderProfileName,
  type RenderResourceUsage,
  type ResearchSessionRecord,
  type ResearchSourceRecord,
  type ResearchSourceType,
  type RetentionPoint,
  type ScriptSection,
  type ScriptVersionRecord,
  type SecurityEventRecord,
  type SecurityEmergencyStateRecord,
  type SecurityThreatAlertRecord,
  type SkillCategory,
  type SkillChangeEntry,
  type SkillDependencyRecord,
  type SkillExecutionMode,
  type SkillExecutionRecord,
  type SkillInspectionReport,
  type SkillManifestData,
  type SkillRecord,
  type SkillSecurityStatus,
  type StorageAssetCategory,
  type StoredCredentialSummary,
  type StoryboardRecord,
  type StoryboardScene,
  type SubtitleFormat,
  type TaskEventRecord,
  type TaskRecord,
  type TaskState,
  type ThreatSeverity,
  type TopicIdeaRecord,
  type TopicIdeaStatus,
  type UploadJobState,
  type UserConsentRecord,
  type UserSummary,
  type VideoAnalyticsRecord,
  type VideoFormat,
  type VideoProjectRecord,
  type WorkerHeartbeatInput,
  type WorkerHeartbeatRecord,
  type YoutubeMetadataInput,
  type YoutubePublicationScheduleRecord,
  type YoutubeUploadAttemptRecord,
  type YoutubeUploadEventRecord,
  type YoutubeUploadJobRecord
} from '@autotube/shared';
import type { z } from 'zod';
import {
  buildChannelConfigPayload,
  computeUploadApprovalSnapshotHash,
  mapAiProviderStateRow,
  mapUserConsentRow,
  mapAiUsageRow,
  mapChannelMemoryRow,
  mapChannelRow,
  mapClaimVerificationRow,
  mapContentCandidateRow,
  mapGenerationHistoryRow,
  mapMediaAssetRow,
  mapMediaGenerationHistoryRow,
  mapMediaJobRow,
  mapRenderJobRow,
  mapResearchSessionRow,
  mapResearchSourceRow,
  mapScriptVersionRow,
  mapSecurityEventRow,
  mapSkillExecutionRow,
  mapSkillRow,
  mapStorageObjectRow,
  mapStoryboardRow,
  mapTaskEventRow,
  mapTaskRow,
  mapTopicIdeaRow,
  mapUserSummary,
  mapVideoProjectRow,
  mapWorkerRow,
  mapYoutubePublicationScheduleRow,
  mapYoutubeUploadAttemptRow,
  mapYoutubeUploadEventRow,
  mapYoutubeUploadJobRow,
  mergeChannelConfigInput,
  parseJsonColumn,
  PHASE1_MODULE_STATUSES
} from './mappers.js';
import {
  mapAnalyticsInsightRow,
  mapAnalyticsMetricHistoryRow,
  mapAnalyticsReportRow,
  mapAnalyticsSyncJobRow,
  mapChannelAnalyticsSnapshotRow,
  mapCredentialHistoryRow,
  mapProviderSelectionPolicyRow,
  mapProviderSwitchEventRow,
  mapStoredCredentialSummaryRow,
  mapVideoAnalyticsRow
} from './phase8Mappers.js';
import { SQLITE_PHASE8_SCHEMA_SQL } from './sqlitePhase8Schema.js';
import {
  defaultEmergencyState,
  defaultNetworkPolicy,
  mapCredentialAccessAuditRow,
  mapEmergencyStateRow,
  mapNetworkPolicyRow,
  mapSessionSummaryRow,
  mapThreatAlertRow
} from './phase9Mappers.js';
import { SQLITE_PHASE9_SCHEMA_SQL } from './sqlitePhase9Schema.js';
import type {
  BootstrapResult,
  ChannelOAuthSecretRow,
  ConsumedOAuthState,
  CreateTaskResult,
  LeaseMutationResult,
  StorageHealth,
  StorageObjectRecord,
  StorageRepository,
  StoredSessionRecord,
  StoredUserRecord
} from './types.js';

const SQLITE_SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT,
  password_hash TEXT NOT NULL,
  auth_provider TEXT NOT NULL DEFAULT 'local_owner',
  preferences_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  user_agent TEXT,
  ip_address TEXT,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS youtube_channels (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT UNIQUE,
  channel_name TEXT NOT NULL,
  channel_url TEXT,
  niche TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'English',
  configuration_json TEXT NOT NULL DEFAULT '{}',
  connection_status TEXT NOT NULL DEFAULT 'DISCONNECTED',
  profile_source TEXT NOT NULL DEFAULT 'manual_profile',
  oauth_tokens_encrypted TEXT,
  oauth_provider TEXT NOT NULL DEFAULT 'google',
  verified_channel_title TEXT,
  verified_channel_handle TEXT,
  verified_channel_thumbnail_url TEXT,
  verified_subscriber_count INTEGER,
  granted_scopes_json TEXT NOT NULL DEFAULT '[]',
  access_token_expires_at TEXT,
  refresh_token_status TEXT NOT NULL DEFAULT 'missing',
  last_verified_at TEXT,
  revoked_at TEXT,
  oauth_error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS oauth_states (
  id TEXT PRIMARY KEY,
  state_hash TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_profile_id TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  requested_scopes_json TEXT NOT NULL DEFAULT '[]',
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS api_quota_usage (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  operation TEXT NOT NULL,
  units INTEGER NOT NULL,
  channel_profile_id TEXT REFERENCES youtube_channels(id) ON DELETE SET NULL,
  http_status INTEGER,
  recorded_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS automation_settings (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL UNIQUE REFERENCES youtube_channels(id) ON DELETE CASCADE,
  publishing_mode TEXT NOT NULL DEFAULT 'approval',
  frequency_json TEXT NOT NULL DEFAULT '{}',
  limits_json TEXT NOT NULL DEFAULT '{}',
  preferences_json TEXT NOT NULL DEFAULT '{}',
  autopilot_policy_json TEXT NOT NULL DEFAULT '{}',
  active INTEGER NOT NULL DEFAULT 0,
  paused_reason TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT REFERENCES youtube_channels(id) ON DELETE SET NULL,
  project_id TEXT,
  objective TEXT NOT NULL,
  trigger_source TEXT NOT NULL,
  state TEXT NOT NULL,
  input_refs_json TEXT NOT NULL DEFAULT '{}',
  skill_refs_json TEXT NOT NULL DEFAULT '[]',
  resource_reqs_json TEXT NOT NULL DEFAULT '{}',
  permission_state TEXT NOT NULL DEFAULT 'authorized_owner',
  leased_by_worker_id TEXT,
  lease_expires_at TEXT,
  heartbeat_at TEXT,
  timeout_sec INTEGER NOT NULL DEFAULT 1800,
  idempotency_key TEXT NOT NULL UNIQUE,
  deadline_at TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3,
  expected_outputs_json TEXT NOT NULL DEFAULT '{}',
  verification_method TEXT NOT NULL DEFAULT 'worker_evidence',
  result_evidence_json TEXT,
  error_info TEXT,
  cancelled_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS job_events (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  event TEXT NOT NULL,
  verification_evidence_json TEXT NOT NULL DEFAULT '{}',
  timestamp TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS worker_heartbeats (
  worker_id TEXT PRIMARY KEY,
  environment TEXT NOT NULL,
  ffmpeg_version TEXT,
  capabilities_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'online',
  last_seen_at TEXT NOT NULL,
  started_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS worker_dispatch_runs (
  id TEXT PRIMARY KEY,
  dispatched_at TEXT NOT NULL,
  trigger_source TEXT NOT NULL,
  task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  status TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS storage_objects (
  id TEXT PRIMARY KEY,
  task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  project_id TEXT,
  category TEXT NOT NULL,
  provider TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  size_bytes INTEGER NOT NULL,
  mime_type TEXT NOT NULL,
  checksum_sha256 TEXT NOT NULL,
  expires_at TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS security_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  severity TEXT NOT NULL,
  source TEXT NOT NULL,
  ip_address TEXT,
  details_json TEXT NOT NULL DEFAULT '{}',
  timestamp TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS channel_memory (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  memory_type TEXT NOT NULL,
  content_json TEXT NOT NULL,
  source TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0.5,
  confirmation_status TEXT NOT NULL DEFAULT 'unverified',
  related_project_id TEXT,
  related_video_id TEXT,
  correction_history_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS content_ideas (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  topic TEXT NOT NULL,
  normalized_topic TEXT,
  research_json TEXT NOT NULL DEFAULT '{}',
  relevance_score REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'candidate',
  duplicate_override INTEGER NOT NULL DEFAULT 0,
  override_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_skills (
  id TEXT PRIMARY KEY,
  skill_name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  repository_url TEXT NOT NULL,
  commit_hash TEXT NOT NULL,
  version TEXT NOT NULL,
  license TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'research',
  execution_mode TEXT NOT NULL DEFAULT 'disabled_executable',
  manifest_json TEXT NOT NULL DEFAULT '{}',
  permissions_json TEXT NOT NULL DEFAULT '[]',
  dependencies_json TEXT NOT NULL DEFAULT '[]',
  inspection_report_json TEXT NOT NULL DEFAULT '{}',
  input_schema_json TEXT NOT NULL DEFAULT '{}',
  output_schema_json TEXT NOT NULL DEFAULT '{}',
  security_status TEXT NOT NULL DEFAULT 'unverified',
  verification_status TEXT NOT NULL DEFAULT 'NOT STARTED',
  active INTEGER NOT NULL DEFAULT 0,
  last_verified_at TEXT,
  change_history_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS skill_executions (
  id TEXT PRIMARY KEY,
  skill_id TEXT NOT NULL REFERENCES ai_skills(id) ON DELETE CASCADE,
  channel_id TEXT REFERENCES youtube_channels(id) ON DELETE SET NULL,
  provider_id TEXT NOT NULL,
  status TEXT NOT NULL,
  input_json TEXT NOT NULL DEFAULT '{}',
  output_json TEXT NOT NULL DEFAULT '{}',
  error_message TEXT,
  executed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS video_projects (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  idea_id TEXT REFERENCES content_ideas(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  script_json TEXT NOT NULL DEFAULT '{}',
  storyboard_json TEXT NOT NULL DEFAULT '[]',
  duration_sec INTEGER NOT NULL DEFAULT 0,
  format TEXT NOT NULL DEFAULT '16:9',
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_provider_state (
  provider_id TEXT PRIMARY KEY,
  blocked INTEGER NOT NULL DEFAULT 0,
  blocked_reason TEXT,
  consecutive_errors INTEGER NOT NULL DEFAULT 0,
  last_error_code TEXT,
  last_error_at TEXT,
  last_success_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_provider_usage (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  channel_id TEXT REFERENCES youtube_channels(id) ON DELETE SET NULL,
  task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  provider_id TEXT NOT NULL,
  model_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  status TEXT NOT NULL,
  error_code TEXT,
  http_status INTEGER,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  is_fixture INTEGER NOT NULL DEFAULT 0,
  blocked_provider INTEGER NOT NULL DEFAULT 0,
  details_json TEXT NOT NULL DEFAULT '{}',
  recorded_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS research_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  topic TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'sources_collected',
  summary TEXT NOT NULL DEFAULT '',
  conflicts_json TEXT NOT NULL DEFAULT '[]',
  facts_json TEXT NOT NULL DEFAULT '[]',
  interpretations_json TEXT NOT NULL DEFAULT '[]',
  limitations_json TEXT NOT NULL DEFAULT '[]',
  provider_id TEXT,
  model_id TEXT,
  is_fixture INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS research_sources (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES research_sessions(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL,
  url TEXT,
  title TEXT NOT NULL,
  published_at TEXT,
  retrieved_at TEXT NOT NULL,
  content_excerpt TEXT NOT NULL DEFAULT '',
  content_sha256 TEXT,
  access_status TEXT NOT NULL,
  access_note TEXT,
  outdated_flag INTEGER NOT NULL DEFAULT 0,
  claims_json TEXT NOT NULL DEFAULT '[]',
  is_untrusted_data INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS content_candidates (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  research_session_id TEXT REFERENCES research_sessions(id) ON DELETE SET NULL,
  idea_id TEXT REFERENCES content_ideas(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  main_angle TEXT NOT NULL,
  viewer_benefit TEXT NOT NULL,
  intended_audience TEXT NOT NULL,
  research_requirements_json TEXT NOT NULL DEFAULT '[]',
  supporting_references_json TEXT NOT NULL DEFAULT '[]',
  estimated_complexity TEXT NOT NULL DEFAULT 'medium',
  recommended_duration_sec INTEGER NOT NULL DEFAULT 480,
  duplicate_check_json TEXT NOT NULL DEFAULT '{}',
  confidence REAL NOT NULL DEFAULT 0.5,
  selection_explanation TEXT NOT NULL,
  ranking_score REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'candidate',
  provider_id TEXT,
  model_id TEXT,
  is_fixture INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS script_versions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES video_projects(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  language TEXT NOT NULL DEFAULT 'English',
  title TEXT NOT NULL,
  hook TEXT NOT NULL DEFAULT '',
  sections_json TEXT NOT NULL DEFAULT '[]',
  full_text TEXT NOT NULL DEFAULT '',
  word_count INTEGER NOT NULL DEFAULT 0,
  estimated_duration_sec INTEGER NOT NULL DEFAULT 0,
  provider_id TEXT,
  model_id TEXT,
  skill_id TEXT REFERENCES ai_skills(id) ON DELETE SET NULL,
  is_fixture INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL,
  approved_at TEXT,
  UNIQUE (project_id, version_number)
);

CREATE TABLE IF NOT EXISTS storyboards (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES video_projects(id) ON DELETE CASCADE,
  script_version_id TEXT NOT NULL REFERENCES script_versions(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  scenes_json TEXT NOT NULL DEFAULT '[]',
  total_estimated_duration_sec INTEGER NOT NULL DEFAULT 0,
  requested_duration_sec INTEGER NOT NULL DEFAULT 0,
  duration_variance_pct REAL NOT NULL DEFAULT 0,
  provider_id TEXT,
  model_id TEXT,
  is_fixture INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS claim_verifications (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES video_projects(id) ON DELETE CASCADE,
  script_version_id TEXT NOT NULL REFERENCES script_versions(id) ON DELETE CASCADE,
  research_session_id TEXT REFERENCES research_sessions(id) ON DELETE SET NULL,
  claim_text TEXT NOT NULL,
  supporting_source_id TEXT REFERENCES research_sources(id) ON DELETE SET NULL,
  supporting_source_url TEXT,
  status TEXT NOT NULL DEFAULT 'INSUFFICIENT_EVIDENCE',
  evidence_excerpt TEXT,
  verification_method TEXT NOT NULL DEFAULT 'deterministic_source_overlap_not_independent_verification',
  resolution_note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS generation_history (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES video_projects(id) ON DELETE SET NULL,
  task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  operation TEXT NOT NULL,
  provider_id TEXT,
  model_id TEXT,
  skill_id TEXT REFERENCES ai_skills(id) ON DELETE SET NULL,
  status TEXT NOT NULL,
  is_fixture INTEGER NOT NULL DEFAULT 0,
  input_summary_json TEXT NOT NULL DEFAULT '{}',
  output_summary_json TEXT NOT NULL DEFAULT '{}',
  error_code TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS media_assets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES video_projects(id) ON DELETE CASCADE,
  script_version_id TEXT REFERENCES script_versions(id) ON DELETE SET NULL,
  storyboard_id TEXT REFERENCES storyboards(id) ON DELETE SET NULL,
  scene_id TEXT NOT NULL,
  media_type TEXT NOT NULL,
  asset_role TEXT NOT NULL DEFAULT 'scene_asset',
  title TEXT NOT NULL,
  storage_provider TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  storage_object_id TEXT REFERENCES storage_objects(id) ON DELETE SET NULL,
  mime_type TEXT NOT NULL,
  file_extension TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  checksum_sha256 TEXT NOT NULL,
  origin TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  source_url TEXT,
  license TEXT NOT NULL,
  retrieved_at TEXT,
  language TEXT,
  voice_identity TEXT,
  duration_ms INTEGER,
  sample_rate_hz INTEGER,
  channels INTEGER,
  normalization_meta_json TEXT,
  width INTEGER,
  height INTEGER,
  subtitle_format TEXT,
  encoding TEXT,
  cue_count INTEGER,
  validation_status TEXT NOT NULL DEFAULT 'pending',
  validation_report_json TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  expires_at TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS media_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES video_projects(id) ON DELETE CASCADE,
  script_version_id TEXT REFERENCES script_versions(id) ON DELETE SET NULL,
  storyboard_id TEXT REFERENCES storyboards(id) ON DELETE SET NULL,
  scene_id TEXT NOT NULL,
  task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  job_type TEXT NOT NULL,
  state TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  provider_id TEXT NOT NULL,
  requested_format TEXT NOT NULL,
  requested_language TEXT,
  input_payload_json TEXT NOT NULL DEFAULT '{}',
  output_asset_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3,
  lease_owner TEXT,
  lease_expires_at TEXT,
  timeout_sec INTEGER NOT NULL DEFAULT 600,
  error_code TEXT,
  error_message TEXT,
  verification_report_json TEXT,
  state_history_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS media_generation_history (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES video_projects(id) ON DELETE CASCADE,
  media_job_id TEXT REFERENCES media_jobs(id) ON DELETE SET NULL,
  media_asset_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  operation TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  origin TEXT NOT NULL,
  status TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  error_code TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS video_render_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES video_projects(id) ON DELETE CASCADE,
  task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL,
  profile TEXT NOT NULL,
  format TEXT NOT NULL,
  output_origin TEXT NOT NULL,
  manifest_json TEXT NOT NULL,
  input_asset_ids_json TEXT NOT NULL DEFAULT '[]',
  worker_id TEXT,
  lease_expires_at TEXT,
  started_at TEXT,
  completed_at TEXT,
  render_duration_ms INTEGER,
  output_asset_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  output_storage_object_id TEXT REFERENCES storage_objects(id) ON DELETE SET NULL,
  output_object_key TEXT,
  output_checksum_sha256 TEXT,
  preview_asset_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  thumbnail_asset_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  subtitle_sidecar_asset_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  ffprobe_report_json TEXT,
  resource_usage_json TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 2,
  error_code TEXT,
  error_message TEXT,
  state_history_json TEXT NOT NULL DEFAULT '[]',
  is_remote_cloud_verified INTEGER NOT NULL DEFAULT 0,
  stage_label TEXT NOT NULL DEFAULT 'Queued',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS youtube_upload_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  verified_youtube_channel_id TEXT,
  project_id TEXT NOT NULL REFERENCES video_projects(id) ON DELETE CASCADE,
  render_job_id TEXT NOT NULL REFERENCES video_render_jobs(id) ON DELETE CASCADE,
  output_asset_id TEXT NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  thumbnail_asset_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL,
  publishing_mode TEXT NOT NULL,
  metadata_json TEXT NOT NULL,
  metadata_revision INTEGER NOT NULL DEFAULT 1,
  approved_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  approved_at TEXT,
  approval_snapshot_hash TEXT,
  approval_token_hash TEXT,
  approval_token_used_at TEXT,
  youtube_video_id TEXT,
  resumable_session_encrypted TEXT,
  bytes_uploaded INTEGER NOT NULL DEFAULT 0,
  total_bytes INTEGER NOT NULL DEFAULT 0,
  chunk_size_bytes INTEGER NOT NULL DEFAULT 1048576,
  privacy_status TEXT NOT NULL DEFAULT 'private',
  scheduled_publish_at TEXT,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  verification_evidence_json TEXT,
  worker_id TEXT,
  lease_expires_at TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3,
  error_code TEXT,
  error_message TEXT,
  paused INTEGER NOT NULL DEFAULT 0,
  state_history_json TEXT NOT NULL DEFAULT '[]',
  is_live_youtube_verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS youtube_publication_schedules (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  upload_job_id TEXT NOT NULL UNIQUE REFERENCES youtube_upload_jobs(id) ON DELETE CASCADE,
  verified_youtube_channel_id TEXT,
  youtube_video_id TEXT,
  scheduled_date TEXT NOT NULL,
  scheduled_time TEXT NOT NULL,
  timezone TEXT NOT NULL,
  scheduled_utc_at TEXT NOT NULL,
  publication_state TEXT NOT NULL,
  retry_count INTEGER NOT NULL DEFAULT 0,
  last_checked_at TEXT,
  verification_notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS youtube_upload_attempts (
  id TEXT PRIMARY KEY,
  upload_job_id TEXT NOT NULL REFERENCES youtube_upload_jobs(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL,
  worker_id TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  bytes_transferred INTEGER NOT NULL DEFAULT 0,
  total_bytes INTEGER NOT NULL DEFAULT 0,
  http_status INTEGER,
  status TEXT NOT NULL,
  error_code TEXT,
  error_message TEXT
);

CREATE TABLE IF NOT EXISTS youtube_upload_events (
  id TEXT PRIMARY KEY,
  upload_job_id TEXT NOT NULL REFERENCES youtube_upload_jobs(id) ON DELETE CASCADE,
  from_state TEXT,
  to_state TEXT NOT NULL,
  actor TEXT NOT NULL,
  note TEXT,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS analytics (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  youtube_video_id TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  watch_time_hours REAL NOT NULL DEFAULT 0,
  ctr REAL,
  avg_view_duration_sec REAL,
  subscribers_gained INTEGER NOT NULL DEFAULT 0,
  likes INTEGER NOT NULL DEFAULT 0,
  comments INTEGER NOT NULL DEFAULT 0,
  recorded_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_consent_records (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT REFERENCES youtube_channels(id) ON DELETE CASCADE,
  policy_version TEXT NOT NULL,
  youtube_tos_accepted INTEGER NOT NULL DEFAULT 0,
  google_privacy_accepted INTEGER NOT NULL DEFAULT 0,
  app_privacy_accepted INTEGER NOT NULL DEFAULT 0,
  data_scope_acknowledged INTEGER NOT NULL DEFAULT 0,
  single_owner_personal_app_acknowledged INTEGER NOT NULL DEFAULT 0,
  requested_scopes_json TEXT NOT NULL DEFAULT '[]',
  upload_permission_granted INTEGER NOT NULL DEFAULT 0,
  publishing_mode TEXT NOT NULL DEFAULT 'approval',
  default_visibility TEXT NOT NULL DEFAULT 'private',
  scheduled_publishing_acknowledged INTEGER NOT NULL DEFAULT 1,
  retention_days INTEGER NOT NULL DEFAULT 90,
  consent_history_json TEXT NOT NULL DEFAULT '[]',
  consented_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

export class SqliteDevRepository implements StorageRepository {
  public readonly driver = 'sqlite-dev' as const;
  private db: DatabaseSync | null = null;
  private readonly dbPath: string;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
  }

  private getDb(): DatabaseSync {
    if (!this.db) {
      throw new Error('Database connection is closed');
    }
    return this.db;
  }

  async initialize(): Promise<void> {
    if (this.dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(this.dbPath)), { recursive: true });
    }
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec(SQLITE_SCHEMA_SQL);
    this.db.exec(SQLITE_PHASE8_SCHEMA_SQL);
    this.db.exec(SQLITE_PHASE9_SCHEMA_SQL);
    // Ensure older local dev SQLite files receive Phase 1.1 lease columns idempotently
    const cols = this.db.prepare(`PRAGMA table_info(tasks)`).all() as Array<{ name: string }>;
    const existingNames = new Set(cols.map((c) => c.name));
    if (!existingNames.has('leased_by_worker_id')) {
      this.db.exec(`ALTER TABLE tasks ADD COLUMN leased_by_worker_id TEXT`);
    }
    if (!existingNames.has('lease_expires_at')) {
      this.db.exec(`ALTER TABLE tasks ADD COLUMN lease_expires_at TEXT`);
    }
    if (!existingNames.has('heartbeat_at')) {
      this.db.exec(`ALTER TABLE tasks ADD COLUMN heartbeat_at TEXT`);
    }
    if (!existingNames.has('timeout_sec')) {
      this.db.exec(`ALTER TABLE tasks ADD COLUMN timeout_sec INTEGER NOT NULL DEFAULT 1800`);
    }

    const chCols = this.db.prepare(`PRAGMA table_info(youtube_channels)`).all() as Array<{ name: string }>;
    const existingChCols = new Set(chCols.map((c) => c.name));
    const channelMigrations: Array<[string, string]> = [
      ['oauth_provider', `TEXT NOT NULL DEFAULT 'google'`],
      ['verified_channel_title', `TEXT`],
      ['verified_channel_handle', `TEXT`],
      ['verified_channel_thumbnail_url', `TEXT`],
      ['verified_subscriber_count', `INTEGER`],
      ['granted_scopes_json', `TEXT NOT NULL DEFAULT '[]'`],
      ['access_token_expires_at', `TEXT`],
      ['refresh_token_status', `TEXT NOT NULL DEFAULT 'missing'`],
      ['last_verified_at', `TEXT`],
      ['revoked_at', `TEXT`],
      ['oauth_error_message', `TEXT`],
      ['profile_source', `TEXT NOT NULL DEFAULT 'manual_profile'`]
    ];
    for (const [col, def] of channelMigrations) {
      if (!existingChCols.has(col)) {
        this.db.exec(`ALTER TABLE youtube_channels ADD COLUMN ${col} ${def}`);
      }
    }
    const autoCols = this.db.prepare(`PRAGMA table_info(automation_settings)`).all() as Array<{ name: string }>;
    if (!new Set(autoCols.map((c) => c.name)).has('autopilot_policy_json')) {
      this.db.exec(`ALTER TABLE automation_settings ADD COLUMN autopilot_policy_json TEXT NOT NULL DEFAULT '{}'`);
    }
    const uploadCols = this.db.prepare(`PRAGMA table_info(youtube_upload_jobs)`).all() as Array<{ name: string }>;
    const existingUploadCols = new Set(uploadCols.map((c) => c.name));
    if (!existingUploadCols.has('approval_snapshot_hash')) {
      this.db.exec(`ALTER TABLE youtube_upload_jobs ADD COLUMN approval_snapshot_hash TEXT`);
    }
    if (!existingUploadCols.has('approval_token_hash')) {
      this.db.exec(`ALTER TABLE youtube_upload_jobs ADD COLUMN approval_token_hash TEXT`);
    }
    if (!existingUploadCols.has('approval_token_used_at')) {
      this.db.exec(`ALTER TABLE youtube_upload_jobs ADD COLUMN approval_token_used_at TEXT`);
    }
  }

  async ping(): Promise<StorageHealth> {
    try {
      const db = this.getDb();
      db.prepare('SELECT 1 AS ok').get();
      return { driver: this.driver, connected: true, error: null };
    } catch (err) {
      return {
        driver: this.driver,
        connected: false,
        error: redactString(err instanceof Error ? err.message : 'Database connection error')
      };
    }
  }

  async close(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  async getUserCount(): Promise<number> {
    const row = this.getDb().prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
    return Number(row?.count ?? 0);
  }

  async bootstrapOwnerIfEmpty(input: {
    userId: string;
    email: string;
    displayName: string | null;
    passwordHash: string;
    sessionId: string;
    tokenHash: string;
    userAgent: string | null;
    ipAddress: string | null;
    expiresAt: string;
  }): Promise<BootstrapResult> {
    const db = this.getDb();
    db.exec('BEGIN IMMEDIATE');
    try {
      const row = db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
      if (Number(row?.count ?? 0) > 0) {
        db.exec('ROLLBACK');
        return { status: 'already_exists' };
      }
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO users (id, email, display_name, password_hash, auth_provider, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'local_owner', ?, ?)`
      ).run(input.userId, input.email.toLowerCase(), input.displayName, input.passwordHash, now, now);
      db.prepare(
        `INSERT INTO sessions (id, user_id, token_hash, user_agent, ip_address, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        input.sessionId,
        input.userId,
        input.tokenHash,
        input.userAgent,
        input.ipAddress,
        input.expiresAt,
        now
      );
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    const created = await this.findUserById(input.userId);
    if (!created) throw new Error('Failed to read bootstrapped owner user');
    return { status: 'created', user: created };
  }

  async findUserByEmail(email: string): Promise<StoredUserRecord | null> {
    const row = this.getDb()
      .prepare(
        `SELECT id, email, display_name, password_hash, auth_provider, created_at
         FROM users WHERE email = ?`
      )
      .get(email.toLowerCase()) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      ...mapUserSummary(row),
      passwordHash: String(row.password_hash)
    };
  }

  async findUserById(id: string): Promise<UserSummary | null> {
    const row = this.getDb()
      .prepare(`SELECT id, email, display_name, auth_provider, created_at FROM users WHERE id = ?`)
      .get(id) as Record<string, unknown> | undefined;
    return row ? mapUserSummary(row) : null;
  }

  async createSession(input: {
    id: string;
    userId: string;
    tokenHash: string;
    userAgent: string | null;
    ipAddress: string | null;
    expiresAt: string;
  }): Promise<void> {
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `INSERT INTO sessions (id, user_id, token_hash, user_agent, ip_address, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(input.id, input.userId, input.tokenHash, input.userAgent, input.ipAddress, input.expiresAt, now);
  }

  async findValidSession(
    tokenHash: string,
    nowIso: string
  ): Promise<{ session: StoredSessionRecord; user: UserSummary } | null> {
    const row = this.getDb()
      .prepare(
        `SELECT s.id AS s_id, s.user_id, s.token_hash, s.expires_at, s.revoked_at,
                u.id, u.email, u.display_name, u.auth_provider, u.created_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?`
      )
      .get(tokenHash, nowIso) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      session: {
        id: String(row.s_id),
        userId: String(row.user_id),
        tokenHash: String(row.token_hash),
        expiresAt: String(row.expires_at),
        revokedAt: row.revoked_at ? String(row.revoked_at) : null
      },
      user: mapUserSummary(row)
    };
  }

  async revokeSession(tokenHash: string, revokedAtIso: string): Promise<void> {
    this.getDb().prepare(`UPDATE sessions SET revoked_at = ? WHERE token_hash = ?`).run(revokedAtIso, tokenHash);
  }

  async listChannelsByUser(userId: string): Promise<ChannelRecord[]> {
    const rows = this.getDb()
      .prepare(
        `SELECT c.*, a.publishing_mode, a.active, a.paused_reason
         FROM youtube_channels c
         LEFT JOIN automation_settings a ON a.channel_id = c.id
         WHERE c.user_id = ?
         ORDER BY c.created_at DESC`
      )
      .all(userId) as Record<string, unknown>[];
    return rows.map(mapChannelRow);
  }

  async getChannelById(userId: string, channelId: string): Promise<ChannelRecord | null> {
    const row = this.getDb()
      .prepare(
        `SELECT c.*, a.publishing_mode, a.active, a.paused_reason
         FROM youtube_channels c
         LEFT JOIN automation_settings a ON a.channel_id = c.id
         WHERE c.user_id = ? AND c.id = ?`
      )
      .get(userId, channelId) as Record<string, unknown> | undefined;
    return row ? mapChannelRow(row) : null;
  }

  async createChannel(userId: string, input: ChannelConfigInput): Promise<ChannelRecord> {
    const db = this.getDb();
    const channelUuid = crypto.randomUUID();
    const settingsUuid = crypto.randomUUID();
    const now = new Date().toISOString();
    const payload = buildChannelConfigPayload(input);
    db.exec('BEGIN');
    try {
      db.prepare(
        `INSERT INTO youtube_channels
         (id, user_id, channel_name, channel_url, niche, language, configuration_json, connection_status, profile_source, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'DISCONNECTED', ?, ?, ?)`
      ).run(
        channelUuid,
        userId,
        input.channelName,
        input.channelUrl || null,
        input.niche,
        input.language,
        JSON.stringify(payload),
        input.profileSource === 'dev_fixture' ? 'dev_fixture' : 'manual_profile',
        now,
        now
      );
      db.prepare(
        `INSERT INTO automation_settings (id, channel_id, publishing_mode, active, paused_reason, updated_at)
         VALUES (?, ?, ?, 0, 'Automation not yet started', ?)`
      ).run(settingsUuid, channelUuid, input.publishingMode, now);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    const created = await this.getChannelById(userId, channelUuid);
    if (!created) throw new Error('Failed to load newly created channel');
    return created;
  }

  async updateChannel(userId: string, channelId: string, input: ChannelConfigUpdate): Promise<ChannelRecord | null> {
    const existing = await this.getChannelById(userId, channelId);
    if (!existing) return null;
    const merged = mergeChannelConfigInput(existing, input);
    const now = new Date().toISOString();
    const db = this.getDb();
    db.exec('BEGIN');
    try {
      db.prepare(
        `UPDATE youtube_channels
         SET channel_name = ?, channel_url = ?, niche = ?, language = ?, configuration_json = ?, profile_source = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      ).run(
        merged.channelName,
        merged.channelUrl || null,
        merged.niche,
        merged.language,
        JSON.stringify(buildChannelConfigPayload(merged)),
        merged.profileSource,
        now,
        channelId,
        userId
      );
      db.prepare(`UPDATE automation_settings SET publishing_mode = ?, updated_at = ? WHERE channel_id = ?`).run(
        merged.publishingMode,
        now,
        channelId
      );
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return this.getChannelById(userId, channelId);
  }

  async deleteChannel(userId: string, channelId: string): Promise<boolean> {
    const res = this.getDb()
      .prepare(`DELETE FROM youtube_channels WHERE id = ? AND user_id = ?`)
      .run(channelId, userId);
    return Number(res.changes) > 0;
  }

  async setChannelAutomationState(
    userId: string,
    channelId: string,
    active: boolean,
    reason: string | null
  ): Promise<ChannelRecord | null> {
    const existing = await this.getChannelById(userId, channelId);
    if (!existing) return null;
    this.getDb()
      .prepare(`UPDATE automation_settings SET active = ?, paused_reason = ?, updated_at = ? WHERE channel_id = ?`)
      .run(active ? 1 : 0, reason, new Date().toISOString(), channelId);
    return this.getChannelById(userId, channelId);
  }

  async createOAuthState(input: {
    stateHash: string;
    userId: string;
    channelProfileId: string;
    requestedScopes: string[];
    expiresAt: string;
  }): Promise<void> {
    this.getDb()
      .prepare(
        `INSERT INTO oauth_states (id, state_hash, user_id, channel_profile_id, requested_scopes_json, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        input.stateHash,
        input.userId,
        input.channelProfileId,
        JSON.stringify(input.requestedScopes),
        input.expiresAt,
        new Date().toISOString()
      );
  }

  async consumeValidOAuthState(stateHash: string, nowIso: string): Promise<ConsumedOAuthState | null> {
    const db = this.getDb();
    db.exec('BEGIN IMMEDIATE');
    try {
      const row = db
        .prepare(`SELECT * FROM oauth_states WHERE state_hash = ? AND consumed_at IS NULL AND expires_at > ?`)
        .get(stateHash, nowIso) as Record<string, unknown> | undefined;
      if (!row) {
        db.exec('ROLLBACK');
        return null;
      }
      db.prepare(`UPDATE oauth_states SET consumed_at = ? WHERE id = ?`).run(nowIso, String(row.id));
      db.exec('COMMIT');
      return {
        userId: String(row.user_id),
        channelProfileId: String(row.channel_profile_id),
        requestedScopes: parseJsonColumn<string[]>(row.requested_scopes_json, [])
      };
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  async getChannelWithSecrets(userId: string, channelProfileId: string): Promise<ChannelOAuthSecretRow | null> {
    const row = this.getDb()
      .prepare(
        `SELECT c.*, a.publishing_mode, a.active, a.paused_reason
         FROM youtube_channels c
         LEFT JOIN automation_settings a ON a.channel_id = c.id
         WHERE c.user_id = ? AND c.id = ?`
      )
      .get(userId, channelProfileId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      channel: mapChannelRow(row),
      oauthTokensEncrypted: row.oauth_tokens_encrypted ? String(row.oauth_tokens_encrypted) : null
    };
  }

  async setChannelOAuthPending(userId: string, channelProfileId: string): Promise<ChannelRecord | null> {
    const res = this.getDb()
      .prepare(
        `UPDATE youtube_channels
         SET connection_status = 'AUTHORIZATION_PENDING', oauth_error_message = NULL, updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .run(new Date().toISOString(), channelProfileId, userId);
    if (Number(res.changes) === 0) return null;
    return this.getChannelById(userId, channelProfileId);
  }

  async saveVerifiedYoutubeConnection(input: {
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
  }): Promise<ChannelRecord> {
    this.getDb()
      .prepare(
        `UPDATE youtube_channels
         SET channel_id = ?,
             verified_channel_title = ?,
             verified_channel_handle = ?,
             verified_channel_thumbnail_url = ?,
             verified_subscriber_count = ?,
             granted_scopes_json = ?,
             oauth_tokens_encrypted = ?,
             access_token_expires_at = ?,
             refresh_token_status = ?,
             last_verified_at = ?,
             connection_status = 'CONNECTED',
             profile_source = 'verified_youtube',
             revoked_at = NULL,
             oauth_error_message = NULL,
             updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .run(
        input.youtubeChannelId,
        input.verifiedTitle,
        input.verifiedHandle,
        input.verifiedThumbnailUrl,
        input.verifiedSubscriberCount,
        JSON.stringify(input.grantedScopes),
        input.oauthTokensEncrypted,
        input.accessTokenExpiresAt,
        input.refreshTokenStatus,
        input.lastVerifiedAt,
        new Date().toISOString(),
        input.channelProfileId,
        input.userId
      );
    const updated = await this.getChannelById(input.userId, input.channelProfileId);
    if (!updated) throw new Error('Channel profile disappeared during OAuth persistence');
    return updated;
  }

  async updateChannelOAuthState(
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
  ): Promise<ChannelRecord | null> {
    const existing = await this.getChannelById(userId, channelProfileId);
    if (!existing) return null;
    const hasEnc = input.oauthTokensEncrypted !== undefined ? 1 : 0;
    const hasExp = input.accessTokenExpiresAt !== undefined ? 1 : 0;
    this.getDb()
      .prepare(
        `UPDATE youtube_channels
         SET connection_status = ?,
             refresh_token_status = COALESCE(?, refresh_token_status),
             oauth_tokens_encrypted = CASE WHEN ? = 1 THEN ? ELSE oauth_tokens_encrypted END,
             access_token_expires_at = CASE WHEN ? = 1 THEN ? ELSE access_token_expires_at END,
             last_verified_at = COALESCE(?, last_verified_at),
             oauth_error_message = ?,
             revoked_at = COALESCE(?, revoked_at),
             updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .run(
        input.connectionStatus,
        input.refreshTokenStatus ?? null,
        hasEnc,
        input.oauthTokensEncrypted ?? null,
        hasExp,
        input.accessTokenExpiresAt ?? null,
        input.lastVerifiedAt ?? null,
        input.oauthErrorMessage ?? null,
        input.revokedAt ?? null,
        new Date().toISOString(),
        channelProfileId,
        userId
      );
    return this.getChannelById(userId, channelProfileId);
  }

  async disconnectYoutubeChannel(
    userId: string,
    channelProfileId: string,
    revokedAtIso: string
  ): Promise<ChannelRecord | null> {
    const existing = await this.getChannelById(userId, channelProfileId);
    if (!existing) return null;
    const db = this.getDb();
    const now = new Date().toISOString();
    db.exec('BEGIN');
    try {
      db.prepare(
        `UPDATE youtube_channels
         SET channel_id = NULL,
             verified_channel_title = NULL,
             verified_channel_handle = NULL,
             verified_channel_thumbnail_url = NULL,
             verified_subscriber_count = NULL,
             granted_scopes_json = '[]',
             oauth_tokens_encrypted = NULL,
             access_token_expires_at = NULL,
             refresh_token_status = 'missing',
             connection_status = 'DISCONNECTED',
             profile_source = 'manual_profile',
             revoked_at = ?,
             oauth_error_message = NULL,
             updated_at = ?
         WHERE id = ? AND user_id = ?`
      ).run(revokedAtIso, now, channelProfileId, userId);
      db.prepare(
        `UPDATE automation_settings
         SET active = 0, paused_reason = 'YouTube account disconnected', updated_at = ?
         WHERE channel_id = ?`
      ).run(now, channelProfileId);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return this.getChannelById(userId, channelProfileId);
  }

  async recordApiQuotaUsage(input: {
    provider: string;
    operation: string;
    units: number;
    channelProfileId?: string | null;
    httpStatus?: number | null;
  }): Promise<void> {
    this.getDb()
      .prepare(
        `INSERT INTO api_quota_usage (id, provider, operation, units, channel_profile_id, http_status, recorded_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        input.provider,
        input.operation,
        input.units,
        input.channelProfileId ?? null,
        input.httpStatus ?? null,
        new Date().toISOString()
      );
  }

  async getDailyApiQuotaUsed(provider: string, sinceIso: string): Promise<number> {
    const row = this.getDb()
      .prepare(`SELECT COALESCE(SUM(units), 0) AS total FROM api_quota_usage WHERE provider = ? AND recorded_at >= ?`)
      .get(provider, sinceIso) as { total: number };
    return Number(row?.total ?? 0);
  }

  async listTasksByUser(userId: string, stateFilter?: TaskState): Promise<TaskRecord[]> {
    const rows = (
      stateFilter
        ? this.getDb()
            .prepare(`SELECT * FROM tasks WHERE user_id = ? AND state = ? ORDER BY created_at DESC LIMIT 100`)
            .all(userId, stateFilter)
        : this.getDb()
            .prepare(`SELECT * FROM tasks WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`)
            .all(userId)
    ) as Record<string, unknown>[];
    const results: TaskRecord[] = [];
    for (const row of rows) {
      const events = await this.getTaskEvents(String(row.id));
      results.push(mapTaskRow(row, events));
    }
    return results;
  }

  async getTaskById(userId: string, taskId: string): Promise<TaskRecord | null> {
    const row = this.getDb()
      .prepare(`SELECT * FROM tasks WHERE id = ? AND user_id = ?`)
      .get(taskId, userId) as Record<string, unknown> | undefined;
    if (!row) return null;
    const events = await this.getTaskEvents(taskId);
    return mapTaskRow(row, events);
  }

  async countQueuedTasks(): Promise<number> {
    const row = this.getDb().prepare(`SELECT COUNT(*) AS count FROM tasks WHERE state = 'QUEUED'`).get() as {
      count: number;
    };
    return Number(row?.count ?? 0);
  }

  async createTask(userId: string, input: CreateTaskInput): Promise<CreateTaskResult> {
    const db = this.getDb();
    const existing = db
      .prepare(`SELECT * FROM tasks WHERE idempotency_key = ?`)
      .get(input.idempotencyKey) as Record<string, unknown> | undefined;
    if (existing) {
      if (String(existing.user_id) !== userId) {
        throw new Error('Idempotency key conflict');
      }
      const events = await this.getTaskEvents(String(existing.id));
      return { task: mapTaskRow(existing, events), created: false };
    }
    const taskId = crypto.randomUUID();
    const now = new Date().toISOString();
    db.exec('BEGIN');
    try {
      db.prepare(
        `INSERT INTO tasks
         (id, user_id, channel_id, objective, trigger_source, state, skill_refs_json, resource_reqs_json, idempotency_key, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'QUEUED', ?, ?, ?, ?, ?)`
      ).run(
        taskId,
        userId,
        input.channelId ?? null,
        input.objective,
        input.triggerSource,
        JSON.stringify(input.skillRefs),
        JSON.stringify(input.resourceReqs),
        input.idempotencyKey,
        now,
        now
      );
      db.prepare(
        `INSERT INTO job_events (id, task_id, event, verification_evidence_json, timestamp)
         VALUES (?, ?, 'STATE_QUEUED', ?, ?)`
      ).run(crypto.randomUUID(), taskId, JSON.stringify({ triggerSource: input.triggerSource }), now);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    const created = await this.getTaskById(userId, taskId);
    if (!created) throw new Error('Failed to load created task');
    return { task: created, created: true };
  }

  async transitionTask(
    taskId: string,
    nextState: TaskState,
    options?: {
      eventName?: string;
      verificationEvidence?: Record<string, unknown>;
      errorInfo?: string | null;
      cancelledAt?: string | null;
      resultEvidence?: Record<string, unknown> | null;
    }
  ): Promise<TaskRecord | null> {
    const db = this.getDb();
    let userId: string | null = null;
    db.exec('BEGIN IMMEDIATE');
    try {
      const row = db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(taskId) as Record<string, unknown> | undefined;
      if (!row) {
        db.exec('ROLLBACK');
        return null;
      }
      userId = String(row.user_id);
      assertValidTaskTransition(row.state as TaskState, nextState);
      const now = new Date().toISOString();
      const clearLease = nextState === 'CANCELLED' || nextState === 'ANALYZED' || nextState === 'FAILED' || nextState === 'BLOCKED';
      db.prepare(
        `UPDATE tasks
         SET state = ?,
             error_info = COALESCE(?, error_info),
             cancelled_at = COALESCE(?, cancelled_at),
             result_evidence_json = COALESCE(?, result_evidence_json),
             leased_by_worker_id = CASE WHEN ? = 1 THEN NULL ELSE leased_by_worker_id END,
             lease_expires_at = CASE WHEN ? = 1 THEN NULL ELSE lease_expires_at END,
             updated_at = ?
         WHERE id = ?`
      ).run(
        nextState,
        options?.errorInfo ?? null,
        options?.cancelledAt ?? null,
        options?.resultEvidence ? JSON.stringify(redactSensitiveData(options.resultEvidence)) : null,
        clearLease ? 1 : 0,
        clearLease ? 1 : 0,
        now,
        taskId
      );
      db.prepare(
        `INSERT INTO job_events (id, task_id, event, verification_evidence_json, timestamp)
         VALUES (?, ?, ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        taskId,
        options?.eventName ?? `STATE_${nextState}`,
        JSON.stringify(redactSensitiveData(options?.verificationEvidence ?? {})),
        now
      );
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return userId ? this.getTaskById(userId, taskId) : null;
  }

  async claimNextQueuedTask(workerId: string, leaseSeconds = 300): Promise<TaskRecord | null> {
    const db = this.getDb();
    let claimedId: string | null = null;
    let userId: string | null = null;
    db.exec('BEGIN IMMEDIATE');
    try {
      const row = db
        .prepare(`SELECT * FROM tasks WHERE state = 'QUEUED' ORDER BY created_at ASC LIMIT 1`)
        .get() as Record<string, unknown> | undefined;
      if (!row) {
        db.exec('COMMIT');
        return null;
      }
      claimedId = String(row.id);
      userId = String(row.user_id);
      const now = new Date();
      const nowIso = now.toISOString();
      const leaseExpiresAt = new Date(now.getTime() + leaseSeconds * 1000).toISOString();
      db.prepare(
        `UPDATE tasks
         SET state = 'RUNNING',
             leased_by_worker_id = ?,
             lease_expires_at = ?,
             heartbeat_at = ?,
             updated_at = ?
         WHERE id = ?`
      ).run(workerId, leaseExpiresAt, nowIso, nowIso, claimedId);
      db.prepare(
        `INSERT INTO job_events (id, task_id, event, verification_evidence_json, timestamp)
         VALUES (?, ?, 'LEASE_CLAIMED', ?, ?)`
      ).run(crypto.randomUUID(), claimedId, JSON.stringify({ workerId, leaseExpiresAt }), nowIso);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return claimedId && userId ? this.getTaskById(userId, claimedId) : null;
  }

  async renewTaskLease(
    taskId: string,
    workerId: string,
    leaseSeconds: number,
    progressNote?: string
  ): Promise<LeaseMutationResult> {
    const db = this.getDb();
    let userId: string | null = null;
    db.exec('BEGIN IMMEDIATE');
    try {
      const row = db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(taskId) as Record<string, unknown> | undefined;
      if (!row) {
        db.exec('ROLLBACK');
        return { status: 'not_found' };
      }
      userId = String(row.user_id);
      const currentState = row.state as TaskState;
      if (currentState !== 'RUNNING') {
        db.exec('ROLLBACK');
        return { status: 'invalid_state', currentState };
      }
      const owner = row.leased_by_worker_id ? String(row.leased_by_worker_id) : null;
      if (owner !== workerId) {
        db.exec('ROLLBACK');
        return { status: 'lease_ownership_mismatch', currentOwner: owner };
      }
      const now = new Date();
      const nowIso = now.toISOString();
      const nextExpiry = new Date(now.getTime() + leaseSeconds * 1000).toISOString();
      db.prepare(`UPDATE tasks SET lease_expires_at = ?, heartbeat_at = ?, updated_at = ? WHERE id = ?`).run(
        nextExpiry,
        nowIso,
        nowIso,
        taskId
      );
      if (progressNote) {
        db.prepare(
          `INSERT INTO job_events (id, task_id, event, verification_evidence_json, timestamp)
           VALUES (?, ?, 'WORKER_HEARTBEAT', ?, ?)`
        ).run(crypto.randomUUID(), taskId, JSON.stringify({ workerId, progressNote, leaseExpiresAt: nextExpiry }), nowIso);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    const task = await this.getTaskById(userId!, taskId);
    return { status: 'updated', task: task! };
  }

  async completeLeasedTask(
    taskId: string,
    workerId: string,
    nextState: 'RUNNING' | 'ANALYZED' | 'FAILED' | 'BLOCKED',
    options?: {
      retryable?: boolean;
      verificationEvidence?: Record<string, unknown>;
      errorInfo?: string | null;
    }
  ): Promise<LeaseMutationResult> {
    const db = this.getDb();
    let userId: string | null = null;
    db.exec('BEGIN IMMEDIATE');
    try {
      const row = db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(taskId) as Record<string, unknown> | undefined;
      if (!row) {
        db.exec('ROLLBACK');
        return { status: 'not_found' };
      }
      userId = String(row.user_id);
      const currentState = row.state as TaskState;
      if (currentState !== 'RUNNING') {
        db.exec('ROLLBACK');
        return { status: 'invalid_state', currentState };
      }
      const owner = row.leased_by_worker_id ? String(row.leased_by_worker_id) : null;
      if (owner !== workerId) {
        db.exec('ROLLBACK');
        return { status: 'lease_ownership_mismatch', currentOwner: owner };
      }

      const nowIso = new Date().toISOString();
      const retryCount = Number(row.retry_count ?? 0);
      const maxRetries = Number(row.max_retries ?? 3);
      const shouldRetry =
        Boolean(options?.retryable) && (nextState === 'FAILED' || nextState === 'BLOCKED') && retryCount < maxRetries;
      const evidence = redactSensitiveData({ workerId, ...(options?.verificationEvidence ?? {}) });

      if (shouldRetry) {
        db.prepare(
          `UPDATE tasks
           SET state = 'QUEUED',
               retry_count = ?,
               error_info = COALESCE(?, error_info),
               leased_by_worker_id = NULL,
               lease_expires_at = NULL,
               updated_at = ?
           WHERE id = ?`
        ).run(retryCount + 1, options?.errorInfo ?? null, nowIso, taskId);
        db.prepare(
          `INSERT INTO job_events (id, task_id, event, verification_evidence_json, timestamp)
           VALUES (?, ?, 'RETRY_SCHEDULED', ?, ?)`
        ).run(
          crypto.randomUUID(),
          taskId,
          JSON.stringify({ ...(evidence as Record<string, unknown>), nextRetryCount: retryCount + 1, maxRetries }),
          nowIso
        );
      } else {
        assertValidTaskTransition(currentState, nextState);
        const clearLease = nextState !== 'RUNNING';
        db.prepare(
          `UPDATE tasks
           SET state = ?,
               error_info = COALESCE(?, error_info),
               result_evidence_json = ?,
               leased_by_worker_id = CASE WHEN ? = 1 THEN NULL ELSE leased_by_worker_id END,
               lease_expires_at = CASE WHEN ? = 1 THEN NULL ELSE lease_expires_at END,
               updated_at = ?
           WHERE id = ?`
        ).run(
          nextState,
          options?.errorInfo ?? null,
          JSON.stringify(evidence),
          clearLease ? 1 : 0,
          clearLease ? 1 : 0,
          nowIso,
          taskId
        );
        db.prepare(
          `INSERT INTO job_events (id, task_id, event, verification_evidence_json, timestamp)
           VALUES (?, ?, ?, ?, ?)`
        ).run(crypto.randomUUID(), taskId, `WORKER_${nextState}`, JSON.stringify(evidence), nowIso);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    const task = await this.getTaskById(userId!, taskId);
    return { status: 'updated', task: task! };
  }

  async reclaimExpiredLeases(nowIso = new Date().toISOString()): Promise<TaskRecord[]> {
    const db = this.getDb();
    const recoveredPairs: Array<{ id: string; userId: string }> = [];
    db.exec('BEGIN IMMEDIATE');
    try {
      const expired = db
        .prepare(`SELECT * FROM tasks WHERE state = 'RUNNING' AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?`)
        .all(nowIso) as Record<string, unknown>[];
      for (const row of expired) {
        const taskId = String(row.id);
        const userId = String(row.user_id);
        const retryCount = Number(row.retry_count ?? 0);
        const maxRetries = Number(row.max_retries ?? 3);
        const previousWorker = row.leased_by_worker_id ? String(row.leased_by_worker_id) : null;
        if (retryCount < maxRetries) {
          db.prepare(
            `UPDATE tasks
             SET state = 'QUEUED',
                 retry_count = ?,
                 error_info = 'Worker lease expired before completion; requeued for retry',
                 leased_by_worker_id = NULL,
                 lease_expires_at = NULL,
                 updated_at = ?
             WHERE id = ?`
          ).run(retryCount + 1, nowIso, taskId);
          db.prepare(
            `INSERT INTO job_events (id, task_id, event, verification_evidence_json, timestamp)
             VALUES (?, ?, 'LEASE_EXPIRED_REQUEUED', ?, ?)`
          ).run(
            crypto.randomUUID(),
            taskId,
            JSON.stringify({ previousWorker, retryCount: retryCount + 1, maxRetries }),
            nowIso
          );
        } else {
          db.prepare(
            `UPDATE tasks
             SET state = 'FAILED',
                 error_info = 'Worker lease expired and max retries exhausted',
                 leased_by_worker_id = NULL,
                 lease_expires_at = NULL,
                 updated_at = ?
             WHERE id = ?`
          ).run(nowIso, taskId);
          db.prepare(
            `INSERT INTO job_events (id, task_id, event, verification_evidence_json, timestamp)
             VALUES (?, ?, 'LEASE_EXPIRED_MAX_RETRIES', ?, ?)`
          ).run(crypto.randomUUID(), taskId, JSON.stringify({ previousWorker, retryCount, maxRetries }), nowIso);
        }
        recoveredPairs.push({ id: taskId, userId });
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    const results: TaskRecord[] = [];
    for (const pair of recoveredPairs) {
      const task = await this.getTaskById(pair.userId, pair.id);
      if (task) results.push(task);
    }
    return results;
  }

  async upsertWorkerHeartbeat(input: WorkerHeartbeatInput): Promise<WorkerHeartbeatRecord> {
    const now = new Date().toISOString();
    const db = this.getDb();
    db.prepare(
      `INSERT INTO worker_heartbeats (worker_id, environment, ffmpeg_version, capabilities_json, status, last_seen_at, started_at)
       VALUES (?, ?, ?, ?, 'online', ?, ?)
       ON CONFLICT(worker_id) DO UPDATE SET
         environment = excluded.environment,
         ffmpeg_version = excluded.ffmpeg_version,
         capabilities_json = excluded.capabilities_json,
         status = 'online',
         last_seen_at = excluded.last_seen_at`
    ).run(input.workerId, input.environment, input.ffmpegVersion, JSON.stringify(input.capabilities), now, now);
    const row = db
      .prepare(`SELECT * FROM worker_heartbeats WHERE worker_id = ?`)
      .get(input.workerId) as Record<string, unknown>;
    return mapWorkerRow(row);
  }

  async listWorkers(): Promise<WorkerHeartbeatRecord[]> {
    const rows = this.getDb()
      .prepare(`SELECT * FROM worker_heartbeats ORDER BY last_seen_at DESC`)
      .all() as Record<string, unknown>[];
    return rows.map(mapWorkerRow);
  }

  async recordWorkerDispatchRun(input: {
    triggerSource: string;
    taskId: string | null;
    status: string;
    details?: Record<string, unknown>;
  }): Promise<void> {
    this.getDb()
      .prepare(
        `INSERT INTO worker_dispatch_runs (id, dispatched_at, trigger_source, task_id, status, details_json)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        new Date().toISOString(),
        input.triggerSource,
        input.taskId,
        input.status,
        JSON.stringify(redactSensitiveData(input.details ?? {}))
      );
  }

  async countWorkerDispatchRunsSince(sinceIso: string): Promise<number> {
    const row = this.getDb()
      .prepare(`SELECT COUNT(*) AS count FROM worker_dispatch_runs WHERE dispatched_at >= ?`)
      .get(sinceIso) as { count: number };
    return Number(row?.count ?? 0);
  }

  async getLatestWorkerDispatchAt(): Promise<string | null> {
    const row = this.getDb()
      .prepare(`SELECT dispatched_at FROM worker_dispatch_runs WHERE status = 'dispatched' ORDER BY dispatched_at DESC LIMIT 1`)
      .get() as { dispatched_at?: string } | undefined;
    return row?.dispatched_at ?? null;
  }

  async hasActiveWorkerLease(nowIso = new Date().toISOString()): Promise<boolean> {
    const taskRow = this.getDb()
      .prepare(
        `SELECT 1 AS hit FROM tasks WHERE state IN ('RUNNING', 'RENDERING', 'QUALITY_CHECK')
         AND (lease_expires_at IS NULL OR lease_expires_at > ?) LIMIT 1`
      )
      .get(nowIso) as { hit: number } | undefined;
    if (taskRow) return true;
    const renderRow = this.getDb()
      .prepare(
        `SELECT 1 AS hit FROM video_render_jobs WHERE state IN ('PROCESSING', 'VALIDATING')
         AND (lease_expires_at IS NULL OR lease_expires_at > ?) LIMIT 1`
      )
      .get(nowIso) as { hit: number } | undefined;
    if (renderRow) return true;
    const uploadRow = this.getDb()
      .prepare(
        `SELECT 1 AS hit FROM youtube_upload_jobs
         WHERE state IN ('VALIDATING', 'AUTHORIZING', 'UPLOAD_INITIALIZING', 'UPLOADING', 'UPLOAD_RESUMING', 'UPLOAD_VERIFICATION')
           AND (lease_expires_at IS NULL OR lease_expires_at > ?) LIMIT 1`
      )
      .get(nowIso) as { hit: number } | undefined;
    return Boolean(uploadRow);
  }

  async estimateMonthlyWorkerMinutesSince(sinceIso: string): Promise<number> {
    const renderRow = this.getDb()
      .prepare(`SELECT COALESCE(SUM(render_duration_ms), 0) AS render_ms FROM video_render_jobs WHERE created_at >= ?`)
      .get(sinceIso) as { render_ms: number };
    const dispatchRow = this.getDb()
      .prepare(
        `SELECT COUNT(*) AS count FROM worker_dispatch_runs WHERE status = 'dispatched' AND dispatched_at >= ?`
      )
      .get(sinceIso) as { count: number };
    const renderMs = Number(renderRow?.render_ms ?? 0);
    const dispatchCount = Number(dispatchRow?.count ?? 0);
    return Number((renderMs / 60_000 + dispatchCount * 2.5).toFixed(1));
  }

  async recordStorageObject(input: {
    taskId?: string | null;
    projectId?: string | null;
    category: StorageAssetCategory;
    provider: string;
    objectKey: string;
    sizeBytes: number;
    mimeType: string;
    checksumSha256: string;
    expiresAt: string | null;
  }): Promise<StorageObjectRecord> {
    const db = this.getDb();
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO storage_objects
       (id, task_id, project_id, category, provider, object_key, size_bytes, mime_type, checksum_sha256, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(object_key) DO UPDATE SET
         size_bytes = excluded.size_bytes,
         checksum_sha256 = excluded.checksum_sha256,
         expires_at = excluded.expires_at,
         deleted_at = NULL`
    ).run(
      id,
      input.taskId ?? null,
      input.projectId ?? null,
      input.category,
      input.provider,
      input.objectKey,
      input.sizeBytes,
      input.mimeType,
      input.checksumSha256,
      input.expiresAt,
      now
    );
    const row = db
      .prepare(`SELECT * FROM storage_objects WHERE object_key = ?`)
      .get(input.objectKey) as Record<string, unknown>;
    return mapStorageObjectRow(row);
  }

  async getStorageObjectByKey(objectKey: string): Promise<StorageObjectRecord | null> {
    const row = this.getDb()
      .prepare(`SELECT * FROM storage_objects WHERE object_key = ?`)
      .get(objectKey) as Record<string, unknown> | undefined;
    return row ? mapStorageObjectRow(row) : null;
  }

  async listExpiredStorageObjects(nowIso: string): Promise<StorageObjectRecord[]> {
    const rows = this.getDb()
      .prepare(`SELECT * FROM storage_objects WHERE deleted_at IS NULL AND expires_at IS NOT NULL AND expires_at <= ?`)
      .all(nowIso) as Record<string, unknown>[];
    return rows.map(mapStorageObjectRow);
  }

  async markStorageObjectDeleted(id: string, deletedAtIso: string): Promise<void> {
    this.getDb().prepare(`UPDATE storage_objects SET deleted_at = ? WHERE id = ?`).run(deletedAtIso, id);
  }

  async getActiveStorageUsageBytes(provider?: string): Promise<number> {
    const row = (
      provider
        ? this.getDb()
            .prepare(`SELECT COALESCE(SUM(size_bytes), 0) AS total FROM storage_objects WHERE deleted_at IS NULL AND provider = ?`)
            .get(provider)
        : this.getDb()
            .prepare(`SELECT COALESCE(SUM(size_bytes), 0) AS total FROM storage_objects WHERE deleted_at IS NULL`)
            .get()
    ) as { total: number };
    return Number(row?.total ?? 0);
  }

  async recordSecurityEvent(input: {
    eventType: string;
    severity: SecurityEventRecord['severity'];
    source: string;
    ipAddress: string | null;
    details: Record<string, unknown>;
  }): Promise<void> {
    this.getDb()
      .prepare(
        `INSERT INTO security_events (id, event_type, severity, source, ip_address, details_json, timestamp)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        input.eventType,
        input.severity,
        input.source,
        input.ipAddress,
        JSON.stringify(redactSensitiveData(input.details)),
        new Date().toISOString()
      );
  }

  async listSecurityEvents(limit = 50): Promise<SecurityEventRecord[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const rows = this.getDb()
      .prepare(`SELECT * FROM security_events ORDER BY timestamp DESC LIMIT ?`)
      .all(safeLimit) as Record<string, unknown>[];
    return rows.map(mapSecurityEventRow);
  }

  async createChannelMemory(
    channelId: string,
    input: z.output<typeof CreateChannelMemorySchema>
  ): Promise<ChannelMemoryRecord> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `INSERT INTO channel_memory
         (id, channel_id, memory_type, content_json, source, confidence, confirmation_status, related_project_id, related_video_id, correction_history_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?)`
      )
      .run(
        id,
        channelId,
        input.category,
        JSON.stringify(redactSensitiveData(input.content)),
        input.source,
        input.confidence,
        input.confirmationStatus,
        input.relatedProjectId ?? null,
        input.relatedVideoId ?? null,
        now,
        now
      );
    const created = await this.getChannelMemoryById(channelId, id);
    if (!created) throw new Error('Failed to load created channel memory');
    return created;
  }

  async listChannelMemory(
    channelId: string,
    filters?: { category?: MemoryCategory; confirmationStatus?: MemoryConfirmationStatus }
  ): Promise<ChannelMemoryRecord[]> {
    const conditions = ['channel_id = ?'];
    const params: Array<string> = [channelId];
    if (filters?.category) {
      conditions.push('memory_type = ?');
      params.push(filters.category);
    }
    if (filters?.confirmationStatus) {
      conditions.push('confirmation_status = ?');
      params.push(filters.confirmationStatus);
    }
    const rows = this.getDb()
      .prepare(`SELECT * FROM channel_memory WHERE ${conditions.join(' AND ')} ORDER BY updated_at DESC LIMIT 200`)
      .all(...params) as Record<string, unknown>[];
    return rows.map(mapChannelMemoryRow);
  }

  async getChannelMemoryById(channelId: string, memoryId: string): Promise<ChannelMemoryRecord | null> {
    const row = this.getDb()
      .prepare(`SELECT * FROM channel_memory WHERE id = ? AND channel_id = ?`)
      .get(memoryId, channelId) as Record<string, unknown> | undefined;
    return row ? mapChannelMemoryRow(row) : null;
  }

  async correctChannelMemory(
    channelId: string,
    memoryId: string,
    input: {
      content?: Record<string, unknown>;
      confirmationStatus?: MemoryConfirmationStatus;
      confidence?: number;
      reason: string;
    }
  ): Promise<ChannelMemoryRecord | null> {
    const db = this.getDb();
    db.exec('BEGIN IMMEDIATE');
    try {
      const row = db
        .prepare(`SELECT * FROM channel_memory WHERE id = ? AND channel_id = ?`)
        .get(memoryId, channelId) as Record<string, unknown> | undefined;
      if (!row) {
        db.exec('ROLLBACK');
        return null;
      }
      const existing = mapChannelMemoryRow(row);
      const now = new Date().toISOString();
      const nextHistory = [
        ...existing.correctionHistory,
        {
          correctedAt: now,
          previousContent: existing.content,
          previousConfirmationStatus: existing.confirmationStatus,
          reason: input.reason
        }
      ];
      const nextContent = input.content
        ? (redactSensitiveData(input.content) as Record<string, unknown>)
        : existing.content;
      const nextStatus = input.confirmationStatus ?? 'confirmed';
      const nextConfidence = input.confidence ?? existing.confidence;

      db.prepare(
        `UPDATE channel_memory
         SET content_json = ?, confirmation_status = ?, confidence = ?, correction_history_json = ?, updated_at = ?
         WHERE id = ? AND channel_id = ?`
      ).run(
        JSON.stringify(nextContent),
        nextStatus,
        nextConfidence,
        JSON.stringify(nextHistory),
        now,
        memoryId,
        channelId
      );
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return this.getChannelMemoryById(channelId, memoryId);
  }

  async deleteChannelMemory(channelId: string, memoryId: string): Promise<boolean> {
    const res = this.getDb()
      .prepare(`DELETE FROM channel_memory WHERE id = ? AND channel_id = ?`)
      .run(memoryId, channelId);
    return Number(res.changes) > 0;
  }

  async createTopicIdea(input: {
    channelId: string;
    topic: string;
    normalizedTopic: string;
    status: TopicIdeaStatus;
    notes: string | null;
    duplicateOverride: boolean;
    overrideReason: string | null;
    relevanceScore?: number;
  }): Promise<TopicIdeaRecord> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `INSERT INTO content_ideas
         (id, channel_id, topic, normalized_topic, research_json, relevance_score, status, duplicate_override, override_reason, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.channelId,
        input.topic,
        input.normalizedTopic,
        JSON.stringify({ notes: input.notes ?? undefined }),
        input.relevanceScore ?? 0,
        input.status,
        input.duplicateOverride ? 1 : 0,
        input.overrideReason,
        now,
        now
      );
    const row = this.getDb()
      .prepare(`SELECT * FROM content_ideas WHERE id = ?`)
      .get(id) as Record<string, unknown>;
    return mapTopicIdeaRow(row);
  }

  async listTopicIdeas(channelId: string, statusFilter?: TopicIdeaStatus): Promise<TopicIdeaRecord[]> {
    const rows = (
      statusFilter
        ? this.getDb()
            .prepare(`SELECT * FROM content_ideas WHERE channel_id = ? AND status = ? ORDER BY created_at DESC LIMIT 200`)
            .all(channelId, statusFilter)
        : this.getDb()
            .prepare(`SELECT * FROM content_ideas WHERE channel_id = ? ORDER BY created_at DESC LIMIT 200`)
            .all(channelId)
    ) as Record<string, unknown>[];
    return rows.map(mapTopicIdeaRow);
  }

  async deleteTopicIdea(channelId: string, ideaId: string): Promise<boolean> {
    const res = this.getDb()
      .prepare(`DELETE FROM content_ideas WHERE id = ? AND channel_id = ?`)
      .run(ideaId, channelId);
    return Number(res.changes) > 0;
  }

  async upsertSkill(input: {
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
  }): Promise<SkillRecord> {
    const db = this.getDb();
    const now = new Date().toISOString();
    let targetId: string;
    db.exec('BEGIN IMMEDIATE');
    try {
      const existingRow = db
        .prepare(`SELECT * FROM ai_skills WHERE skill_name = ?`)
        .get(input.skillName) as Record<string, unknown> | undefined;
      if (existingRow) {
        targetId = String(existingRow.id);
        const prevHistory = parseJsonColumn<SkillChangeEntry[]>(existingRow.change_history_json, []);
        const nextHistory = [...prevHistory, input.changeEntry];
        db.prepare(
          `UPDATE ai_skills
           SET description = ?, repository_url = ?, commit_hash = ?, version = ?, license = ?,
               category = ?, execution_mode = ?, manifest_json = ?, permissions_json = ?,
               dependencies_json = ?, inspection_report_json = ?, security_status = ?,
               verification_status = ?, active = ?, last_verified_at = ?, change_history_json = ?, updated_at = ?
           WHERE id = ?`
        ).run(
          input.description,
          input.repositoryUrl,
          input.pinnedCommit,
          input.version,
          input.license,
          input.category,
          input.executionMode,
          JSON.stringify(input.manifest),
          JSON.stringify(input.requiredPermissions),
          JSON.stringify(input.dependencies),
          JSON.stringify(input.inspectionReport),
          input.securityStatus,
          input.securityStatus,
          input.active ? 1 : 0,
          input.lastVerifiedAt,
          JSON.stringify(nextHistory),
          now,
          targetId
        );
      } else {
        targetId = crypto.randomUUID();
        db.prepare(
          `INSERT INTO ai_skills
           (id, skill_name, description, repository_url, commit_hash, version, license, category,
            execution_mode, manifest_json, permissions_json, dependencies_json, inspection_report_json,
            security_status, verification_status, active, last_verified_at, change_history_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          targetId,
          input.skillName,
          input.description,
          input.repositoryUrl,
          input.pinnedCommit,
          input.version,
          input.license,
          input.category,
          input.executionMode,
          JSON.stringify(input.manifest),
          JSON.stringify(input.requiredPermissions),
          JSON.stringify(input.dependencies),
          JSON.stringify(input.inspectionReport),
          input.securityStatus,
          input.securityStatus,
          input.active ? 1 : 0,
          input.lastVerifiedAt,
          JSON.stringify([input.changeEntry]),
          now,
          now
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    const saved = await this.getSkillById(targetId);
    if (!saved) throw new Error('Failed to load upserted skill');
    return saved;
  }

  async listSkills(): Promise<SkillRecord[]> {
    const rows = this.getDb()
      .prepare(`SELECT * FROM ai_skills ORDER BY updated_at DESC`)
      .all() as Record<string, unknown>[];
    return rows.map(mapSkillRow);
  }

  async getSkillById(skillId: string): Promise<SkillRecord | null> {
    const row = this.getDb()
      .prepare(`SELECT * FROM ai_skills WHERE id = ?`)
      .get(skillId) as Record<string, unknown> | undefined;
    return row ? mapSkillRow(row) : null;
  }

  async setSkillActive(skillId: string, active: boolean, reason: string): Promise<SkillRecord | null> {
    const existing = await this.getSkillById(skillId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const nextHistory: SkillChangeEntry[] = [
      ...existing.changeHistory,
      {
        timestamp: now,
        action: active ? 'ACTIVATED' : 'DEACTIVATED',
        pinnedCommit: existing.pinnedCommit,
        note: reason
      }
    ];
    this.getDb()
      .prepare(`UPDATE ai_skills SET active = ?, change_history_json = ?, updated_at = ? WHERE id = ?`)
      .run(active ? 1 : 0, JSON.stringify(nextHistory), now, skillId);
    return this.getSkillById(skillId);
  }

  async deleteSkill(skillId: string): Promise<boolean> {
    const res = this.getDb().prepare(`DELETE FROM ai_skills WHERE id = ?`).run(skillId);
    return Number(res.changes) > 0;
  }

  async recordSkillExecution(input: {
    skillId: string;
    channelId: string | null;
    providerId: string;
    status: SkillExecutionRecord['status'];
    inputPayload: Record<string, unknown>;
    outputPayload: Record<string, unknown>;
    errorMessage?: string | null;
  }): Promise<SkillExecutionRecord> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `INSERT INTO skill_executions
         (id, skill_id, channel_id, provider_id, status, input_json, output_json, error_message, executed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.skillId,
        input.channelId,
        input.providerId,
        input.status,
        JSON.stringify(redactSensitiveData(input.inputPayload)),
        JSON.stringify(redactSensitiveData(input.outputPayload)),
        input.errorMessage ?? null,
        now
      );
    const row = this.getDb()
      .prepare(`SELECT * FROM skill_executions WHERE id = ?`)
      .get(id) as Record<string, unknown>;
    return mapSkillExecutionRow(row);
  }

  async listSkillExecutions(skillId?: string, limit = 50): Promise<SkillExecutionRecord[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const rows = (
      skillId
        ? this.getDb()
            .prepare(`SELECT * FROM skill_executions WHERE skill_id = ? ORDER BY executed_at DESC LIMIT ?`)
            .all(skillId, safeLimit)
        : this.getDb()
            .prepare(`SELECT * FROM skill_executions ORDER BY executed_at DESC LIMIT ?`)
            .all(safeLimit)
    ) as Record<string, unknown>[];
    return rows.map(mapSkillExecutionRow);
  }

  // Phase 4: AI Provider Governance
  async getAiProviderState(providerId: string): Promise<AiProviderStateRecord | null> {
    const row = this.getDb()
      .prepare(`SELECT * FROM ai_provider_state WHERE provider_id = ?`)
      .get(providerId) as Record<string, unknown> | undefined;
    return row ? mapAiProviderStateRow(row) : null;
  }

  async listAiProviderStates(): Promise<AiProviderStateRecord[]> {
    const rows = this.getDb()
      .prepare(`SELECT * FROM ai_provider_state ORDER BY provider_id ASC`)
      .all() as Record<string, unknown>[];
    return rows.map(mapAiProviderStateRow);
  }

  async recordAiProviderOutcome(input: {
    providerId: string;
    succeeded: boolean;
    errorCode?: string | null;
    blockProvider?: boolean;
    blockedReason?: string | null;
  }): Promise<AiProviderStateRecord> {
    const now = new Date().toISOString();
    const db = this.getDb();
    const existing = await this.getAiProviderState(input.providerId);

    if (!existing) {
      db.prepare(
        `INSERT INTO ai_provider_state
         (provider_id, blocked, blocked_reason, consecutive_errors, last_error_code, last_error_at, last_success_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        input.providerId,
        !input.succeeded && input.blockProvider ? 1 : 0,
        !input.succeeded && input.blockProvider ? (input.blockedReason ?? null) : null,
        input.succeeded ? 0 : 1,
        input.succeeded ? null : (input.errorCode ?? null),
        input.succeeded ? null : now,
        input.succeeded ? now : null,
        now
      );
    } else if (input.succeeded) {
      db.prepare(
        `UPDATE ai_provider_state
         SET consecutive_errors = 0, last_success_at = ?, updated_at = ?
         WHERE provider_id = ?`
      ).run(now, now, input.providerId);
    } else {
      const nextBlocked = existing.blocked || Boolean(input.blockProvider);
      const nextReason = input.blockProvider
        ? (input.blockedReason ?? existing.blockedReason)
        : existing.blockedReason;
      db.prepare(
        `UPDATE ai_provider_state
         SET blocked = ?, blocked_reason = ?, consecutive_errors = ?, last_error_code = ?, last_error_at = ?, updated_at = ?
         WHERE provider_id = ?`
      ).run(
        nextBlocked ? 1 : 0,
        nextReason,
        existing.consecutiveErrors + 1,
        input.errorCode ?? null,
        now,
        now,
        input.providerId
      );
    }
    return (await this.getAiProviderState(input.providerId))!;
  }

  async clearAiProviderBlock(providerId: string): Promise<AiProviderStateRecord | null> {
    const existing = await this.getAiProviderState(providerId);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `UPDATE ai_provider_state SET blocked = 0, blocked_reason = NULL, consecutive_errors = 0, updated_at = ? WHERE provider_id = ?`
      )
      .run(now, providerId);
    return this.getAiProviderState(providerId);
  }

  async recordAiUsage(input: {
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
  }): Promise<AiUsageRecord> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `INSERT INTO ai_provider_usage
         (id, user_id, channel_id, task_id, provider_id, model_id, operation, status, error_code, http_status,
          input_tokens, output_tokens, total_tokens, duration_ms, is_fixture, blocked_provider, details_json, recorded_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        id,
        input.userId,
        input.channelId,
        input.taskId,
        input.providerId,
        input.modelId,
        input.operation,
        input.status,
        input.errorCode ?? null,
        input.httpStatus ?? null,
        input.inputTokens,
        input.outputTokens,
        input.totalTokens,
        input.durationMs,
        input.isFixture ? 1 : 0,
        input.blockedProvider ? 1 : 0,
        JSON.stringify(redactSensitiveData(input.details ?? {})),
        now
      );
    const row = this.getDb()
      .prepare(`SELECT * FROM ai_provider_usage WHERE id = ?`)
      .get(id) as Record<string, unknown>;
    return mapAiUsageRow(row);
  }

  async listAiUsage(limit = 100): Promise<AiUsageRecord[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const rows = this.getDb()
      .prepare(`SELECT * FROM ai_provider_usage ORDER BY recorded_at DESC LIMIT ?`)
      .all(safeLimit) as Record<string, unknown>[];
    return rows.map(mapAiUsageRow);
  }

  async getAiUsageTotalsSince(
    sinceIso: string,
    providerId?: string
  ): Promise<{ requests: number; tokens: number }> {
    const row = (
      providerId
        ? this.getDb()
            .prepare(
              `SELECT COUNT(*) AS requests, COALESCE(SUM(total_tokens), 0) AS tokens
               FROM ai_provider_usage
               WHERE recorded_at >= ? AND provider_id = ? AND is_fixture = 0`
            )
            .get(sinceIso, providerId)
        : this.getDb()
            .prepare(
              `SELECT COUNT(*) AS requests, COALESCE(SUM(total_tokens), 0) AS tokens
               FROM ai_provider_usage
               WHERE recorded_at >= ? AND is_fixture = 0`
            )
            .get(sinceIso)
    ) as { requests?: number; tokens?: number } | undefined;
    return {
      requests: Number(row?.requests ?? 0),
      tokens: Number(row?.tokens ?? 0)
    };
  }

  // Phase 4: Research Engine
  async createResearchSession(input: {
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
  }): Promise<ResearchSessionRecord> {
    const db = this.getDb();
    const sessionId = crypto.randomUUID();
    const now = new Date().toISOString();
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `INSERT INTO research_sessions
         (id, user_id, channel_id, task_id, topic, status, summary, conflicts_json, facts_json,
          interpretations_json, limitations_json, provider_id, model_id, is_fixture, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      ).run(
        sessionId,
        input.userId,
        input.channelId,
        input.taskId ?? null,
        input.topic,
        input.status,
        input.summary,
        JSON.stringify(input.conflicts),
        JSON.stringify(input.facts),
        JSON.stringify(input.interpretations),
        JSON.stringify(input.limitations),
        input.providerId ?? null,
        input.modelId ?? null,
        input.isFixture ? 1 : 0,
        now,
        now
      );
      const insertSrc = db.prepare(
        `INSERT INTO research_sources
         (id, session_id, source_type, url, title, published_at, retrieved_at, content_excerpt,
          content_sha256, access_status, access_note, outdated_flag, claims_json, is_untrusted_data, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      );
      for (const src of input.sources) {
        insertSrc.run(
          crypto.randomUUID(),
          sessionId,
          src.sourceType,
          src.url,
          src.title,
          src.publishedAt,
          src.retrievedAt,
          src.contentExcerpt,
          src.contentSha256,
          src.accessStatus,
          src.accessNote,
          src.outdatedFlag ? 1 : 0,
          JSON.stringify(src.claims),
          src.isUntrustedData ? 1 : 0,
          now
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return (await this.getResearchSessionById(input.channelId, sessionId))!;
  }

  async listResearchSessions(channelId: string, limit = 30): Promise<ResearchSessionRecord[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const rows = this.getDb()
      .prepare(`SELECT * FROM research_sessions WHERE channel_id = ? ORDER BY created_at DESC LIMIT ?`)
      .all(channelId, safeLimit) as Record<string, unknown>[];
    const srcStmt = this.getDb().prepare(
      `SELECT * FROM research_sources WHERE session_id = ? ORDER BY created_at ASC`
    );
    return rows.map((row) =>
      mapResearchSessionRow(
        row,
        (srcStmt.all(String(row.id)) as Record<string, unknown>[]).map(mapResearchSourceRow)
      )
    );
  }

  async getResearchSessionById(channelId: string, sessionId: string): Promise<ResearchSessionRecord | null> {
    const row = this.getDb()
      .prepare(`SELECT * FROM research_sessions WHERE id = ? AND channel_id = ?`)
      .get(sessionId, channelId) as Record<string, unknown> | undefined;
    if (!row) return null;
    const srcRows = this.getDb()
      .prepare(`SELECT * FROM research_sources WHERE session_id = ? ORDER BY created_at ASC`)
      .all(sessionId) as Record<string, unknown>[];
    return mapResearchSessionRow(row, srcRows.map(mapResearchSourceRow));
  }

  // Phase 4: Content Candidates
  async createContentCandidate(input: {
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
  }): Promise<ContentCandidateRecord> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `INSERT INTO content_candidates
         (id, channel_id, research_session_id, idea_id, title, main_angle, viewer_benefit, intended_audience,
          research_requirements_json, supporting_references_json, estimated_complexity, recommended_duration_sec,
          duplicate_check_json, confidence, selection_explanation, ranking_score, status, provider_id, model_id,
          is_fixture, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        id,
        input.channelId,
        input.researchSessionId,
        input.ideaId ?? null,
        input.title,
        input.mainAngle,
        input.viewerBenefit,
        input.intendedAudience,
        JSON.stringify(input.researchRequirements),
        JSON.stringify(input.supportingReferences),
        input.estimatedComplexity,
        input.recommendedDurationSec,
        JSON.stringify(input.duplicateCheck),
        input.confidence,
        input.selectionExplanation,
        input.rankingScore,
        input.status ?? 'candidate',
        input.providerId,
        input.modelId,
        input.isFixture ? 1 : 0,
        now,
        now
      );
    return (await this.getContentCandidateById(input.channelId, id))!;
  }

  async listContentCandidates(
    channelId: string,
    statusFilter?: ContentCandidateStatus
  ): Promise<ContentCandidateRecord[]> {
    const rows = (
      statusFilter
        ? this.getDb()
            .prepare(
              `SELECT * FROM content_candidates WHERE channel_id = ? AND status = ?
               ORDER BY ranking_score DESC, created_at DESC LIMIT 100`
            )
            .all(channelId, statusFilter)
        : this.getDb()
            .prepare(
              `SELECT * FROM content_candidates WHERE channel_id = ?
               ORDER BY ranking_score DESC, created_at DESC LIMIT 100`
            )
            .all(channelId)
    ) as Record<string, unknown>[];
    return rows.map(mapContentCandidateRow);
  }

  async getContentCandidateById(channelId: string, candidateId: string): Promise<ContentCandidateRecord | null> {
    const row = this.getDb()
      .prepare(`SELECT * FROM content_candidates WHERE id = ? AND channel_id = ?`)
      .get(candidateId, channelId) as Record<string, unknown> | undefined;
    return row ? mapContentCandidateRow(row) : null;
  }

  async updateContentCandidate(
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
  ): Promise<ContentCandidateRecord | null> {
    const existing = await this.getContentCandidateById(channelId, candidateId);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `UPDATE content_candidates
         SET title = ?, main_angle = ?, viewer_benefit = ?, intended_audience = ?,
             recommended_duration_sec = ?, status = ?, idea_id = ?,
             duplicate_check_json = ?, updated_at = ?
         WHERE id = ? AND channel_id = ?`
      )
      .run(
        updates.title ?? existing.title,
        updates.mainAngle ?? existing.mainAngle,
        updates.viewerBenefit ?? existing.viewerBenefit,
        updates.intendedAudience ?? existing.intendedAudience,
        updates.recommendedDurationSec ?? existing.recommendedDurationSec,
        updates.status ?? existing.status,
        updates.ideaId === undefined ? existing.ideaId : updates.ideaId,
        JSON.stringify(updates.duplicateCheck ?? existing.duplicateCheck),
        now,
        candidateId,
        channelId
      );
    return this.getContentCandidateById(channelId, candidateId);
  }

  // Phase 4: Video Projects, Scripts, Storyboards, Claims & Generation History
  async createVideoProject(input: {
    channelId: string;
    ideaId?: string | null;
    title: string;
    durationSec: number;
    format: VideoFormat;
    status?: string;
  }): Promise<VideoProjectRecord> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `INSERT INTO video_projects
         (id, channel_id, idea_id, title, script_json, storyboard_json, duration_sec, format, status, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        id,
        input.channelId,
        input.ideaId ?? null,
        input.title,
        '{}',
        '[]',
        input.durationSec,
        input.format,
        input.status ?? 'draft',
        now,
        now
      );
    const row = this.getDb()
      .prepare(`SELECT * FROM video_projects WHERE id = ?`)
      .get(id) as Record<string, unknown>;
    return mapVideoProjectRow(row);
  }

  async listVideoProjects(channelId: string): Promise<VideoProjectRecord[]> {
    const rows = this.getDb()
      .prepare(`SELECT * FROM video_projects WHERE channel_id = ? ORDER BY updated_at DESC LIMIT 100`)
      .all(channelId) as Record<string, unknown>[];
    return rows.map(mapVideoProjectRow);
  }

  async getVideoProjectById(userId: string, projectId: string): Promise<VideoProjectRecord | null> {
    const row = this.getDb()
      .prepare(
        `SELECT vp.* FROM video_projects vp
         INNER JOIN youtube_channels yc ON yc.id = vp.channel_id
         WHERE vp.id = ? AND yc.user_id = ?`
      )
      .get(projectId, userId) as Record<string, unknown> | undefined;
    return row ? mapVideoProjectRow(row) : null;
  }

  async updateVideoProjectStatus(projectId: string, status: string): Promise<void> {
    this.getDb()
      .prepare(`UPDATE video_projects SET status = ?, updated_at = ? WHERE id = ?`)
      .run(status, new Date().toISOString(), projectId);
  }

  async createScriptVersion(input: {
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
  }): Promise<ScriptVersionRecord> {
    const db = this.getDb();
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.exec('BEGIN IMMEDIATE');
    try {
      const verRow = db
        .prepare(`SELECT COALESCE(MAX(version_number), 0) + 1 AS next_ver FROM script_versions WHERE project_id = ?`)
        .get(input.projectId) as { next_ver: number };
      const versionNumber = Number(verRow?.next_ver ?? 1);
      db.prepare(
        `INSERT INTO script_versions
         (id, project_id, channel_id, version_number, status, language, title, hook, sections_json,
          full_text, word_count, estimated_duration_sec, provider_id, model_id, skill_id, is_fixture, notes, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      ).run(
        id,
        input.projectId,
        input.channelId,
        versionNumber,
        input.status ?? 'draft',
        input.language,
        input.title,
        input.hook,
        JSON.stringify(input.sections),
        input.fullText,
        input.wordCount,
        input.estimatedDurationSec,
        input.providerId,
        input.modelId,
        input.skillId,
        input.isFixture ? 1 : 0,
        input.notes,
        now
      );
      db.prepare(`UPDATE video_projects SET updated_at = ? WHERE id = ?`).run(now, input.projectId);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return (await this.getScriptVersionById(input.projectId, id))!;
  }

  async listScriptVersions(projectId: string): Promise<ScriptVersionRecord[]> {
    const rows = this.getDb()
      .prepare(`SELECT * FROM script_versions WHERE project_id = ? ORDER BY version_number DESC`)
      .all(projectId) as Record<string, unknown>[];
    return rows.map(mapScriptVersionRow);
  }

  async getScriptVersionById(projectId: string, versionId: string): Promise<ScriptVersionRecord | null> {
    const row = this.getDb()
      .prepare(`SELECT * FROM script_versions WHERE project_id = ? AND id = ?`)
      .get(projectId, versionId) as Record<string, unknown> | undefined;
    return row ? mapScriptVersionRow(row) : null;
  }

  async approveScriptVersion(projectId: string, versionId: string): Promise<ScriptVersionRecord | null> {
    const db = this.getDb();
    const now = new Date().toISOString();
    db.exec('BEGIN IMMEDIATE');
    try {
      const target = db
        .prepare(`SELECT * FROM script_versions WHERE project_id = ? AND id = ?`)
        .get(projectId, versionId) as Record<string, unknown> | undefined;
      if (!target) {
        db.exec('ROLLBACK');
        return null;
      }
      db.prepare(
        `UPDATE script_versions SET status = 'superseded' WHERE project_id = ? AND status = 'approved' AND id <> ?`
      ).run(projectId, versionId);
      db.prepare(`UPDATE script_versions SET status = 'approved', approved_at = ? WHERE id = ?`).run(
        now,
        versionId
      );
      const updated = db
        .prepare(`SELECT * FROM script_versions WHERE id = ?`)
        .get(versionId) as Record<string, unknown>;
      const mapped = mapScriptVersionRow(updated);
      db.prepare(
        `UPDATE video_projects SET script_json = ?, title = ?, duration_sec = ?, status = 'script_approved', updated_at = ?
         WHERE id = ?`
      ).run(
        JSON.stringify({ versionId: mapped.id, versionNumber: mapped.versionNumber, title: mapped.title, hook: mapped.hook, sections: mapped.sections }),
        mapped.title,
        mapped.estimatedDurationSec,
        now,
        projectId
      );
      db.exec('COMMIT');
      return mapped;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  async createStoryboard(input: {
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
  }): Promise<StoryboardRecord> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `INSERT INTO storyboards
         (id, project_id, script_version_id, channel_id, scenes_json, total_estimated_duration_sec,
          requested_duration_sec, duration_variance_pct, provider_id, model_id, is_fixture, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        id,
        input.projectId,
        input.scriptVersionId,
        input.channelId,
        JSON.stringify(input.scenes),
        input.totalEstimatedDurationSec,
        input.requestedDurationSec,
        input.durationVariancePct,
        input.providerId,
        input.modelId,
        input.isFixture ? 1 : 0,
        now,
        now
      );
    this.getDb()
      .prepare(`UPDATE video_projects SET storyboard_json = ?, updated_at = ? WHERE id = ?`)
      .run(JSON.stringify(input.scenes), now, input.projectId);
    const row = this.getDb()
      .prepare(`SELECT * FROM storyboards WHERE id = ?`)
      .get(id) as Record<string, unknown>;
    return mapStoryboardRow(row);
  }

  async listStoryboards(projectId: string): Promise<StoryboardRecord[]> {
    const rows = this.getDb()
      .prepare(`SELECT * FROM storyboards WHERE project_id = ? ORDER BY created_at DESC`)
      .all(projectId) as Record<string, unknown>[];
    return rows.map(mapStoryboardRow);
  }

  async replaceClaimVerifications(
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
  ): Promise<ClaimVerificationRecord[]> {
    const db = this.getDb();
    const now = new Date().toISOString();
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(`DELETE FROM claim_verifications WHERE project_id = ? AND script_version_id = ?`).run(
        projectId,
        scriptVersionId
      );
      const insert = db.prepare(
        `INSERT INTO claim_verifications
         (id, project_id, script_version_id, research_session_id, claim_text, supporting_source_id,
          supporting_source_url, status, evidence_excerpt, verification_method, resolution_note, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`
      );
      for (const c of claims) {
        insert.run(
          crypto.randomUUID(),
          projectId,
          scriptVersionId,
          c.researchSessionId,
          c.claimText,
          c.supportingSourceId,
          c.supportingSourceUrl,
          c.status,
          c.evidenceExcerpt,
          c.verificationMethod,
          c.resolutionNote,
          now,
          now
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return this.listClaimVerifications(projectId, scriptVersionId);
  }

  async listClaimVerifications(
    projectId: string,
    scriptVersionId?: string
  ): Promise<ClaimVerificationRecord[]> {
    const rows = (
      scriptVersionId
        ? this.getDb()
            .prepare(
              `SELECT * FROM claim_verifications WHERE project_id = ? AND script_version_id = ? ORDER BY created_at ASC`
            )
            .all(projectId, scriptVersionId)
        : this.getDb()
            .prepare(`SELECT * FROM claim_verifications WHERE project_id = ? ORDER BY created_at ASC`)
            .all(projectId)
    ) as Record<string, unknown>[];
    return rows.map(mapClaimVerificationRow);
  }

  async updateClaimVerification(
    projectId: string,
    claimId: string,
    updates: { status: ClaimVerificationStatus; resolutionNote: string }
  ): Promise<ClaimVerificationRecord | null> {
    const now = new Date().toISOString();
    const res = this.getDb()
      .prepare(
        `UPDATE claim_verifications SET status = ?, resolution_note = ?, updated_at = ? WHERE project_id = ? AND id = ?`
      )
      .run(updates.status, updates.resolutionNote, now, projectId, claimId);
    if (Number(res.changes) === 0) return null;
    const row = this.getDb()
      .prepare(`SELECT * FROM claim_verifications WHERE id = ?`)
      .get(claimId) as Record<string, unknown>;
    return mapClaimVerificationRow(row);
  }

  async recordGenerationHistory(input: {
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
  }): Promise<GenerationHistoryRecord> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `INSERT INTO generation_history
         (id, user_id, channel_id, project_id, task_id, operation, provider_id, model_id, skill_id,
          status, is_fixture, input_summary_json, output_summary_json, error_code, error_message, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        id,
        input.userId,
        input.channelId,
        input.projectId ?? null,
        input.taskId ?? null,
        input.operation,
        input.providerId ?? null,
        input.modelId ?? null,
        input.skillId ?? null,
        input.status,
        input.isFixture ? 1 : 0,
        JSON.stringify(redactSensitiveData(input.inputSummary ?? {})),
        JSON.stringify(redactSensitiveData(input.outputSummary ?? {})),
        input.errorCode ?? null,
        input.errorMessage ?? null,
        now
      );
    const row = this.getDb()
      .prepare(`SELECT * FROM generation_history WHERE id = ?`)
      .get(id) as Record<string, unknown>;
    return mapGenerationHistoryRow(row);
  }

  async listGenerationHistory(
    channelId: string,
    projectId?: string,
    limit = 50
  ): Promise<GenerationHistoryRecord[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const rows = (
      projectId
        ? this.getDb()
            .prepare(
              `SELECT * FROM generation_history WHERE channel_id = ? AND project_id = ?
               ORDER BY created_at DESC LIMIT ?`
            )
            .all(channelId, projectId, safeLimit)
        : this.getDb()
            .prepare(
              `SELECT * FROM generation_history WHERE channel_id = ?
               ORDER BY created_at DESC LIMIT ?`
            )
            .all(channelId, safeLimit)
    ) as Record<string, unknown>[];
    return rows.map(mapGenerationHistoryRow);
  }

  async getActiveStorageObjectCount(provider?: string): Promise<number> {
    const row = (
      provider
        ? this.getDb()
            .prepare(`SELECT COUNT(*) AS count FROM storage_objects WHERE deleted_at IS NULL AND provider = ?`)
            .get(provider)
        : this.getDb().prepare(`SELECT COUNT(*) AS count FROM storage_objects WHERE deleted_at IS NULL`).get()
    ) as { count: number };
    return Number(row?.count ?? 0);
  }

  async createMediaAsset(input: Parameters<StorageRepository['createMediaAsset']>[0]): Promise<MediaAssetRecord> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `INSERT INTO media_assets (
          id, user_id, channel_id, project_id, script_version_id, storyboard_id, scene_id,
          media_type, asset_role, title, storage_provider, object_key, storage_object_id,
          mime_type, file_extension, size_bytes, checksum_sha256, origin, provider_id,
          source_url, license, retrieved_at, language, voice_identity, duration_ms,
          sample_rate_hz, channels, normalization_meta_json, width, height, subtitle_format,
          encoding, cue_count, validation_status, validation_report_json, status, metadata_json,
          expires_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.userId,
        input.channelId,
        input.projectId,
        input.scriptVersionId ?? null,
        input.storyboardId ?? null,
        input.sceneId,
        input.mediaType,
        input.assetRole,
        input.title,
        input.storageProvider,
        input.objectKey,
        input.storageObjectId ?? null,
        input.mimeType,
        input.fileExtension,
        input.sizeBytes,
        input.checksumSha256,
        input.origin,
        input.providerId,
        input.sourceUrl ?? null,
        input.license,
        input.retrievedAt ?? null,
        input.language ?? null,
        input.voiceIdentity ?? null,
        input.durationMs ?? null,
        input.sampleRateHz ?? null,
        input.channels ?? null,
        input.normalizationMeta ? JSON.stringify(input.normalizationMeta) : null,
        input.width ?? null,
        input.height ?? null,
        input.subtitleFormat ?? null,
        input.encoding ?? null,
        input.cueCount ?? null,
        input.validationStatus,
        input.validationReport ? JSON.stringify(redactSensitiveData(input.validationReport)) : null,
        input.status,
        JSON.stringify(redactSensitiveData(input.metadata ?? {})),
        input.expiresAt ?? null,
        now,
        now
      );
    const row = this.getDb().prepare(`SELECT * FROM media_assets WHERE id = ?`).get(id) as Record<string, unknown>;
    return mapMediaAssetRow(row);
  }

  async listMediaAssets(
    userId: string,
    filters?: { projectId?: string; channelId?: string; mediaType?: MediaAssetType }
  ): Promise<MediaAssetRecord[]> {
    const clauses = ['user_id = ?', 'deleted_at IS NULL'];
    const params: Array<string> = [userId];
    if (filters?.projectId) {
      clauses.push('project_id = ?');
      params.push(filters.projectId);
    }
    if (filters?.channelId) {
      clauses.push('channel_id = ?');
      params.push(filters.channelId);
    }
    if (filters?.mediaType) {
      clauses.push('media_type = ?');
      params.push(filters.mediaType);
    }
    const rows = this.getDb()
      .prepare(`SELECT * FROM media_assets WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC`)
      .all(...params) as Record<string, unknown>[];
    return rows.map(mapMediaAssetRow);
  }

  async getMediaAssetById(userId: string, assetId: string): Promise<MediaAssetRecord | null> {
    const row = this.getDb()
      .prepare(`SELECT * FROM media_assets WHERE id = ? AND user_id = ? AND deleted_at IS NULL`)
      .get(assetId, userId) as Record<string, unknown> | undefined;
    return row ? mapMediaAssetRow(row) : null;
  }

  async updateMediaAsset(
    userId: string,
    assetId: string,
    updates: Parameters<StorageRepository['updateMediaAsset']>[2]
  ): Promise<MediaAssetRecord | null> {
    const existing = await this.getMediaAssetById(userId, assetId);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `UPDATE media_assets SET
          title = ?, size_bytes = ?, checksum_sha256 = ?, mime_type = ?, file_extension = ?,
          language = ?, duration_ms = ?, subtitle_format = ?, encoding = ?, cue_count = ?,
          validation_status = ?, validation_report_json = ?, status = ?, metadata_json = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .run(
        updates.title ?? existing.title,
        updates.sizeBytes ?? existing.sizeBytes,
        updates.checksumSha256 ?? existing.checksumSha256,
        updates.mimeType ?? existing.mimeType,
        updates.fileExtension ?? existing.fileExtension,
        updates.language !== undefined ? updates.language : existing.language,
        updates.durationMs !== undefined ? updates.durationMs : existing.durationMs,
        updates.subtitleFormat !== undefined ? updates.subtitleFormat : existing.subtitleFormat,
        updates.encoding !== undefined ? updates.encoding : existing.encoding,
        updates.cueCount !== undefined ? updates.cueCount : existing.cueCount,
        updates.validationStatus ?? existing.validationStatus,
        updates.validationReport !== undefined
          ? updates.validationReport
            ? JSON.stringify(redactSensitiveData(updates.validationReport))
            : null
          : existing.validationReport
          ? JSON.stringify(existing.validationReport)
          : null,
        updates.status ?? existing.status,
        JSON.stringify(redactSensitiveData(updates.metadata ?? existing.metadata)),
        now,
        assetId,
        userId
      );
    return this.getMediaAssetById(userId, assetId);
  }

  async markMediaAssetDeleted(userId: string, assetId: string, deletedAtIso: string): Promise<boolean> {
    const res = this.getDb()
      .prepare(`UPDATE media_assets SET deleted_at = ?, status = 'deleted', updated_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL`)
      .run(deletedAtIso, deletedAtIso, assetId, userId);
    return Number(res.changes) > 0;
  }

  async createMediaJob(
    input: Parameters<StorageRepository['createMediaJob']>[0]
  ): Promise<{ job: MediaJobRecord; created: boolean }> {
    const existing = this.getDb()
      .prepare(`SELECT * FROM media_jobs WHERE idempotency_key = ?`)
      .get(input.idempotencyKey) as Record<string, unknown> | undefined;
    if (existing) {
      return { job: mapMediaJobRow(existing), created: false };
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const history: MediaJobStateHistoryEntry[] = input.stateHistory ?? [
      { from: null, to: input.state, at: now, actor: 'api', note: input.errorMessage ?? 'Job registered' }
    ];
    this.getDb()
      .prepare(
        `INSERT INTO media_jobs (
          id, user_id, channel_id, project_id, script_version_id, storyboard_id, scene_id,
          task_id, job_type, state, idempotency_key, provider_id, requested_format, requested_language,
          input_payload_json, output_asset_id, retry_count, max_retries, timeout_sec,
          error_code, error_message, state_history_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.userId,
        input.channelId,
        input.projectId,
        input.scriptVersionId ?? null,
        input.storyboardId ?? null,
        input.sceneId,
        input.taskId ?? null,
        input.jobType,
        input.state,
        input.idempotencyKey,
        input.providerId,
        input.requestedFormat,
        input.requestedLanguage ?? null,
        JSON.stringify(redactSensitiveData(input.inputPayload ?? {})),
        input.maxRetries ?? 3,
        input.timeoutSec ?? 600,
        input.errorCode ?? null,
        input.errorMessage ? redactString(input.errorMessage) : null,
        JSON.stringify(history),
        now,
        now
      );
    const row = this.getDb().prepare(`SELECT * FROM media_jobs WHERE id = ?`).get(id) as Record<string, unknown>;
    return { job: mapMediaJobRow(row), created: true };
  }

  async listMediaJobs(
    userId: string,
    filters?: { projectId?: string; state?: MediaJobState }
  ): Promise<MediaJobRecord[]> {
    const clauses = ['user_id = ?'];
    const params: string[] = [userId];
    if (filters?.projectId) {
      clauses.push('project_id = ?');
      params.push(filters.projectId);
    }
    if (filters?.state) {
      clauses.push('state = ?');
      params.push(filters.state);
    }
    const rows = this.getDb()
      .prepare(`SELECT * FROM media_jobs WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC`)
      .all(...params) as Record<string, unknown>[];
    return rows.map(mapMediaJobRow);
  }

  async getMediaJobById(userId: string, jobId: string): Promise<MediaJobRecord | null> {
    const row = this.getDb()
      .prepare(`SELECT * FROM media_jobs WHERE id = ? AND user_id = ?`)
      .get(jobId, userId) as Record<string, unknown> | undefined;
    return row ? mapMediaJobRow(row) : null;
  }

  async getMediaJobByIdInternal(jobId: string): Promise<MediaJobRecord | null> {
    const row = this.getDb()
      .prepare(`SELECT * FROM media_jobs WHERE id = ?`)
      .get(jobId) as Record<string, unknown> | undefined;
    return row ? mapMediaJobRow(row) : null;
  }

  async transitionMediaJob(
    userId: string,
    jobId: string,
    nextState: MediaJobState,
    options: Parameters<StorageRepository['transitionMediaJob']>[3]
  ): Promise<MediaJobRecord | null> {
    const existing = await this.getMediaJobById(userId, jobId);
    if (!existing) return null;
    assertValidMediaJobTransition(existing.state, nextState);
    const now = new Date().toISOString();
    const history: MediaJobStateHistoryEntry[] = [
      ...existing.stateHistory,
      { from: existing.state, to: nextState, at: now, actor: options.actor, note: options.note }
    ];
    this.getDb()
      .prepare(
        `UPDATE media_jobs SET
          state = ?, output_asset_id = ?, retry_count = ?, lease_owner = NULL, lease_expires_at = NULL,
          error_code = ?, error_message = ?, verification_report_json = ?, state_history_json = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .run(
        nextState,
        options.outputAssetId !== undefined ? options.outputAssetId : existing.outputAssetId,
        options.incrementRetry ? existing.retryCount + 1 : existing.retryCount,
        options.errorCode !== undefined ? options.errorCode : existing.errorCode,
        options.errorMessage !== undefined
          ? options.errorMessage
            ? redactString(options.errorMessage)
            : null
          : existing.errorMessage,
        options.verificationReport !== undefined
          ? options.verificationReport
            ? JSON.stringify(redactSensitiveData(options.verificationReport))
            : null
          : existing.verificationReport
          ? JSON.stringify(existing.verificationReport)
          : null,
        JSON.stringify(history),
        now,
        jobId,
        userId
      );
    return this.getMediaJobById(userId, jobId);
  }

  async reclaimExpiredMediaJobLeases(): Promise<number> {
    const now = new Date().toISOString();
    const expired = this.getDb()
      .prepare(
        `SELECT * FROM media_jobs WHERE state IN ('PROCESSING', 'VALIDATING') AND lease_expires_at IS NOT NULL AND lease_expires_at < ?`
      )
      .all(now) as Record<string, unknown>[];
    let reclaimed = 0;
    for (const raw of expired) {
      const job = mapMediaJobRow(raw);
      const nextRetry = job.retryCount + 1;
      const nextState: MediaJobState = nextRetry >= job.maxRetries ? 'FAILED' : 'QUEUED';
      const history: MediaJobStateHistoryEntry[] = [
        ...job.stateHistory,
        {
          from: job.state,
          to: nextState,
          at: now,
          actor: 'lease_reclaimer',
          note: nextState === 'FAILED' ? 'Lease expired; max retries exhausted' : 'Lease expired; requeued'
        }
      ];
      this.getDb()
        .prepare(
          `UPDATE media_jobs SET state = ?, retry_count = ?, lease_owner = NULL, lease_expires_at = NULL,
           error_code = 'JOB_TIMEOUT', error_message = ?, state_history_json = ?, updated_at = ? WHERE id = ?`
        )
        .run(
          nextState,
          nextRetry,
          nextState === 'FAILED' ? 'Worker lease expired after max retries' : 'Worker lease expired; requeued',
          JSON.stringify(history),
          now,
          job.id
        );
      reclaimed++;
    }
    return reclaimed;
  }

  async claimNextQueuedMediaJob(workerId: string, leaseSeconds: number): Promise<MediaJobRecord | null> {
    const db = this.getDb();
    const now = new Date().toISOString();
    const leaseExpiresAt = new Date(Date.now() + leaseSeconds * 1000).toISOString();
    db.exec('BEGIN IMMEDIATE');
    try {
      const row = db
        .prepare(`SELECT * FROM media_jobs WHERE state = 'QUEUED' ORDER BY created_at ASC LIMIT 1`)
        .get() as Record<string, unknown> | undefined;
      if (!row) {
        db.exec('COMMIT');
        return null;
      }
      const job = mapMediaJobRow(row);
      const history: MediaJobStateHistoryEntry[] = [
        ...job.stateHistory,
        { from: 'QUEUED', to: 'PROCESSING', at: now, actor: workerId, note: `Leased for ${leaseSeconds}s` }
      ];
      db.prepare(
        `UPDATE media_jobs SET state = 'PROCESSING', lease_owner = ?, lease_expires_at = ?,
         state_history_json = ?, updated_at = ? WHERE id = ? AND state = 'QUEUED'`
      ).run(workerId, leaseExpiresAt, JSON.stringify(history), now, job.id);
      const updated = db.prepare(`SELECT * FROM media_jobs WHERE id = ?`).get(job.id) as Record<string, unknown>;
      db.exec('COMMIT');
      return mapMediaJobRow(updated);
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  async renewMediaJobLease(
    jobId: string,
    workerId: string,
    leaseSeconds: number,
    progressNote?: string
  ) {
    const job = await this.getMediaJobByIdInternal(jobId);
    if (!job) return { status: 'not_found' as const };
    if (job.state !== 'PROCESSING' && job.state !== 'VALIDATING') {
      return { status: 'invalid_state' as const, currentState: job.state };
    }
    if (job.leaseOwner !== workerId) {
      return { status: 'lease_ownership_mismatch' as const, currentOwner: job.leaseOwner };
    }
    const now = new Date().toISOString();
    const leaseExpiresAt = new Date(Date.now() + leaseSeconds * 1000).toISOString();
    const history: MediaJobStateHistoryEntry[] = progressNote
      ? [...job.stateHistory, { from: job.state, to: job.state, at: now, actor: workerId, note: progressNote }]
      : job.stateHistory;
    this.getDb()
      .prepare(`UPDATE media_jobs SET lease_expires_at = ?, state_history_json = ?, updated_at = ? WHERE id = ?`)
      .run(leaseExpiresAt, JSON.stringify(history), now, jobId);
    const updated = await this.getMediaJobByIdInternal(jobId);
    return { status: 'updated' as const, job: updated! };
  }

  async completeLeasedMediaJob(
    jobId: string,
    workerId: string,
    targetState: 'READY' | 'FAILED' | 'BLOCKED',
    options: Parameters<StorageRepository['completeLeasedMediaJob']>[3]
  ) {
    const job = await this.getMediaJobByIdInternal(jobId);
    if (!job) return { status: 'not_found' as const };
    if (job.state !== 'PROCESSING' && job.state !== 'VALIDATING') {
      return { status: 'invalid_state' as const, currentState: job.state };
    }
    if (job.leaseOwner !== workerId) {
      return { status: 'lease_ownership_mismatch' as const, currentOwner: job.leaseOwner };
    }

    if (targetState === 'READY') {
      if (!options.outputAssetId) {
        return { status: 'missing_valid_output' as const };
      }
      const asset = await this.getMediaAssetById(job.userId, options.outputAssetId);
      if (!asset || asset.validationStatus !== 'valid' || asset.status !== 'ready') {
        return { status: 'missing_valid_output' as const };
      }
    }

    const now = new Date().toISOString();
    let finalState: MediaJobState = targetState;
    let nextRetry = job.retryCount;
    const history: MediaJobStateHistoryEntry[] = [...job.stateHistory];

    if (targetState === 'READY') {
      history.push({ from: job.state, to: 'VALIDATING', at: now, actor: workerId, note: 'Validating output asset' });
      history.push({ from: 'VALIDATING', to: 'READY', at: now, actor: workerId, note: 'Verified valid asset' });
    } else if (targetState === 'FAILED' && options.retryable && job.retryCount + 1 < job.maxRetries) {
      nextRetry = job.retryCount + 1;
      history.push({ from: job.state, to: 'FAILED', at: now, actor: workerId, note: options.errorMessage ?? 'Worker failed' });
      finalState = 'QUEUED';
      history.push({ from: 'FAILED', to: 'QUEUED', at: now, actor: 'retry_policy', note: `Retry ${nextRetry}/${job.maxRetries}` });
    } else {
      if (targetState === 'FAILED') nextRetry = job.retryCount + 1;
      history.push({ from: job.state, to: targetState, at: now, actor: workerId, note: options.errorMessage ?? targetState });
    }

    this.getDb()
      .prepare(
        `UPDATE media_jobs SET
          state = ?, output_asset_id = ?, retry_count = ?, lease_owner = NULL, lease_expires_at = NULL,
          error_code = ?, error_message = ?, verification_report_json = ?, state_history_json = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        finalState,
        options.outputAssetId ?? job.outputAssetId,
        nextRetry,
        options.errorCode ?? null,
        options.errorMessage ? redactString(options.errorMessage) : null,
        JSON.stringify(redactSensitiveData(options.verificationReport)),
        JSON.stringify(history),
        now,
        jobId
      );
    const updated = await this.getMediaJobByIdInternal(jobId);
    return { status: 'updated' as const, job: updated! };
  }

  async recordMediaGenerationHistory(
    input: Parameters<StorageRepository['recordMediaGenerationHistory']>[0]
  ): Promise<MediaGenerationHistoryRecord> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `INSERT INTO media_generation_history (
          id, user_id, channel_id, project_id, media_job_id, media_asset_id,
          operation, provider_id, origin, status, details_json, error_code, error_message, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.userId,
        input.channelId,
        input.projectId,
        input.mediaJobId ?? null,
        input.mediaAssetId ?? null,
        input.operation,
        input.providerId,
        input.origin,
        input.status,
        JSON.stringify(redactSensitiveData(input.details ?? {})),
        input.errorCode ?? null,
        input.errorMessage ? redactString(input.errorMessage) : null,
        now
      );
    const row = this.getDb()
      .prepare(`SELECT * FROM media_generation_history WHERE id = ?`)
      .get(id) as Record<string, unknown>;
    return mapMediaGenerationHistoryRow(row);
  }

  async listMediaGenerationHistory(
    userId: string,
    filters?: { channelId?: string; projectId?: string; limit?: number }
  ): Promise<MediaGenerationHistoryRecord[]> {
    const safeLimit = Math.min(Math.max(filters?.limit ?? 50, 1), 200);
    const clauses = ['user_id = ?'];
    const params: Array<string | number> = [userId];
    if (filters?.channelId) {
      clauses.push('channel_id = ?');
      params.push(filters.channelId);
    }
    if (filters?.projectId) {
      clauses.push('project_id = ?');
      params.push(filters.projectId);
    }
    params.push(safeLimit);
    const rows = this.getDb()
      .prepare(`SELECT * FROM media_generation_history WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT ?`)
      .all(...params) as Record<string, unknown>[];
    return rows.map(mapMediaGenerationHistoryRow);
  }

  async countQueuedRenderJobs(): Promise<number> {
    const row = this.getDb()
      .prepare(`SELECT COUNT(*) AS count FROM video_render_jobs WHERE state = 'QUEUED'`)
      .get() as { count: number };
    return Number(row?.count ?? 0);
  }

  async countActiveRenderJobs(userId: string): Promise<number> {
    const row = this.getDb()
      .prepare(
        `SELECT COUNT(*) AS count FROM video_render_jobs WHERE user_id = ? AND state IN ('QUEUED', 'PLANNED', 'PROCESSING', 'VALIDATING')`
      )
      .get(userId) as { count: number };
    return Number(row?.count ?? 0);
  }

  async createRenderJob(
    input: Parameters<StorageRepository['createRenderJob']>[0]
  ): Promise<{ job: RenderJobRecord; created: boolean }> {
    const existing = this.getDb()
      .prepare(`SELECT * FROM video_render_jobs WHERE idempotency_key = ?`)
      .get(input.idempotencyKey) as Record<string, unknown> | undefined;
    if (existing) return { job: mapRenderJobRow(existing), created: false };

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const stageLabel = input.stageLabel ?? (input.state === 'BLOCKED' ? 'Blocked' : 'Queued for cloud worker');
    const history: MediaJobStateHistoryEntry[] = [
      { from: null, to: input.state, at: now, actor: 'api', note: input.errorMessage ?? stageLabel }
    ];
    this.getDb()
      .prepare(
        `INSERT INTO video_render_jobs (
          id, user_id, channel_id, project_id, task_id, idempotency_key, state, profile, format,
          output_origin, manifest_json, input_asset_ids_json, max_retries, error_code, error_message,
          state_history_json, is_remote_cloud_verified, stage_label, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
      )
      .run(
        id,
        input.userId,
        input.channelId,
        input.projectId,
        input.taskId ?? null,
        input.idempotencyKey,
        input.state,
        input.profile,
        input.format,
        input.outputOrigin,
        JSON.stringify(input.manifest),
        JSON.stringify(input.inputAssetIds),
        input.maxRetries ?? 2,
        input.errorCode ?? null,
        input.errorMessage ? redactString(input.errorMessage) : null,
        JSON.stringify(history),
        stageLabel,
        now,
        now
      );
    const row = this.getDb().prepare(`SELECT * FROM video_render_jobs WHERE id = ?`).get(id) as Record<string, unknown>;
    return { job: mapRenderJobRow(row), created: true };
  }

  async listRenderJobs(
    userId: string,
    filters?: { projectId?: string; state?: MediaJobState }
  ): Promise<RenderJobRecord[]> {
    const clauses = ['user_id = ?'];
    const params: string[] = [userId];
    if (filters?.projectId) {
      clauses.push('project_id = ?');
      params.push(filters.projectId);
    }
    if (filters?.state) {
      clauses.push('state = ?');
      params.push(filters.state);
    }
    const rows = this.getDb()
      .prepare(`SELECT * FROM video_render_jobs WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC`)
      .all(...params) as Record<string, unknown>[];
    return rows.map(mapRenderJobRow);
  }

  async getRenderJobById(userId: string, jobId: string): Promise<RenderJobRecord | null> {
    const row = this.getDb()
      .prepare(`SELECT * FROM video_render_jobs WHERE id = ? AND user_id = ?`)
      .get(jobId, userId) as Record<string, unknown> | undefined;
    return row ? mapRenderJobRow(row) : null;
  }

  async getRenderJobByIdInternal(jobId: string): Promise<RenderJobRecord | null> {
    const row = this.getDb()
      .prepare(`SELECT * FROM video_render_jobs WHERE id = ?`)
      .get(jobId) as Record<string, unknown> | undefined;
    return row ? mapRenderJobRow(row) : null;
  }

  async transitionRenderJob(
    userId: string,
    jobId: string,
    nextState: MediaJobState,
    options: Parameters<StorageRepository['transitionRenderJob']>[3]
  ): Promise<RenderJobRecord | null> {
    const existing = await this.getRenderJobById(userId, jobId);
    if (!existing) return null;
    assertValidMediaJobTransition(existing.state, nextState);
    const now = new Date().toISOString();
    const history: MediaJobStateHistoryEntry[] = [
      ...existing.stateHistory,
      { from: existing.state, to: nextState, at: now, actor: options.actor, note: options.note }
    ];
    this.getDb()
      .prepare(
        `UPDATE video_render_jobs SET
          state = ?, retry_count = ?, worker_id = NULL, lease_expires_at = NULL,
          error_code = ?, error_message = ?, stage_label = ?, state_history_json = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .run(
        nextState,
        options.incrementRetry ? existing.retryCount + 1 : existing.retryCount,
        options.errorCode !== undefined ? options.errorCode : existing.errorCode,
        options.errorMessage !== undefined
          ? options.errorMessage
            ? redactString(options.errorMessage)
            : null
          : existing.errorMessage,
        options.stageLabel ?? nextState,
        JSON.stringify(history),
        now,
        jobId,
        userId
      );
    return this.getRenderJobById(userId, jobId);
  }

  async reclaimExpiredRenderJobLeases(nowIso = new Date().toISOString()): Promise<RenderJobRecord[]> {
    const expired = this.getDb()
      .prepare(
        `SELECT * FROM video_render_jobs WHERE state IN ('PROCESSING', 'VALIDATING') AND lease_expires_at IS NOT NULL AND lease_expires_at < ?`
      )
      .all(nowIso) as Record<string, unknown>[];
    const reclaimedJobs: RenderJobRecord[] = [];
    for (const raw of expired) {
      const job = mapRenderJobRow(raw);
      const nextRetry = job.retryCount + 1;
      const nextState: MediaJobState = nextRetry >= job.maxRetries ? 'FAILED' : 'QUEUED';
      const history: MediaJobStateHistoryEntry[] = [
        ...job.stateHistory,
        {
          from: job.state,
          to: nextState,
          at: nowIso,
          actor: 'lease_reclaimer',
          note: nextState === 'FAILED' ? 'Render lease expired; max retries reached' : 'Render lease expired; requeued'
        }
      ];
      this.getDb()
        .prepare(
          `UPDATE video_render_jobs SET state = ?, retry_count = ?, worker_id = NULL, lease_expires_at = NULL,
           error_code = 'RENDER_TIMEOUT', error_message = ?, stage_label = ?, state_history_json = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          nextState,
          nextRetry,
          nextState === 'FAILED' ? 'Render worker lease expired after max retries' : 'Render worker lease expired; requeued',
          nextState === 'FAILED' ? 'Failed (timeout)' : 'Queued for retry',
          JSON.stringify(history),
          nowIso,
          job.id
        );
      if (job.taskId) {
        this.getDb()
          .prepare(
            `UPDATE tasks SET state = ?, leased_by_worker_id = NULL, lease_expires_at = NULL,
             error_info = ?, updated_at = ? WHERE id = ? AND state IN ('RUNNING', 'RENDERING', 'QUEUED')`
          )
          .run(
            nextState === 'FAILED' ? 'FAILED' : 'QUEUED',
            nextState === 'FAILED' ? 'Render worker lease expired after max retries' : 'Render worker lease expired; requeued',
            nowIso,
            job.taskId
          );
      }
      const updated = await this.getRenderJobByIdInternal(job.id);
      if (updated) reclaimedJobs.push(updated);
    }
    return reclaimedJobs;
  }

  async claimNextQueuedRenderJob(workerId: string, leaseSeconds: number): Promise<RenderJobRecord | null> {
    const db = this.getDb();
    const now = new Date().toISOString();
    const leaseExpiresAt = new Date(Date.now() + leaseSeconds * 1000).toISOString();
    db.exec('BEGIN IMMEDIATE');
    try {
      const row = db
        .prepare(`SELECT * FROM video_render_jobs WHERE state = 'QUEUED' ORDER BY created_at ASC LIMIT 1`)
        .get() as Record<string, unknown> | undefined;
      if (!row) {
        db.exec('COMMIT');
        return null;
      }
      const job = mapRenderJobRow(row);
      const history: MediaJobStateHistoryEntry[] = [
        ...job.stateHistory,
        { from: 'QUEUED', to: 'PROCESSING', at: now, actor: workerId, note: `Leased for ${leaseSeconds}s` }
      ];
      db.prepare(
        `UPDATE video_render_jobs SET state = 'PROCESSING', worker_id = ?, lease_expires_at = ?,
         started_at = COALESCE(started_at, ?), stage_label = 'Claimed by worker',
         state_history_json = ?, updated_at = ? WHERE id = ? AND state = 'QUEUED'`
      ).run(workerId, leaseExpiresAt, now, JSON.stringify(history), now, job.id);
      if (job.taskId) {
        db.prepare(
          `UPDATE tasks SET state = 'RUNNING', leased_by_worker_id = ?, lease_expires_at = ?, heartbeat_at = ?, updated_at = ?
           WHERE id = ? AND state IN ('QUEUED', 'RETRY_PENDING')`
        ).run(workerId, leaseExpiresAt, now, now, job.taskId);
      }
      const updated = db.prepare(`SELECT * FROM video_render_jobs WHERE id = ?`).get(job.id) as Record<string, unknown>;
      db.exec('COMMIT');
      return mapRenderJobRow(updated);
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  async renewRenderJobLease(
    jobId: string,
    workerId: string,
    leaseSeconds: number,
    stageLabel?: string
  ) {
    const job = await this.getRenderJobByIdInternal(jobId);
    if (!job) return { status: 'not_found' as const };
    if (job.state !== 'PROCESSING' && job.state !== 'VALIDATING') {
      return { status: 'invalid_state' as const, currentState: job.state };
    }
    if (job.workerId !== workerId) {
      return { status: 'lease_ownership_mismatch' as const, currentOwner: job.workerId };
    }
    if (job.leaseExpiresAt && Date.parse(job.leaseExpiresAt) < Date.now()) {
      return { status: 'lease_expired' as const, expiredAt: job.leaseExpiresAt };
    }
    const now = new Date().toISOString();
    const leaseExpiresAt = new Date(Date.now() + leaseSeconds * 1000).toISOString();
    const history: MediaJobStateHistoryEntry[] = stageLabel
      ? [...job.stateHistory, { from: job.state, to: job.state, at: now, actor: workerId, note: stageLabel }]
      : job.stateHistory;
    this.getDb()
      .prepare(
        `UPDATE video_render_jobs SET lease_expires_at = ?, stage_label = COALESCE(?, stage_label),
         state_history_json = ?, updated_at = ? WHERE id = ?`
      )
      .run(leaseExpiresAt, stageLabel ?? null, JSON.stringify(history), now, jobId);
    const updated = await this.getRenderJobByIdInternal(jobId);
    return { status: 'updated' as const, job: updated! };
  }

  async completeLeasedRenderJob(
    jobId: string,
    workerId: string,
    targetState: 'READY' | 'FAILED' | 'BLOCKED',
    options: Parameters<StorageRepository['completeLeasedRenderJob']>[3]
  ) {
    const job = await this.getRenderJobByIdInternal(jobId);
    if (!job) return { status: 'not_found' as const };
    if (job.state !== 'PROCESSING' && job.state !== 'VALIDATING') {
      return { status: 'invalid_state' as const, currentState: job.state };
    }
    if (job.workerId !== workerId) {
      return { status: 'lease_ownership_mismatch' as const, currentOwner: job.workerId };
    }
    if (job.leaseExpiresAt && Date.parse(job.leaseExpiresAt) < Date.now()) {
      return { status: 'lease_expired' as const, expiredAt: job.leaseExpiresAt };
    }

    let outputStorageObjectId: string | null = job.outputStorageObjectId;
    let outputObjectKey: string | null = job.outputObjectKey;
    let verifiedChecksum: string | null = options.outputChecksumSha256 ?? job.outputChecksumSha256;

    if (targetState === 'READY') {
      if (!options.outputAssetId) {
        return { status: 'qa_validation_required' as const, reason: 'READY requires an existing outputAssetId' };
      }
      if (!options.ffprobeReport || !options.ffprobeReport.passed) {
        return { status: 'qa_validation_required' as const, reason: 'READY requires a passing FFprobe QA report' };
      }
      const asset = await this.getMediaAssetById(job.userId, options.outputAssetId);
      if (!asset || asset.validationStatus !== 'valid' || asset.status !== 'ready') {
        return { status: 'qa_validation_required' as const, reason: 'Output asset record missing or not validated' };
      }
      if (!options.outputChecksumSha256 || asset.checksumSha256 !== options.outputChecksumSha256) {
        return { status: 'qa_validation_required' as const, reason: 'Output SHA-256 checksum mismatch' };
      }
      outputStorageObjectId = asset.storageObjectId;
      outputObjectKey = asset.objectKey;
      verifiedChecksum = asset.checksumSha256;
    }

    const now = new Date().toISOString();
    let finalState: MediaJobState = targetState;
    let nextRetry = job.retryCount;
    const history: MediaJobStateHistoryEntry[] = [...job.stateHistory];

    if (targetState === 'READY') {
      history.push({ from: job.state, to: 'VALIDATING', at: now, actor: workerId, note: 'Running FFprobe QA verification' });
      history.push({ from: 'VALIDATING', to: 'READY', at: now, actor: workerId, note: 'FFprobe QA passed & checksum verified' });
    } else if (targetState === 'FAILED' && options.retryable && job.retryCount + 1 < job.maxRetries) {
      nextRetry = job.retryCount + 1;
      history.push({ from: job.state, to: 'FAILED', at: now, actor: workerId, note: options.errorMessage ?? 'Render failed' });
      finalState = 'QUEUED';
      history.push({ from: 'FAILED', to: 'QUEUED', at: now, actor: 'retry_policy', note: `Retry ${nextRetry}/${job.maxRetries}` });
    } else {
      if (targetState === 'FAILED') nextRetry = job.retryCount + 1;
      history.push({ from: job.state, to: targetState, at: now, actor: workerId, note: options.errorMessage ?? targetState });
    }

    const isRemote =
      Boolean(options.resourceUsage?.isRemoteCloudExecution) &&
      options.resourceUsage?.executionEnvironment === 'github-actions-ubuntu-latest';
    const wallMs = options.resourceUsage?.wallTimeMs ?? (job.startedAt ? Date.now() - Date.parse(job.startedAt) : null);

    this.getDb()
      .prepare(
        `UPDATE video_render_jobs SET
          state = ?, retry_count = ?, lease_expires_at = NULL, completed_at = ?, render_duration_ms = ?,
          output_asset_id = ?, output_storage_object_id = ?, output_object_key = ?, output_checksum_sha256 = ?,
          preview_asset_id = ?, thumbnail_asset_id = ?, subtitle_sidecar_asset_id = ?,
          ffprobe_report_json = ?, resource_usage_json = ?, error_code = ?, error_message = ?,
          state_history_json = ?, is_remote_cloud_verified = ?, stage_label = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        finalState,
        nextRetry,
        finalState === 'READY' || finalState === 'FAILED' || finalState === 'BLOCKED' ? now : null,
        wallMs,
        options.outputAssetId ?? job.outputAssetId,
        outputStorageObjectId,
        outputObjectKey,
        verifiedChecksum,
        options.previewAssetId ?? job.previewAssetId,
        options.thumbnailAssetId ?? job.thumbnailAssetId,
        options.subtitleSidecarAssetId ?? job.subtitleSidecarAssetId,
        options.ffprobeReport ? JSON.stringify(redactSensitiveData(options.ffprobeReport)) : null,
        options.resourceUsage ? JSON.stringify(redactSensitiveData(options.resourceUsage)) : null,
        options.errorCode ?? null,
        options.errorMessage ? redactString(options.errorMessage) : null,
        JSON.stringify(history),
        finalState === 'READY' && isRemote ? 1 : 0,
        options.stageLabel ?? (finalState === 'READY' ? 'Completed & FFprobe Verified' : finalState === 'QUEUED' ? 'Queued for retry' : finalState),
        now,
        jobId
      );
    const updated = await this.getRenderJobByIdInternal(jobId);
    return { status: 'updated' as const, job: updated! };
  }

  async getTaskEvents(taskId: string): Promise<TaskEventRecord[]> {
    const rows = this.getDb()
      .prepare(`SELECT * FROM job_events WHERE task_id = ? ORDER BY timestamp ASC`)
      .all(taskId) as Record<string, unknown>[];
    return rows.map(mapTaskEventRow);
  }

  async getOverviewForUser(userId: string): Promise<DashboardOverviewResponse> {
    const [channels, tasks, workers] = await Promise.all([
      this.listChannelsByUser(userId),
      this.listTasksByUser(userId),
      this.listWorkers()
    ]);
    const secCount = this.getDb().prepare(`SELECT COUNT(*) AS count FROM security_events`).get() as { count: number };

    return {
      channels,
      taskSummary: {
        queued: tasks.filter((t) => t.state === 'QUEUED').length,
        running: tasks.filter((t) =>
          ['PLANNED', 'RUNNING', 'RESEARCHING', 'GENERATING', 'RENDERING', 'QUALITY_CHECK', 'UPLOADING'].includes(t.state)
        ).length,
        waitingApproval: tasks.filter((t) => t.state === 'WAITING_FOR_APPROVAL').length,
        completed: tasks.filter((t) => t.state === 'PUBLISHED' || t.state === 'ANALYZED').length,
        failed: tasks.filter((t) => t.state === 'FAILED' || t.state === 'BLOCKED').length,
        total: tasks.length
      },
      recentTasks: tasks.slice(0, 10),
      workers,
      recentSecurityEventsCount: Number(secCount?.count ?? 0),
      moduleStatuses: PHASE1_MODULE_STATUSES
    };
  }

  async getAutopilotPolicy(userId: string, channelId: string): Promise<AutopilotPolicy | null> {
    const ch = await this.getChannelById(userId, channelId);
    if (!ch) return null;
    const row = this.getDb()
      .prepare(`SELECT autopilot_policy_json FROM automation_settings WHERE channel_id = ?`)
      .get(channelId) as { autopilot_policy_json?: string } | undefined;
    const raw = parseJsonColumn<Record<string, unknown>>(row?.autopilot_policy_json, {});
    return AutopilotPolicySchema.parse({
      defaultLanguage: ch.language === 'Hindi' ? 'hi' : 'en',
      ...raw
    });
  }

  async saveAutopilotPolicy(
    userId: string,
    channelId: string,
    policy: AutopilotPolicy
  ): Promise<AutopilotPolicy | null> {
    const ch = await this.getChannelById(userId, channelId);
    if (!ch) return null;
    const normalized = AutopilotPolicySchema.parse(policy);
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `UPDATE automation_settings SET autopilot_policy_json = ?, paused_reason = COALESCE(?, paused_reason), updated_at = ?
         WHERE channel_id = ?`
      )
      .run(JSON.stringify(normalized), normalized.pausedReason ?? null, now, channelId);
    return normalized;
  }

  async getYoutubeQuotaBreakdown(sinceIso: string) {
    const genRow = this.getDb()
      .prepare(`SELECT COALESCE(SUM(units), 0) AS total FROM api_quota_usage WHERE provider = 'youtube_data_api_v3' AND recorded_at >= ?`)
      .get(sinceIso) as { total: number };
    const uploadRow = this.getDb()
      .prepare(`SELECT COALESCE(SUM(units), 0) AS total FROM api_quota_usage WHERE provider = 'youtube_videos_insert_bucket' AND recorded_at >= ?`)
      .get(sinceIso) as { total: number };
    const failRow = this.getDb()
      .prepare(`SELECT COUNT(*) AS count FROM youtube_upload_attempts WHERE status IN ('failed', 'interrupted') AND started_at >= ?`)
      .get(sinceIso) as { count: number };
    return {
      generalUnitsUsed: Number(genRow?.total ?? 0),
      uploadCallsToday: Number(uploadRow?.total ?? 0),
      failedUploadAttemptsToday: Number(failRow?.count ?? 0)
    };
  }

  async countQueuedUploadJobs(): Promise<number> {
    const row = this.getDb()
      .prepare(`SELECT COUNT(*) AS count FROM youtube_upload_jobs WHERE paused = 0 AND state IN ('QUEUED', 'UPLOAD_RESUMING')`)
      .get() as { count: number };
    return Number(row?.count ?? 0);
  }

  async countChannelUploadsSince(channelId: string, sinceIso: string): Promise<number> {
    const row = this.getDb()
      .prepare(
        `SELECT COUNT(*) AS count FROM youtube_upload_jobs
         WHERE channel_id = ? AND created_at >= ?
         AND state IN ('QUEUED','VALIDATING','WAITING_FOR_APPROVAL','AUTHORIZING','UPLOAD_INITIALIZING','UPLOADING','UPLOAD_INTERRUPTED','UPLOAD_RESUMING','UPLOAD_VERIFICATION','UPLOADED_PRIVATE','SCHEDULED','PUBLISHED')`
      )
      .get(channelId, sinceIso) as { count: number };
    return Number(row?.count ?? 0);
  }

  async createYoutubeUploadJob(
    input: Parameters<StorageRepository['createYoutubeUploadJob']>[0]
  ): Promise<{ job: YoutubeUploadJobRecord; created: boolean }> {
    const db = this.getDb();
    const existing = db
      .prepare(`SELECT * FROM youtube_upload_jobs WHERE idempotency_key = ?`)
      .get(input.idempotencyKey) as Record<string, unknown> | undefined;
    if (existing) return { job: mapYoutubeUploadJobRow(existing), created: false };

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const history: YoutubeUploadJobRecord['stateHistory'] = [
      { from: null, to: input.state, at: now, actor: input.userId, note: input.note ?? 'Upload job created' }
    ];
    db.prepare(
      `INSERT INTO youtube_upload_jobs (
        id, user_id, channel_id, verified_youtube_channel_id, project_id, render_job_id,
        output_asset_id, thumbnail_asset_id, task_id, idempotency_key, state, publishing_mode,
        metadata_json, metadata_revision, approved_by_user_id, approved_at, total_bytes, chunk_size_bytes,
        privacy_status, scheduled_publish_at, timezone, error_code, error_message, state_history_json,
        created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,?,?,?,?,?,?,?,?)`
    ).run(
      id,
      input.userId,
      input.channelId,
      input.verifiedYoutubeChannelId,
      input.projectId,
      input.renderJobId,
      input.outputAssetId,
      input.thumbnailAssetId,
      input.taskId ?? null,
      input.idempotencyKey,
      input.state,
      input.publishingMode,
      JSON.stringify(input.metadata),
      input.approvedByUserId ?? null,
      input.approvedAt ?? null,
      input.totalBytes,
      input.chunkSizeBytes,
      input.metadata.privacyStatus,
      input.metadata.publishAt ?? null,
      input.metadata.timezone,
      input.errorCode ?? null,
      input.errorMessage ? redactString(input.errorMessage) : null,
      JSON.stringify(history),
      now,
      now
    );
    db.prepare(
      `INSERT INTO youtube_upload_events (id, upload_job_id, from_state, to_state, actor, note, details_json, created_at)
       VALUES (?, ?, NULL, ?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      id,
      input.state,
      input.userId,
      input.note ?? 'Upload job created',
      JSON.stringify({ renderJobId: input.renderJobId }),
      now
    );
    const createdRow = db.prepare(`SELECT * FROM youtube_upload_jobs WHERE id = ?`).get(id) as Record<string, unknown>;
    return { job: mapYoutubeUploadJobRow(createdRow), created: true };
  }

  async listYoutubeUploadJobs(
    userId: string,
    filters?: { channelId?: string; projectId?: string; state?: UploadJobState }
  ): Promise<YoutubeUploadJobRecord[]> {
    const clauses = ['user_id = ?'];
    const params: string[] = [userId];
    if (filters?.channelId) {
      clauses.push('channel_id = ?');
      params.push(filters.channelId);
    }
    if (filters?.projectId) {
      clauses.push('project_id = ?');
      params.push(filters.projectId);
    }
    if (filters?.state) {
      clauses.push('state = ?');
      params.push(filters.state);
    }
    const rows = this.getDb()
      .prepare(`SELECT * FROM youtube_upload_jobs WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC`)
      .all(...params) as Record<string, unknown>[];
    return rows.map(mapYoutubeUploadJobRow);
  }

  async getYoutubeUploadJobById(userId: string, jobId: string): Promise<YoutubeUploadJobRecord | null> {
    const row = this.getDb()
      .prepare(`SELECT * FROM youtube_upload_jobs WHERE id = ? AND user_id = ?`)
      .get(jobId, userId) as Record<string, unknown> | undefined;
    return row ? mapYoutubeUploadJobRow(row) : null;
  }

  async getYoutubeUploadJobByIdInternal(jobId: string): Promise<YoutubeUploadJobRecord | null> {
    const row = this.getDb()
      .prepare(`SELECT * FROM youtube_upload_jobs WHERE id = ?`)
      .get(jobId) as Record<string, unknown> | undefined;
    return row ? mapYoutubeUploadJobRow(row) : null;
  }

  async getYoutubeUploadJobEncryptedSession(jobId: string): Promise<string | null> {
    const row = this.getDb()
      .prepare(`SELECT resumable_session_encrypted FROM youtube_upload_jobs WHERE id = ?`)
      .get(jobId) as { resumable_session_encrypted?: string | null } | undefined;
    return row?.resumable_session_encrypted ?? null;
  }

  async updateYoutubeUploadMetadata(
    userId: string,
    jobId: string,
    metadata: YoutubeMetadataInput
  ): Promise<YoutubeUploadJobRecord | null> {
    const existing = await this.getYoutubeUploadJobById(userId, jobId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const hadApproval = Boolean(existing.approvedAt || existing.approvedByUserId || existing.approvalSnapshotHash);
    const revertToWaiting =
      existing.publishingMode === 'approval' &&
      !existing.youtubeVideoId &&
      (existing.state === 'QUEUED' ||
        existing.state === 'VALIDATING' ||
        existing.state === 'AUTHORIZING' ||
        existing.state === 'UPLOAD_INTERRUPTED' ||
        existing.state === 'UPLOAD_RESUMING');
    const nextState: UploadJobState = revertToWaiting ? 'WAITING_FOR_APPROVAL' : existing.state;
    const nextHistory: YoutubeUploadJobRecord['stateHistory'] = revertToWaiting
      ? [
          ...existing.stateHistory,
          {
            from: existing.state,
            to: 'WAITING_FOR_APPROVAL',
            at: now,
            actor: userId,
            note: 'Previous approval invalidated due to material metadata update'
          }
        ]
      : existing.stateHistory;

    this.getDb()
      .prepare(
        `UPDATE youtube_upload_jobs SET
           metadata_json = ?, metadata_revision = metadata_revision + 1, thumbnail_asset_id = ?,
           privacy_status = ?, scheduled_publish_at = ?, timezone = ?,
           approved_by_user_id = NULL, approved_at = NULL,
           approval_snapshot_hash = NULL, approval_token_hash = NULL, approval_token_used_at = NULL,
           state = ?, worker_id = CASE WHEN ? = 1 THEN NULL ELSE worker_id END,
           lease_expires_at = CASE WHEN ? = 1 THEN NULL ELSE lease_expires_at END,
           state_history_json = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .run(
        JSON.stringify(metadata),
        metadata.thumbnailAssetId ?? null,
        metadata.privacyStatus,
        metadata.publishAt ?? null,
        metadata.timezone,
        nextState,
        revertToWaiting ? 1 : 0,
        revertToWaiting ? 1 : 0,
        JSON.stringify(nextHistory),
        now,
        jobId,
        userId
      );
    this.getDb()
      .prepare(
        `INSERT INTO youtube_upload_events (id, upload_job_id, from_state, to_state, actor, note, details_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        jobId,
        existing.state,
        nextState,
        userId,
        hadApproval || revertToWaiting
          ? `Updated metadata revision ${existing.metadataRevision + 1}; prior approval invalidated`
          : `Updated metadata revision ${existing.metadataRevision + 1}`,
        JSON.stringify({ updatedAt: now, revision: existing.metadataRevision + 1, approvalInvalidated: hadApproval || revertToWaiting }),
        now
      );
    return this.getYoutubeUploadJobById(userId, jobId);
  }

  async approveYoutubeUploadJob(
    userId: string,
    jobId: string,
    approvedAtIso: string
  ): Promise<{ job: YoutubeUploadJobRecord; approvalToken: string } | null> {
    const existing = await this.getYoutubeUploadJobById(userId, jobId);
    if (!existing) return null;
    assertValidUploadJobTransition(existing.state, 'QUEUED');
    const approvalToken = crypto.randomBytes(24).toString('base64url');
    const approvalTokenHash = crypto.createHash('sha256').update(approvalToken, 'utf8').digest('hex');
    const approvalSnapshotHash = computeUploadApprovalSnapshotHash({
      channelId: existing.channelId,
      verifiedYoutubeChannelId: existing.verifiedYoutubeChannelId,
      renderJobId: existing.renderJobId,
      outputAssetId: existing.outputAssetId,
      thumbnailAssetId: existing.thumbnailAssetId,
      metadata: existing.metadata
    });
    const history: YoutubeUploadJobRecord['stateHistory'] = [
      ...existing.stateHistory,
      { from: existing.state, to: 'QUEUED', at: approvedAtIso, actor: userId, note: 'Owner approved exact upload snapshot' }
    ];
    this.getDb()
      .prepare(
        `UPDATE youtube_upload_jobs SET
           state = 'QUEUED', approved_by_user_id = ?, approved_at = ?,
           approval_snapshot_hash = ?, approval_token_hash = ?, approval_token_used_at = NULL,
           paused = 0, error_code = NULL, error_message = NULL, state_history_json = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .run(
        userId,
        approvedAtIso,
        approvalSnapshotHash,
        approvalTokenHash,
        JSON.stringify(history),
        approvedAtIso,
        jobId,
        userId
      );
    this.getDb()
      .prepare(
        `INSERT INTO youtube_upload_events (id, upload_job_id, from_state, to_state, actor, note, details_json, created_at)
         VALUES (?, ?, ?, 'QUEUED', ?, 'Owner approved upload snapshot', ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        jobId,
        existing.state,
        userId,
        JSON.stringify({ approvalSnapshotHash, metadataRevision: existing.metadataRevision }),
        approvedAtIso
      );
    const updated = await this.getYoutubeUploadJobById(userId, jobId);
    return updated ? { job: updated, approvalToken } : null;
  }

  async verifyAndConsumeYoutubeUploadApprovalToken(
    userId: string,
    jobId: string,
    options: { approvalToken?: string; consume: boolean }
  ): Promise<{ status: 'ok' | 'invalid_token' | 'replayed' | 'missing' }> {
    const row = this.getDb()
      .prepare(
        `SELECT approval_token_hash, approval_token_used_at, resumable_session_encrypted, state
         FROM youtube_upload_jobs WHERE id = ? AND user_id = ?`
      )
      .get(jobId, userId) as
      | {
          approval_token_hash: string | null;
          approval_token_used_at: string | null;
          resumable_session_encrypted: string | null;
          state: string;
        }
      | undefined;
    if (!row || !row.approval_token_hash) {
      return { status: 'missing' };
    }
    if (options.approvalToken) {
      const providedHash = crypto.createHash('sha256').update(options.approvalToken, 'utf8').digest('hex');
      const expectedBuf = Buffer.from(row.approval_token_hash, 'hex');
      const providedBuf = Buffer.from(providedHash, 'hex');
      if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
        return { status: 'invalid_token' };
      }
      if (row.approval_token_used_at) {
        return { status: 'replayed' };
      }
    } else if (row.approval_token_used_at) {
      const isLegitResume =
        Boolean(row.resumable_session_encrypted) &&
        (row.state === 'UPLOAD_INTERRUPTED' || row.state === 'UPLOAD_RESUMING');
      if (!isLegitResume) {
        return { status: 'replayed' };
      }
    }
    if (options.consume && !row.approval_token_used_at) {
      const now = new Date().toISOString();
      this.getDb()
        .prepare(`UPDATE youtube_upload_jobs SET approval_token_used_at = ?, updated_at = ? WHERE id = ? AND user_id = ?`)
        .run(now, now, jobId, userId);
    }
    return { status: 'ok' };
  }

  async transitionYoutubeUploadJob(
    jobId: string,
    nextState: UploadJobState,
    options: Parameters<StorageRepository['transitionYoutubeUploadJob']>[2]
  ): Promise<YoutubeUploadJobRecord | null> {
    const existing = await this.getYoutubeUploadJobByIdInternal(jobId);
    if (!existing) return null;
    assertValidUploadJobTransition(existing.state, nextState);
    const now = new Date().toISOString();
    const history: YoutubeUploadJobRecord['stateHistory'] = [
      ...existing.stateHistory,
      { from: existing.state, to: nextState, at: now, actor: options.actor, note: options.note }
    ];
    const currentEncrypted =
      options.resumableSessionEncrypted !== undefined
        ? options.resumableSessionEncrypted
        : await this.getYoutubeUploadJobEncryptedSession(jobId);

    this.getDb()
      .prepare(
        `UPDATE youtube_upload_jobs SET
           state = ?, youtube_video_id = ?, resumable_session_encrypted = ?, bytes_uploaded = ?, total_bytes = ?,
           chunk_size_bytes = ?, verification_evidence_json = ?, worker_id = ?, lease_expires_at = ?,
           retry_count = ?, error_code = ?, error_message = ?, paused = ?, is_live_youtube_verified = ?,
           state_history_json = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        nextState,
        options.youtubeVideoId !== undefined ? options.youtubeVideoId : existing.youtubeVideoId,
        currentEncrypted,
        options.bytesUploaded !== undefined ? options.bytesUploaded : existing.bytesUploaded,
        options.totalBytes !== undefined ? options.totalBytes : existing.totalBytes,
        options.chunkSizeBytes !== undefined ? options.chunkSizeBytes : existing.chunkSizeBytes,
        options.verificationEvidence !== undefined
          ? options.verificationEvidence
            ? JSON.stringify(redactSensitiveData(options.verificationEvidence))
            : null
          : existing.verificationEvidence
          ? JSON.stringify(existing.verificationEvidence)
          : null,
        options.workerId !== undefined ? options.workerId : existing.workerId,
        options.leaseExpiresAt !== undefined ? options.leaseExpiresAt : existing.leaseExpiresAt,
        options.incrementRetry ? existing.retryCount + 1 : existing.retryCount,
        options.errorCode !== undefined ? options.errorCode : existing.errorCode,
        options.errorMessage !== undefined
          ? options.errorMessage
            ? redactString(options.errorMessage)
            : null
          : existing.errorMessage,
        options.paused !== undefined ? (options.paused ? 1 : 0) : existing.paused ? 1 : 0,
        options.isLiveYoutubeVerified !== undefined
          ? options.isLiveYoutubeVerified
            ? 1
            : 0
          : existing.isLiveYoutubeVerified
          ? 1
          : 0,
        JSON.stringify(history),
        now,
        jobId
      );
    this.getDb()
      .prepare(
        `INSERT INTO youtube_upload_events (id, upload_job_id, from_state, to_state, actor, note, details_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        jobId,
        existing.state,
        nextState,
        options.actor,
        options.note ?? null,
        JSON.stringify(redactSensitiveData(options.details ?? {})),
        now
      );
    return this.getYoutubeUploadJobByIdInternal(jobId);
  }

  async claimNextQueuedUploadJob(workerId: string, leaseSeconds: number): Promise<YoutubeUploadJobRecord | null> {
    const db = this.getDb();
    db.exec('BEGIN IMMEDIATE');
    try {
      const row = db
        .prepare(
          `SELECT * FROM youtube_upload_jobs WHERE paused = 0 AND state IN ('QUEUED', 'UPLOAD_RESUMING') ORDER BY created_at ASC LIMIT 1`
        )
        .get() as Record<string, unknown> | undefined;
      if (!row) {
        db.exec('COMMIT');
        return null;
      }
      const job = mapYoutubeUploadJobRow(row);
      const nextState: UploadJobState = job.state === 'UPLOAD_RESUMING' ? 'UPLOAD_RESUMING' : 'VALIDATING';
      const now = new Date().toISOString();
      const leaseExpiresAt = new Date(Date.now() + leaseSeconds * 1000).toISOString();
      const history: YoutubeUploadJobRecord['stateHistory'] = [
        ...job.stateHistory,
        { from: job.state, to: nextState, at: now, actor: workerId, note: `Leased upload job for ${leaseSeconds}s` }
      ];
      db.prepare(
        `UPDATE youtube_upload_jobs SET state = ?, worker_id = ?, lease_expires_at = ?, state_history_json = ?, updated_at = ?
         WHERE id = ?`
      ).run(nextState, workerId, leaseExpiresAt, JSON.stringify(history), now, job.id);
      db.prepare(
        `INSERT INTO youtube_upload_events (id, upload_job_id, from_state, to_state, actor, note, details_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, '{}', ?)`
      ).run(crypto.randomUUID(), job.id, job.state, nextState, workerId, `Leased for ${leaseSeconds}s`, now);
      db.exec('COMMIT');
      return this.getYoutubeUploadJobByIdInternal(job.id);
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  async reclaimExpiredUploadJobLeases(nowIso = new Date().toISOString()): Promise<YoutubeUploadJobRecord[]> {
    const expired = this.getDb()
      .prepare(
        `SELECT * FROM youtube_upload_jobs
         WHERE state IN ('VALIDATING', 'AUTHORIZING', 'UPLOAD_INITIALIZING', 'UPLOADING', 'UPLOAD_RESUMING', 'UPLOAD_VERIFICATION')
           AND lease_expires_at IS NOT NULL AND lease_expires_at < ?`
      )
      .all(nowIso) as Record<string, unknown>[];
    const out: YoutubeUploadJobRecord[] = [];
    for (const raw of expired) {
      const job = mapYoutubeUploadJobRow(raw);
      const nextRetry = job.retryCount + 1;
      const nextState: UploadJobState =
        nextRetry >= job.maxRetries ? 'FAILED' : job.hasResumableSession ? 'UPLOAD_INTERRUPTED' : 'QUEUED';
      const updated = await this.transitionYoutubeUploadJob(job.id, nextState, {
        actor: 'upload_lease_reclaimer',
        note: nextState === 'FAILED' ? 'Upload lease expired; max retries exhausted' : 'Upload lease expired; recoverable',
        workerId: null,
        leaseExpiresAt: null,
        incrementRetry: true,
        errorCode: 'UPLOAD_LEASE_EXPIRED',
        errorMessage: 'Upload worker lease expired before completion'
      });
      if (updated) out.push(updated);
    }
    return out;
  }

  async recordYoutubeUploadAttempt(input: {
    uploadJobId: string;
    attemptNumber: number;
    workerId?: string | null;
    totalBytes: number;
  }): Promise<YoutubeUploadAttemptRecord> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `INSERT INTO youtube_upload_attempts (id, upload_job_id, attempt_number, worker_id, started_at, total_bytes, status)
         VALUES (?, ?, ?, ?, ?, ?, 'running')`
      )
      .run(id, input.uploadJobId, input.attemptNumber, input.workerId ?? null, now, input.totalBytes);
    const row = this.getDb().prepare(`SELECT * FROM youtube_upload_attempts WHERE id = ?`).get(id) as Record<string, unknown>;
    return mapYoutubeUploadAttemptRow(row);
  }

  async finishYoutubeUploadAttempt(
    attemptId: string,
    input: Parameters<StorageRepository['finishYoutubeUploadAttempt']>[1]
  ): Promise<void> {
    this.getDb()
      .prepare(
        `UPDATE youtube_upload_attempts SET
           finished_at = ?, bytes_transferred = ?, http_status = ?, status = ?, error_code = ?, error_message = ?
         WHERE id = ?`
      )
      .run(
        new Date().toISOString(),
        input.bytesTransferred,
        input.httpStatus,
        input.status,
        input.errorCode ?? null,
        input.errorMessage ? redactString(input.errorMessage) : null,
        attemptId
      );
  }

  async listYoutubeUploadAttempts(uploadJobId: string): Promise<YoutubeUploadAttemptRecord[]> {
    const rows = this.getDb()
      .prepare(`SELECT * FROM youtube_upload_attempts WHERE upload_job_id = ? ORDER BY attempt_number DESC`)
      .all(uploadJobId) as Record<string, unknown>[];
    return rows.map(mapYoutubeUploadAttemptRow);
  }

  async listYoutubeUploadEvents(uploadJobId: string): Promise<YoutubeUploadEventRecord[]> {
    const rows = this.getDb()
      .prepare(`SELECT * FROM youtube_upload_events WHERE upload_job_id = ? ORDER BY created_at ASC`)
      .all(uploadJobId) as Record<string, unknown>[];
    return rows.map(mapYoutubeUploadEventRow);
  }

  async upsertYoutubePublicationSchedule(
    input: Parameters<StorageRepository['upsertYoutubePublicationSchedule']>[0]
  ): Promise<YoutubePublicationScheduleRecord> {
    const db = this.getDb();
    const existing = await this.getYoutubePublicationScheduleByUploadJob(input.uploadJobId);
    const now = new Date().toISOString();
    if (existing) {
      db.prepare(
        `UPDATE youtube_publication_schedules SET
           verified_youtube_channel_id = ?, youtube_video_id = COALESCE(?, youtube_video_id),
           scheduled_date = ?, scheduled_time = ?, timezone = ?, scheduled_utc_at = ?,
           publication_state = ?, retry_count = ?, last_checked_at = ?, verification_notes = ?, updated_at = ?
         WHERE upload_job_id = ?`
      ).run(
        input.verifiedYoutubeChannelId,
        input.youtubeVideoId,
        input.scheduledDate,
        input.scheduledTime,
        input.timezone,
        input.scheduledUtcAt,
        input.publicationState,
        input.retryCount ?? existing.retryCount,
        input.lastCheckedAt ?? existing.lastCheckedAt,
        input.verificationNotes ? redactString(input.verificationNotes) : existing.verificationNotes,
        now,
        input.uploadJobId
      );
      return (await this.getYoutubePublicationScheduleByUploadJob(input.uploadJobId))!;
    }
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO youtube_publication_schedules (
        id, user_id, channel_id, upload_job_id, verified_youtube_channel_id, youtube_video_id,
        scheduled_date, scheduled_time, timezone, scheduled_utc_at, publication_state,
        retry_count, last_checked_at, verification_notes, created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    ).run(
      id,
      input.userId,
      input.channelId,
      input.uploadJobId,
      input.verifiedYoutubeChannelId,
      input.youtubeVideoId,
      input.scheduledDate,
      input.scheduledTime,
      input.timezone,
      input.scheduledUtcAt,
      input.publicationState,
      input.retryCount ?? 0,
      input.lastCheckedAt ?? null,
      input.verificationNotes ? redactString(input.verificationNotes) : null,
      now,
      now
    );
    return (await this.getYoutubePublicationScheduleByUploadJob(input.uploadJobId))!;
  }

  async listYoutubePublicationSchedules(
    userId: string,
    filters?: { channelId?: string }
  ): Promise<YoutubePublicationScheduleRecord[]> {
    const clauses = ['user_id = ?'];
    const params: string[] = [userId];
    if (filters?.channelId) {
      clauses.push('channel_id = ?');
      params.push(filters.channelId);
    }
    const rows = this.getDb()
      .prepare(`SELECT * FROM youtube_publication_schedules WHERE ${clauses.join(' AND ')} ORDER BY scheduled_utc_at ASC`)
      .all(...params) as Record<string, unknown>[];
    return rows.map(mapYoutubePublicationScheduleRow);
  }

  async getYoutubePublicationScheduleByUploadJob(uploadJobId: string): Promise<YoutubePublicationScheduleRecord | null> {
    const row = this.getDb()
      .prepare(`SELECT * FROM youtube_publication_schedules WHERE upload_job_id = ?`)
      .get(uploadJobId) as Record<string, unknown> | undefined;
    return row ? mapYoutubePublicationScheduleRow(row) : null;
  }

  async getUserConsentRecord(userId: string, channelId?: string | null): Promise<UserConsentRecord | null> {
    const db = this.getDb();
    if (channelId) {
      const exact = db
        .prepare(`SELECT * FROM user_consent_records WHERE user_id = ? AND channel_id = ? ORDER BY updated_at DESC LIMIT 1`)
        .get(userId, channelId) as Record<string, unknown> | undefined;
      if (exact) return mapUserConsentRow(exact);
    }
    const globalRow = db
      .prepare(`SELECT * FROM user_consent_records WHERE user_id = ? AND channel_id IS NULL ORDER BY updated_at DESC LIMIT 1`)
      .get(userId) as Record<string, unknown> | undefined;
    if (globalRow) return mapUserConsentRow(globalRow);
    const anyRow = db
      .prepare(`SELECT * FROM user_consent_records WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1`)
      .get(userId) as Record<string, unknown> | undefined;
    return anyRow ? mapUserConsentRow(anyRow) : null;
  }

  async upsertUserConsentRecord(
    userId: string,
    input: ConsentAcceptanceInput & { policyVersion: string }
  ): Promise<UserConsentRecord> {
    const db = this.getDb();
    const now = new Date().toISOString();
    const existingRow = input.channelId
      ? (db
          .prepare(`SELECT * FROM user_consent_records WHERE user_id = ? AND channel_id = ? LIMIT 1`)
          .get(userId, input.channelId) as Record<string, unknown> | undefined)
      : (db
          .prepare(`SELECT * FROM user_consent_records WHERE user_id = ? AND channel_id IS NULL LIMIT 1`)
          .get(userId) as Record<string, unknown> | undefined);

    const historyEntry = {
      policyVersion: input.policyVersion,
      consentedAt: now,
      requestedScopes: input.requestedScopes,
      uploadPermissionGranted: input.uploadPermissionGranted,
      publishingMode: input.publishingMode,
      retentionDays: input.retentionDays
    };

    if (existingRow) {
      const prev = mapUserConsentRow(existingRow);
      const history = [...prev.consentHistory, historyEntry].slice(-25);
      db.prepare(
        `UPDATE user_consent_records SET
           policy_version = ?, youtube_tos_accepted = ?, google_privacy_accepted = ?, app_privacy_accepted = ?,
           data_scope_acknowledged = ?, single_owner_personal_app_acknowledged = ?, requested_scopes_json = ?,
           upload_permission_granted = ?, publishing_mode = ?, default_visibility = ?,
           scheduled_publishing_acknowledged = ?, retention_days = ?, consent_history_json = ?,
           consented_at = ?, revoked_at = NULL, updated_at = ?
         WHERE id = ?`
      ).run(
        input.policyVersion,
        input.youtubeTosAccepted ? 1 : 0,
        input.googlePrivacyAccepted ? 1 : 0,
        input.appPrivacyAccepted ? 1 : 0,
        input.dataScopeAcknowledged ? 1 : 0,
        input.singleOwnerPersonalAppAcknowledged ? 1 : 0,
        JSON.stringify(input.requestedScopes),
        input.uploadPermissionGranted ? 1 : 0,
        input.publishingMode,
        input.defaultVisibility,
        input.scheduledPublishingAcknowledged ? 1 : 0,
        input.retentionDays,
        JSON.stringify(history),
        now,
        now,
        prev.id
      );
      const updated = db.prepare(`SELECT * FROM user_consent_records WHERE id = ?`).get(prev.id) as Record<string, unknown>;
      return mapUserConsentRow(updated);
    }

    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO user_consent_records (
        id, user_id, channel_id, policy_version, youtube_tos_accepted, google_privacy_accepted,
        app_privacy_accepted, data_scope_acknowledged, single_owner_personal_app_acknowledged,
        requested_scopes_json, upload_permission_granted, publishing_mode, default_visibility,
        scheduled_publishing_acknowledged, retention_days, consent_history_json, consented_at,
        revoked_at, created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,?,?)`
    ).run(
      id,
      userId,
      input.channelId ?? null,
      input.policyVersion,
      input.youtubeTosAccepted ? 1 : 0,
      input.googlePrivacyAccepted ? 1 : 0,
      input.appPrivacyAccepted ? 1 : 0,
      input.dataScopeAcknowledged ? 1 : 0,
      input.singleOwnerPersonalAppAcknowledged ? 1 : 0,
      JSON.stringify(input.requestedScopes),
      input.uploadPermissionGranted ? 1 : 0,
      input.publishingMode,
      input.defaultVisibility,
      input.scheduledPublishingAcknowledged ? 1 : 0,
      input.retentionDays,
      JSON.stringify([historyEntry]),
      now,
      now,
      now
    );
    const created = db.prepare(`SELECT * FROM user_consent_records WHERE id = ?`).get(id) as Record<string, unknown>;
    return mapUserConsentRow(created);
  }

  async revokeUserConsentRecord(userId: string, channelId?: string | null): Promise<void> {
    const now = new Date().toISOString();
    if (channelId) {
      this.getDb()
        .prepare(
          `UPDATE user_consent_records SET upload_permission_granted = 0, revoked_at = ?, updated_at = ?
           WHERE user_id = ? AND channel_id = ?`
        )
        .run(now, now, userId, channelId);
      return;
    }
    this.getDb()
      .prepare(
        `UPDATE user_consent_records SET upload_permission_granted = 0, revoked_at = ?, updated_at = ?
         WHERE user_id = ?`
      )
      .run(now, now, userId);
  }

  async getPrivacyInventory(userId: string): Promise<PrivacyInventorySummary> {
    const db = this.getDb();
    const qCount = (sql: string, ...args: string[]) => {
      const r = db.prepare(sql).get(...args) as { c: number } | undefined;
      return Number(r?.c ?? 0);
    };
    const consent = await this.getUserConsentRecord(userId);
    return {
      channelsCount: qCount(`SELECT COUNT(*) AS c FROM youtube_channels WHERE user_id = ?`, userId),
      verifiedConnectedChannelsCount: qCount(
        `SELECT COUNT(*) AS c FROM youtube_channels WHERE user_id = ? AND connection_status = 'CONNECTED'`,
        userId
      ),
      analyticsCount:
        qCount(
          `SELECT COUNT(*) AS c FROM analytics a JOIN youtube_channels yc ON a.channel_id = yc.id WHERE yc.user_id = ?`,
          userId
        ) +
        qCount(`SELECT COUNT(*) AS c FROM channel_analytics_snapshots WHERE user_id = ?`, userId) +
        qCount(`SELECT COUNT(*) AS c FROM video_analytics WHERE user_id = ?`, userId),
      channelMemoryCount: qCount(
        `SELECT COUNT(*) AS c FROM channel_memory cm JOIN youtube_channels yc ON cm.channel_id = yc.id WHERE yc.user_id = ?`,
        userId
      ),
      scriptsAndProjectsCount:
        qCount(
          `SELECT COUNT(*) AS c FROM video_projects vp JOIN youtube_channels yc ON vp.channel_id = yc.id WHERE yc.user_id = ?`,
          userId
        ) +
        qCount(
          `SELECT COUNT(*) AS c FROM script_versions sv JOIN video_projects vp ON sv.project_id = vp.id JOIN youtube_channels yc ON vp.channel_id = yc.id WHERE yc.user_id = ?`,
          userId
        ),
      mediaAssetsCount: qCount(`SELECT COUNT(*) AS c FROM media_assets WHERE user_id = ?`, userId),
      renderJobsCount: qCount(`SELECT COUNT(*) AS c FROM video_render_jobs WHERE user_id = ?`, userId),
      uploadJobsCount: qCount(`SELECT COUNT(*) AS c FROM youtube_upload_jobs WHERE user_id = ?`, userId),
      schedulesCount: qCount(`SELECT COUNT(*) AS c FROM youtube_publication_schedules WHERE user_id = ?`, userId),
      activeUploadLockCount: qCount(
        `SELECT COUNT(*) AS c FROM youtube_upload_jobs WHERE user_id = ? AND state IN ('UPLOAD_INITIALIZING','UPLOADING','UPLOAD_RESUMING','UPLOAD_VERIFICATION')`,
        userId
      ),
      storedOAuthTokenChannelsCount: qCount(
        `SELECT COUNT(*) AS c FROM youtube_channels WHERE user_id = ? AND oauth_tokens_encrypted IS NOT NULL`,
        userId
      ),
      retainedSecurityAuditCount: qCount(`SELECT COUNT(*) AS c FROM security_events`),
      retentionDays: consent?.retentionDays ?? 90
    };
  }

  async deleteOwnerData(
    userId: string,
    input: { categories: DataDeletionCategory[]; channelId?: string }
  ): Promise<{
    counts: Record<string, number>;
    deletedObjectKeys: string[];
    preservedAuditEventsCount: number;
  }> {
    const db = this.getDb();
    const counts: Record<string, number> = {};
    const deletedObjectKeys = new Set<string>();
    const channelFilter = input.channelId;

    const collectMediaKeys = () => {
      const sql = channelFilter
        ? `SELECT DISTINCT object_key FROM media_assets WHERE user_id = ? AND channel_id = ?`
        : `SELECT DISTINCT object_key FROM media_assets WHERE user_id = ?`;
      const rows = (channelFilter ? db.prepare(sql).all(userId, channelFilter) : db.prepare(sql).all(userId)) as Array<{
        object_key: string | null;
      }>;
      for (const r of rows) if (r.object_key) deletedObjectKeys.add(r.object_key);

      const renderSql = channelFilter
        ? `SELECT output_object_key FROM video_render_jobs WHERE user_id = ? AND channel_id = ? AND output_object_key IS NOT NULL`
        : `SELECT output_object_key FROM video_render_jobs WHERE user_id = ? AND output_object_key IS NOT NULL`;
      const rRows = (
        channelFilter ? db.prepare(renderSql).all(userId, channelFilter) : db.prepare(renderSql).all(userId)
      ) as Array<{ output_object_key: string | null }>;
      for (const r of rRows) if (r.output_object_key) deletedObjectKeys.add(r.output_object_key);
    };

    db.exec('BEGIN IMMEDIATE');
    try {
      const cats = new Set(input.categories);
      if (cats.has('oauth_tokens')) {
        const res = channelFilter
          ? db
              .prepare(
                `UPDATE youtube_channels SET
                   oauth_tokens_encrypted = NULL, granted_scopes_json = '[]', access_token_expires_at = NULL,
                   connection_status = 'DISCONNECTED', refresh_token_status = 'missing', revoked_at = ?, updated_at = ?
                 WHERE user_id = ? AND id = ?`
              )
              .run(new Date().toISOString(), new Date().toISOString(), userId, channelFilter)
          : db
              .prepare(
                `UPDATE youtube_channels SET
                   oauth_tokens_encrypted = NULL, granted_scopes_json = '[]', access_token_expires_at = NULL,
                   connection_status = 'DISCONNECTED', refresh_token_status = 'missing', revoked_at = ?, updated_at = ?
                 WHERE user_id = ?`
              )
              .run(new Date().toISOString(), new Date().toISOString(), userId);
        counts.oauthTokensCleared = Number(res.changes ?? 0);
        db.prepare(`DELETE FROM oauth_states WHERE user_id = ?`).run(userId);
      }

      if (cats.has('analytics_data')) {
        const res = channelFilter
          ? db
              .prepare(
                `DELETE FROM analytics WHERE channel_id IN (SELECT id FROM youtube_channels WHERE user_id = ? AND id = ?)`
              )
              .run(userId, channelFilter)
          : db
              .prepare(`DELETE FROM analytics WHERE channel_id IN (SELECT id FROM youtube_channels WHERE user_id = ?)`)
              .run(userId);
        const sn = channelFilter
          ? db.prepare(`DELETE FROM channel_analytics_snapshots WHERE user_id = ? AND channel_id = ?`).run(userId, channelFilter)
          : db.prepare(`DELETE FROM channel_analytics_snapshots WHERE user_id = ?`).run(userId);
        const va = channelFilter
          ? db.prepare(`DELETE FROM video_analytics WHERE user_id = ? AND channel_id = ?`).run(userId, channelFilter)
          : db.prepare(`DELETE FROM video_analytics WHERE user_id = ?`).run(userId);
        const mh = channelFilter
          ? db.prepare(`DELETE FROM analytics_metric_history WHERE user_id = ? AND channel_id = ?`).run(userId, channelFilter)
          : db.prepare(`DELETE FROM analytics_metric_history WHERE user_id = ?`).run(userId);
        const ins = channelFilter
          ? db.prepare(`DELETE FROM analytics_insights WHERE user_id = ? AND channel_id = ?`).run(userId, channelFilter)
          : db.prepare(`DELETE FROM analytics_insights WHERE user_id = ?`).run(userId);
        const rep = channelFilter
          ? db.prepare(`DELETE FROM analytics_reports WHERE user_id = ? AND channel_id = ?`).run(userId, channelFilter)
          : db.prepare(`DELETE FROM analytics_reports WHERE user_id = ?`).run(userId);
        const sj = channelFilter
          ? db.prepare(`DELETE FROM analytics_sync_jobs WHERE user_id = ? AND channel_id = ?`).run(userId, channelFilter)
          : db.prepare(`DELETE FROM analytics_sync_jobs WHERE user_id = ?`).run(userId);
        counts.analyticsDeleted =
          Number(res.changes ?? 0) +
          Number(sn.changes ?? 0) +
          Number(va.changes ?? 0) +
          Number(mh.changes ?? 0) +
          Number(ins.changes ?? 0) +
          Number(rep.changes ?? 0) +
          Number(sj.changes ?? 0);
      }

      if (cats.has('channel_memory')) {
        const res = channelFilter
          ? db
              .prepare(
                `DELETE FROM channel_memory WHERE channel_id IN (SELECT id FROM youtube_channels WHERE user_id = ? AND id = ?)`
              )
              .run(userId, channelFilter)
          : db
              .prepare(`DELETE FROM channel_memory WHERE channel_id IN (SELECT id FROM youtube_channels WHERE user_id = ?)`)
              .run(userId);
        counts.channelMemoryDeleted = Number(res.changes ?? 0);
      }

      if (cats.has('publishing_history')) {
        const res = channelFilter
          ? db
              .prepare(
                `DELETE FROM youtube_upload_jobs
                 WHERE user_id = ? AND channel_id = ?
                   AND state NOT IN ('UPLOAD_INITIALIZING','UPLOADING','UPLOAD_RESUMING','UPLOAD_VERIFICATION')`
              )
              .run(userId, channelFilter)
          : db
              .prepare(
                `DELETE FROM youtube_upload_jobs
                 WHERE user_id = ?
                   AND state NOT IN ('UPLOAD_INITIALIZING','UPLOADING','UPLOAD_RESUMING','UPLOAD_VERIFICATION')`
              )
              .run(userId);
        counts.uploadJobsDeleted = Number(res.changes ?? 0);
      }

      if (cats.has('media_and_video_assets')) {
        collectMediaKeys();
        const rJobs = channelFilter
          ? db.prepare(`DELETE FROM video_render_jobs WHERE user_id = ? AND channel_id = ?`).run(userId, channelFilter)
          : db.prepare(`DELETE FROM video_render_jobs WHERE user_id = ?`).run(userId);
        const mJobs = channelFilter
          ? db.prepare(`DELETE FROM media_jobs WHERE user_id = ? AND channel_id = ?`).run(userId, channelFilter)
          : db.prepare(`DELETE FROM media_jobs WHERE user_id = ?`).run(userId);
        const mAssets = channelFilter
          ? db.prepare(`DELETE FROM media_assets WHERE user_id = ? AND channel_id = ?`).run(userId, channelFilter)
          : db.prepare(`DELETE FROM media_assets WHERE user_id = ?`).run(userId);
        counts.renderJobsDeleted = Number(rJobs.changes ?? 0);
        counts.mediaJobsDeleted = Number(mJobs.changes ?? 0);
        counts.mediaAssetsDeleted = Number(mAssets.changes ?? 0);
      }

      if (cats.has('scripts_and_projects')) {
        const rSess = channelFilter
          ? db.prepare(`DELETE FROM research_sessions WHERE user_id = ? AND channel_id = ?`).run(userId, channelFilter)
          : db.prepare(`DELETE FROM research_sessions WHERE user_id = ?`).run(userId);
        const cCand = channelFilter
          ? db
              .prepare(
                `DELETE FROM content_candidates WHERE channel_id IN (SELECT id FROM youtube_channels WHERE user_id = ? AND id = ?)`
              )
              .run(userId, channelFilter)
          : db
              .prepare(
                `DELETE FROM content_candidates WHERE channel_id IN (SELECT id FROM youtube_channels WHERE user_id = ?)`
              )
              .run(userId);
        const projs = channelFilter
          ? db
              .prepare(
                `DELETE FROM video_projects WHERE channel_id IN (SELECT id FROM youtube_channels WHERE user_id = ? AND id = ?)`
              )
              .run(userId, channelFilter)
          : db
              .prepare(`DELETE FROM video_projects WHERE channel_id IN (SELECT id FROM youtube_channels WHERE user_id = ?)`)
              .run(userId);
        const ideas = channelFilter
          ? db
              .prepare(
                `DELETE FROM content_ideas WHERE channel_id IN (SELECT id FROM youtube_channels WHERE user_id = ? AND id = ?)`
              )
              .run(userId, channelFilter)
          : db
              .prepare(`DELETE FROM content_ideas WHERE channel_id IN (SELECT id FROM youtube_channels WHERE user_id = ?)`)
              .run(userId);
        counts.researchSessionsDeleted = Number(rSess.changes ?? 0);
        counts.contentCandidatesDeleted = Number(cCand.changes ?? 0);
        counts.projectsAndScriptsDeleted = Number(projs.changes ?? 0);
        counts.topicIdeasDeleted = Number(ideas.changes ?? 0);
      }

      if (cats.has('channel_profile')) {
        collectMediaKeys();
        const ch = channelFilter
          ? db.prepare(`DELETE FROM youtube_channels WHERE user_id = ? AND id = ?`).run(userId, channelFilter)
          : db.prepare(`DELETE FROM youtube_channels WHERE user_id = ?`).run(userId);
        counts.channelsDeleted = Number(ch.changes ?? 0);
      }

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const auditCountRow = db.prepare(`SELECT COUNT(*) AS c FROM security_events`).get() as { c: number };
    return {
      counts,
      deletedObjectKeys: Array.from(deletedObjectKeys),
      preservedAuditEventsCount: Number(auditCountRow?.c ?? 0)
    };
  }

  // Phase 8: Analytics Intelligence Engine
  async createOrGetAnalyticsSyncJob(
    input: Parameters<StorageRepository['createOrGetAnalyticsSyncJob']>[0]
  ): Promise<{ job: AnalyticsSyncJobRecord; created: boolean }> {
    const db = this.getDb();
    const existing = db
      .prepare(`SELECT * FROM analytics_sync_jobs WHERE idempotency_key = ?`)
      .get(input.idempotencyKey) as Record<string, unknown> | undefined;
    if (existing) return { job: mapAnalyticsSyncJobRow(existing), created: false };
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO analytics_sync_jobs (
        id, user_id, channel_id, idempotency_key, sync_mode, state, start_date, end_date,
        source_api, metrics_requested_json, rows_synced, quota_units_used, retry_count, max_retries,
        started_at, created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,0,0,0,3,?,?,?)`
    ).run(
      id,
      input.userId,
      input.channelId,
      input.idempotencyKey,
      input.syncMode,
      input.state,
      input.startDate,
      input.endDate,
      input.sourceApi,
      JSON.stringify(input.metricsRequested),
      input.state === 'SYNCING' ? now : null,
      now,
      now
    );
    const row = db.prepare(`SELECT * FROM analytics_sync_jobs WHERE id = ?`).get(id) as Record<string, unknown>;
    return { job: mapAnalyticsSyncJobRow(row), created: true };
  }

  async finishAnalyticsSyncJob(
    jobId: string,
    input: Parameters<StorageRepository['finishAnalyticsSyncJob']>[1]
  ): Promise<AnalyticsSyncJobRecord | null> {
    const now = new Date().toISOString();
    const res = this.getDb()
      .prepare(
        `UPDATE analytics_sync_jobs SET
           state = ?, rows_synced = ?, quota_units_used = ?, error_code = ?, error_message = ?,
           retry_count = retry_count + ?, finished_at = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        input.state,
        input.rowsSynced,
        input.quotaUnitsUsed,
        input.errorCode ?? null,
        input.errorMessage ? redactString(input.errorMessage) : null,
        input.incrementRetry ? 1 : 0,
        now,
        now,
        jobId
      );
    if (Number(res.changes ?? 0) === 0) return null;
    const row = this.getDb().prepare(`SELECT * FROM analytics_sync_jobs WHERE id = ?`).get(jobId) as Record<string, unknown>;
    return mapAnalyticsSyncJobRow(row);
  }

  async listAnalyticsSyncJobs(userId: string, channelId: string, limit = 25): Promise<AnalyticsSyncJobRecord[]> {
    const rows = this.getDb()
      .prepare(`SELECT * FROM analytics_sync_jobs WHERE user_id = ? AND channel_id = ? ORDER BY created_at DESC LIMIT ?`)
      .all(userId, channelId, limit) as Record<string, unknown>[];
    return rows.map(mapAnalyticsSyncJobRow);
  }

  async upsertChannelAnalyticsSnapshot(
    input: Parameters<StorageRepository['upsertChannelAnalyticsSnapshot']>[0]
  ): Promise<ChannelAnalyticsSnapshotRecord> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `INSERT INTO channel_analytics_snapshots (
          id, user_id, channel_id, period_start, period_end, source_api, views, estimated_minutes_watched,
          average_view_duration_sec, subscribers_gained, subscribers_lost, likes, comments, shares,
          impressions, impression_ctr, verification_status, data_freshness, raw_metadata_json, retrieved_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(channel_id, period_start, period_end, source_api) DO UPDATE SET
          views = excluded.views,
          estimated_minutes_watched = excluded.estimated_minutes_watched,
          average_view_duration_sec = excluded.average_view_duration_sec,
          subscribers_gained = excluded.subscribers_gained,
          subscribers_lost = excluded.subscribers_lost,
          likes = excluded.likes,
          comments = excluded.comments,
          shares = excluded.shares,
          impressions = excluded.impressions,
          impression_ctr = excluded.impression_ctr,
          verification_status = excluded.verification_status,
          data_freshness = excluded.data_freshness,
          raw_metadata_json = excluded.raw_metadata_json,
          retrieved_at = excluded.retrieved_at`
      )
      .run(
        id,
        input.userId,
        input.channelId,
        input.periodStart,
        input.periodEnd,
        input.sourceApi,
        input.views,
        input.estimatedMinutesWatched,
        input.averageViewDurationSec,
        input.subscribersGained,
        input.subscribersLost,
        input.likes,
        input.comments,
        input.shares,
        input.impressions,
        input.impressionCtr,
        input.verificationStatus,
        input.dataFreshness,
        JSON.stringify(redactSensitiveData(input.rawMetadata ?? {})),
        now
      );
    const row = this.getDb()
      .prepare(`SELECT * FROM channel_analytics_snapshots WHERE channel_id = ? AND period_start = ? AND period_end = ? AND source_api = ?`)
      .get(input.channelId, input.periodStart, input.periodEnd, input.sourceApi) as Record<string, unknown>;
    return mapChannelAnalyticsSnapshotRow(row);
  }

  async listChannelAnalyticsSnapshots(userId: string, channelId: string, limit = 30): Promise<ChannelAnalyticsSnapshotRecord[]> {
    const rows = this.getDb()
      .prepare(`SELECT * FROM channel_analytics_snapshots WHERE user_id = ? AND channel_id = ? ORDER BY period_end DESC, retrieved_at DESC LIMIT ?`)
      .all(userId, channelId, limit) as Record<string, unknown>[];
    return rows.map(mapChannelAnalyticsSnapshotRow);
  }

  async upsertVideoAnalytics(
    input: Parameters<StorageRepository['upsertVideoAnalytics']>[0]
  ): Promise<VideoAnalyticsRecord> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `INSERT INTO video_analytics (
          id, user_id, channel_id, youtube_video_id, title, published_at, period_start, period_end,
          source_api, views, estimated_minutes_watched, average_view_duration_sec, audience_watch_ratio_avg,
          impressions, impression_ctr, subscribers_gained, likes, comments, shares, topic_tag, language,
          format, verification_status, data_freshness, retention_curve_json, retrieved_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(channel_id, youtube_video_id, period_start, period_end, source_api) DO UPDATE SET
          title = excluded.title,
          published_at = COALESCE(excluded.published_at, video_analytics.published_at),
          views = excluded.views,
          estimated_minutes_watched = excluded.estimated_minutes_watched,
          average_view_duration_sec = excluded.average_view_duration_sec,
          audience_watch_ratio_avg = COALESCE(excluded.audience_watch_ratio_avg, video_analytics.audience_watch_ratio_avg),
          impressions = excluded.impressions,
          impression_ctr = excluded.impression_ctr,
          subscribers_gained = excluded.subscribers_gained,
          likes = excluded.likes,
          comments = excluded.comments,
          shares = excluded.shares,
          topic_tag = COALESCE(excluded.topic_tag, video_analytics.topic_tag),
          language = COALESCE(excluded.language, video_analytics.language),
          format = COALESCE(excluded.format, video_analytics.format),
          verification_status = excluded.verification_status,
          data_freshness = excluded.data_freshness,
          retention_curve_json = CASE WHEN excluded.retention_curve_json != '[]' THEN excluded.retention_curve_json ELSE video_analytics.retention_curve_json END,
          retrieved_at = excluded.retrieved_at`
      )
      .run(
        id,
        input.userId,
        input.channelId,
        input.youtubeVideoId,
        input.title,
        input.publishedAt,
        input.periodStart,
        input.periodEnd,
        input.sourceApi,
        input.views,
        input.estimatedMinutesWatched,
        input.averageViewDurationSec,
        input.audienceWatchRatioAvg,
        input.impressions,
        input.impressionCtr,
        input.subscribersGained,
        input.likes,
        input.comments,
        input.shares,
        input.topicTag,
        input.language,
        input.format,
        input.verificationStatus,
        input.dataFreshness,
        JSON.stringify(input.retentionCurve),
        now
      );
    const row = this.getDb()
      .prepare(`SELECT * FROM video_analytics WHERE channel_id = ? AND youtube_video_id = ? AND period_start = ? AND period_end = ? AND source_api = ?`)
      .get(input.channelId, input.youtubeVideoId, input.periodStart, input.periodEnd, input.sourceApi) as Record<string, unknown>;
    return mapVideoAnalyticsRow(row);
  }

  async listVideoAnalytics(userId: string, channelId: string): Promise<VideoAnalyticsRecord[]> {
    const rows = this.getDb()
      .prepare(`SELECT * FROM video_analytics WHERE user_id = ? AND channel_id = ? ORDER BY COALESCE(views, -1) DESC, retrieved_at DESC`)
      .all(userId, channelId) as Record<string, unknown>[];
    return rows.map(mapVideoAnalyticsRow);
  }

  async upsertAnalyticsMetricHistory(
    input: Parameters<StorageRepository['upsertAnalyticsMetricHistory']>[0]
  ): Promise<void> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const vid = input.youtubeVideoId ?? '';
    this.getDb()
      .prepare(
        `INSERT INTO analytics_metric_history (
          id, user_id, channel_id, youtube_video_id, metric_name, metric_value,
          reporting_period_start, reporting_period_end, source_api, verification_status,
          data_freshness, retrieved_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(channel_id, youtube_video_id, metric_name, reporting_period_start, reporting_period_end, source_api) DO UPDATE SET
          metric_value = excluded.metric_value,
          verification_status = excluded.verification_status,
          data_freshness = excluded.data_freshness,
          retrieved_at = excluded.retrieved_at`
      )
      .run(
        id,
        input.userId,
        input.channelId,
        vid,
        input.metricName,
        input.metricValue,
        input.reportingPeriodStart,
        input.reportingPeriodEnd,
        input.sourceApi,
        input.verificationStatus,
        input.dataFreshness,
        now
      );
  }

  async listAnalyticsMetricHistory(userId: string, channelId: string, limit = 120): Promise<AnalyticsMetricHistoryRecord[]> {
    const rows = this.getDb()
      .prepare(`SELECT * FROM analytics_metric_history WHERE user_id = ? AND channel_id = ? ORDER BY reporting_period_end DESC, metric_name ASC LIMIT ?`)
      .all(userId, channelId, limit) as Record<string, unknown>[];
    return rows.map(mapAnalyticsMetricHistoryRow);
  }

  async createAnalyticsInsight(
    input: Parameters<StorageRepository['createAnalyticsInsight']>[0]
  ): Promise<AnalyticsInsightRecord> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `INSERT INTO analytics_insights (
          id, user_id, channel_id, insight_type, title, summary, evidence_json, sample_size,
          confidence_label, is_deterministic, suggested_topic, correlation_warning,
          confirmed_by_owner, status, created_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0,'proposed',?,?)`
      )
      .run(
        id,
        input.userId,
        input.channelId,
        input.insightType,
        input.title,
        input.summary,
        JSON.stringify(redactSensitiveData(input.evidence)),
        input.sampleSize,
        input.confidenceLabel,
        input.isDeterministic ? 1 : 0,
        input.suggestedTopic,
        input.correlationWarning,
        now,
        now
      );
    const row = this.getDb().prepare(`SELECT * FROM analytics_insights WHERE id = ?`).get(id) as Record<string, unknown>;
    return mapAnalyticsInsightRow(row);
  }

  async listAnalyticsInsights(userId: string, channelId: string): Promise<AnalyticsInsightRecord[]> {
    const rows = this.getDb()
      .prepare(`SELECT * FROM analytics_insights WHERE user_id = ? AND channel_id = ? ORDER BY created_at DESC`)
      .all(userId, channelId) as Record<string, unknown>[];
    return rows.map(mapAnalyticsInsightRow);
  }

  async updateAnalyticsInsightStatus(
    userId: string,
    channelId: string,
    insightId: string,
    status: 'confirmed' | 'dismissed'
  ): Promise<AnalyticsInsightRecord | null> {
    const now = new Date().toISOString();
    const res = this.getDb()
      .prepare(
        `UPDATE analytics_insights SET status = ?, confirmed_by_owner = ?, updated_at = ?
         WHERE id = ? AND user_id = ? AND channel_id = ?`
      )
      .run(status, status === 'confirmed' ? 1 : 0, now, insightId, userId, channelId);
    if (Number(res.changes ?? 0) === 0) return null;
    const row = this.getDb().prepare(`SELECT * FROM analytics_insights WHERE id = ?`).get(insightId) as Record<string, unknown>;
    return mapAnalyticsInsightRow(row);
  }

  async createAnalyticsReport(
    input: Parameters<StorageRepository['createAnalyticsReport']>[0]
  ): Promise<AnalyticsReportRecord> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `INSERT INTO analytics_reports (
          id, user_id, channel_id, report_type, period_start, period_end, summary_json,
          is_deterministic, source_note, created_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        id,
        input.userId,
        input.channelId,
        input.reportType,
        input.periodStart,
        input.periodEnd,
        JSON.stringify(redactSensitiveData(input.summary)),
        input.isDeterministic ? 1 : 0,
        input.sourceNote,
        now
      );
    const row = this.getDb().prepare(`SELECT * FROM analytics_reports WHERE id = ?`).get(id) as Record<string, unknown>;
    return mapAnalyticsReportRow(row);
  }

  async listAnalyticsReports(userId: string, channelId: string, limit = 20): Promise<AnalyticsReportRecord[]> {
    const rows = this.getDb()
      .prepare(`SELECT * FROM analytics_reports WHERE user_id = ? AND channel_id = ? ORDER BY created_at DESC LIMIT ?`)
      .all(userId, channelId, limit) as Record<string, unknown>[];
    return rows.map(mapAnalyticsReportRow);
  }

  // Phase 8: Credential Vault, Health & Provider Selection
  async listIntegrationCredentials(userId: string): Promise<StoredCredentialSummary[]> {
    const rows = this.getDb()
      .prepare(`SELECT * FROM integration_credentials WHERE user_id = ? ORDER BY integration_id ASC`)
      .all(userId) as Record<string, unknown>[];
    return rows.map(mapStoredCredentialSummaryRow);
  }

  async getIntegrationCredentialSummary(userId: string, integrationId: string): Promise<StoredCredentialSummary | null> {
    const row = this.getDb()
      .prepare(`SELECT * FROM integration_credentials WHERE user_id = ? AND integration_id = ?`)
      .get(userId, integrationId) as Record<string, unknown> | undefined;
    return row ? mapStoredCredentialSummaryRow(row) : null;
  }

  async getIntegrationCredentialWithSecret(
    userId: string,
    integrationId: string
  ): Promise<{ summary: StoredCredentialSummary; encryptedPayload: string } | null> {
    const row = this.getDb()
      .prepare(`SELECT * FROM integration_credentials WHERE user_id = ? AND integration_id = ?`)
      .get(userId, integrationId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      summary: mapStoredCredentialSummaryRow(row),
      encryptedPayload: String(row.encrypted_payload)
    };
  }

  async upsertIntegrationCredential(
    input: Parameters<StorageRepository['upsertIntegrationCredential']>[0]
  ): Promise<{ status: 'saved'; credential: StoredCredentialSummary } | { status: 'version_conflict'; currentVersion: number }> {
    const db = this.getDb();
    const now = new Date().toISOString();
    db.exec('BEGIN IMMEDIATE');
    try {
      const existing = db
        .prepare(`SELECT * FROM integration_credentials WHERE user_id = ? AND integration_id = ?`)
        .get(input.userId, input.integrationId) as Record<string, unknown> | undefined;

      if (existing) {
        const currentVersion = Number(existing.version_number ?? 1);
        if (input.expectedVersionNumber !== undefined && input.expectedVersionNumber !== currentVersion) {
          db.exec('ROLLBACK');
          return { status: 'version_conflict', currentVersion };
        }
        db.prepare(
          `UPDATE integration_credentials SET
             category = ?, provider_name = ?, secret_kind = ?, masked_identifier = ?, last_four = ?,
             encrypted_payload = ?, key_version = ?, version_number = ?, expires_at = ?, rotation_reminder_at = ?,
             health_state = ?, pricing_classification = ?, owner_authorized = ?, updated_at = ?
           WHERE user_id = ? AND integration_id = ?`
        ).run(
          input.category,
          input.providerName,
          input.secretKind,
          input.maskedIdentifier,
          input.lastFour,
          input.encryptedPayload,
          input.keyVersion,
          currentVersion + 1,
          input.expiresAt,
          input.rotationReminderAt,
          input.healthState,
          input.pricingClassification,
          input.ownerAuthorized ? 1 : 0,
          now,
          input.userId,
          input.integrationId
        );
      } else {
        db.prepare(
          `INSERT INTO integration_credentials (
            id, user_id, integration_id, category, provider_name, secret_kind, masked_identifier, last_four,
            encrypted_payload, key_version, version_number, expires_at, rotation_reminder_at, health_state,
            quota_state, pricing_classification, owner_authorized, created_at, updated_at
          ) VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?,?,'unknown',?,?,?,?)`
        ).run(
          crypto.randomUUID(),
          input.userId,
          input.integrationId,
          input.category,
          input.providerName,
          input.secretKind,
          input.maskedIdentifier,
          input.lastFour,
          input.encryptedPayload,
          input.keyVersion,
          input.expiresAt,
          input.rotationReminderAt,
          input.healthState,
          input.pricingClassification,
          input.ownerAuthorized ? 1 : 0,
          now,
          now
        );
      }

      db.prepare(
        `INSERT INTO integration_credential_history (id, user_id, integration_id, action, actor, key_version, masked_identifier, health_state, note, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`
      ).run(
        crypto.randomUUID(),
        input.userId,
        input.integrationId,
        input.action,
        input.actor,
        input.keyVersion,
        input.maskedIdentifier,
        input.healthState,
        input.note ? redactString(input.note) : null,
        now
      );
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    const row = db
      .prepare(`SELECT * FROM integration_credentials WHERE user_id = ? AND integration_id = ?`)
      .get(input.userId, input.integrationId) as Record<string, unknown>;
    return { status: 'saved', credential: mapStoredCredentialSummaryRow(row) };
  }

  async updateIntegrationCredentialHealth(
    input: Parameters<StorageRepository['updateIntegrationCredentialHealth']>[0]
  ): Promise<StoredCredentialSummary | null> {
    const db = this.getDb();
    const existing = await this.getIntegrationCredentialSummary(input.userId, input.integrationId);
    if (!existing) return null;
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE integration_credentials SET
         health_state = ?,
         quota_state = COALESCE(?, quota_state),
         last_error_category = ?,
         last_error_message = ?,
         last_verified_at = CASE WHEN ? = 1 THEN ? ELSE last_verified_at END,
         last_successful_op_at = CASE WHEN ? = 1 THEN ? ELSE last_successful_op_at END,
         last_failure_at = CASE WHEN ? = 1 THEN ? ELSE last_failure_at END,
         updated_at = ?
       WHERE user_id = ? AND integration_id = ?`
    ).run(
      input.healthState,
      input.quotaState ?? null,
      input.errorCategory !== undefined ? input.errorCategory : existing.lastErrorCategory,
      input.errorMessage !== undefined ? (input.errorMessage ? redactString(input.errorMessage) : null) : existing.lastErrorMessage,
      input.markVerified ? 1 : 0,
      now,
      input.markSuccessOp ? 1 : 0,
      now,
      input.markFailure ? 1 : 0,
      now,
      now,
      input.userId,
      input.integrationId
    );
    db.prepare(
      `INSERT INTO integration_health_snapshots (id, user_id, integration_id, health_state, latency_ms, error_category, quota_state, checked_at)
       VALUES (?,?,?,?,?,?,?,?)`
    ).run(
      crypto.randomUUID(),
      input.userId,
      input.integrationId,
      input.healthState,
      input.latencyMs ?? null,
      input.errorCategory ?? null,
      input.quotaState ?? existing.quotaState,
      now
    );
    db.prepare(
      `INSERT INTO integration_credential_history (id, user_id, integration_id, action, actor, key_version, masked_identifier, health_state, note, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`
    ).run(
      crypto.randomUUID(),
      input.userId,
      input.integrationId,
      input.markFailure ? 'verification_failed' : 'verified',
      input.actor,
      existing.keyVersion,
      existing.maskedIdentifier,
      input.healthState,
      input.note ? redactString(input.note) : null,
      now
    );
    return this.getIntegrationCredentialSummary(input.userId, input.integrationId);
  }

  async deleteIntegrationCredential(
    userId: string,
    integrationId: string,
    actor: string,
    action: 'deleted' | 'disconnected' = 'deleted'
  ): Promise<boolean> {
    const db = this.getDb();
    const existing = await this.getIntegrationCredentialSummary(userId, integrationId);
    if (!existing) return false;
    const now = new Date().toISOString();
    const res = db
      .prepare(`DELETE FROM integration_credentials WHERE user_id = ? AND integration_id = ?`)
      .run(userId, integrationId);
    if (Number(res.changes ?? 0) === 0) return false;
    db.prepare(
      `INSERT INTO integration_credential_history (id, user_id, integration_id, action, actor, key_version, masked_identifier, health_state, note, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`
    ).run(
      crypto.randomUUID(),
      userId,
      integrationId,
      action,
      actor,
      existing.keyVersion,
      existing.maskedIdentifier,
      'NOT_CONFIGURED',
      action === 'disconnected' ? 'Integration disconnected and encrypted secret removed' : 'Encrypted secret permanently deleted',
      now
    );
    return true;
  }

  async listCredentialHistory(userId: string, limit = 100): Promise<CredentialHistoryRecord[]> {
    const rows = this.getDb()
      .prepare(`SELECT * FROM integration_credential_history WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`)
      .all(userId, limit) as Record<string, unknown>[];
    return rows.map(mapCredentialHistoryRow);
  }

  async getProviderSelectionPolicy(userId: string, featureKey: string): Promise<ProviderSelectionPolicyRecord | null> {
    const row = this.getDb()
      .prepare(`SELECT * FROM provider_selection_policies WHERE user_id = ? AND feature_key = ?`)
      .get(userId, featureKey) as Record<string, unknown> | undefined;
    return row ? mapProviderSelectionPolicyRow(row) : null;
  }

  async listProviderSelectionPolicies(userId: string): Promise<ProviderSelectionPolicyRecord[]> {
    const rows = this.getDb()
      .prepare(`SELECT * FROM provider_selection_policies WHERE user_id = ? ORDER BY feature_key ASC`)
      .all(userId) as Record<string, unknown>[];
    return rows.map(mapProviderSelectionPolicyRow);
  }

  async upsertProviderSelectionPolicy(
    userId: string,
    featureKey: string,
    input: ProviderSelectionPolicyInput & { activeProviderId?: string | null }
  ): Promise<ProviderSelectionPolicyRecord> {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    this.getDb()
      .prepare(
        `INSERT INTO provider_selection_policies (
          id, user_id, feature_key, primary_provider_id, backup_providers_json, allowed_providers_json,
          priority_order_json, automatic_failover, max_retries, quota_limit, privacy_requirement,
          active_provider_id, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(user_id, feature_key) DO UPDATE SET
          primary_provider_id = excluded.primary_provider_id,
          backup_providers_json = excluded.backup_providers_json,
          allowed_providers_json = excluded.allowed_providers_json,
          priority_order_json = excluded.priority_order_json,
          automatic_failover = excluded.automatic_failover,
          max_retries = excluded.max_retries,
          quota_limit = excluded.quota_limit,
          privacy_requirement = excluded.privacy_requirement,
          active_provider_id = COALESCE(excluded.active_provider_id, provider_selection_policies.active_provider_id),
          updated_at = excluded.updated_at`
      )
      .run(
        id,
        userId,
        featureKey,
        input.primaryProviderId,
        JSON.stringify(input.backupProviders),
        JSON.stringify(input.allowedProviders),
        JSON.stringify(input.priorityOrder),
        input.automaticFailover ? 1 : 0,
        input.maxRetries,
        input.quotaLimit ?? null,
        input.privacyRequirement,
        input.activeProviderId !== undefined ? input.activeProviderId : input.primaryProviderId,
        now
      );
    return (await this.getProviderSelectionPolicy(userId, featureKey))!;
  }

  async recordProviderSwitchEvent(
    input: Parameters<StorageRepository['recordProviderSwitchEvent']>[0]
  ): Promise<ProviderSwitchEventRecord> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `INSERT INTO provider_switch_events (
          id, user_id, feature_key, previous_provider_id, new_provider_id, reason,
          cost_classification, authorization_decision, result, created_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        id,
        input.userId,
        input.featureKey,
        input.previousProviderId,
        input.newProviderId,
        redactString(input.reason),
        input.costClassification,
        input.authorizationDecision,
        input.result,
        now
      );
    const row = this.getDb().prepare(`SELECT * FROM provider_switch_events WHERE id = ?`).get(id) as Record<string, unknown>;
    return mapProviderSwitchEventRow(row);
  }

  async listProviderSwitchEvents(userId: string, limit = 100): Promise<ProviderSwitchEventRecord[]> {
    const rows = this.getDb()
      .prepare(`SELECT * FROM provider_switch_events WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`)
      .all(userId, limit) as Record<string, unknown>[];
    return rows.map(mapProviderSwitchEventRow);
  }

  // ===== PHASE 9: AUTOTUBE SHIELD ADVANCED SECURITY =====

  async getEmergencySecurityState(): Promise<SecurityEmergencyStateRecord> {
    const row = this.getDb()
      .prepare(`SELECT * FROM security_emergency_state WHERE id = 'singleton'`)
      .get() as Record<string, unknown> | undefined;
    return row ? mapEmergencyStateRow(row) : defaultEmergencyState();
  }

  async saveEmergencySecurityState(
    state: Omit<SecurityEmergencyStateRecord, 'updatedAt'>
  ): Promise<SecurityEmergencyStateRecord> {
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `INSERT INTO security_emergency_state (
          id, active, activated_at, activated_by, reason, in_progress_policy, blocks_json,
          paused_autopilot_channels, recovered_at, recovered_by, recovery_note, updated_at
        ) VALUES ('singleton',?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET
          active = excluded.active,
          activated_at = excluded.activated_at,
          activated_by = excluded.activated_by,
          reason = excluded.reason,
          in_progress_policy = excluded.in_progress_policy,
          blocks_json = excluded.blocks_json,
          paused_autopilot_channels = excluded.paused_autopilot_channels,
          recovered_at = excluded.recovered_at,
          recovered_by = excluded.recovered_by,
          recovery_note = excluded.recovery_note,
          updated_at = excluded.updated_at`
      )
      .run(
        state.active ? 1 : 0,
        state.activatedAt,
        state.activatedBy,
        state.reason ? redactString(state.reason) : null,
        state.inProgressPolicy,
        JSON.stringify(state.blocks),
        state.pausedAutopilotChannels,
        state.recoveredAt,
        state.recoveredBy,
        state.recoveryNote ? redactString(state.recoveryNote) : null,
        now
      );
    return this.getEmergencySecurityState();
  }

  async pauseAllAutopilotForUser(userId: string, reason: string): Promise<number> {
    const safeReason = redactString(reason).slice(0, 300);
    const channels = this.getDb()
      .prepare(`SELECT id FROM youtube_channels WHERE user_id = ?`)
      .all(userId) as Array<{ id: string }>;
    let count = 0;
    const now = new Date().toISOString();
    for (const ch of channels) {
      const row = this.getDb()
        .prepare(`SELECT autopilot_policy_json FROM automation_settings WHERE channel_id = ?`)
        .get(ch.id) as { autopilot_policy_json?: string } | undefined;
      const existing = AutopilotPolicySchema.parse(parseJsonColumn(row?.autopilot_policy_json ?? null, {}));
      const updated = { ...existing, enabled: false };
      this.getDb()
        .prepare(
          `UPDATE automation_settings
           SET active = 0, paused_reason = ?, autopilot_policy_json = ?, updated_at = ?
           WHERE channel_id = ?`
        )
        .run(safeReason, JSON.stringify(updated), now, ch.id);
      count++;
    }
    return count;
  }

  async getNetworkProtectionPolicy(): Promise<NetworkProtectionPolicyRecord> {
    const row = this.getDb()
      .prepare(`SELECT * FROM security_network_policies WHERE id = 'singleton'`)
      .get() as Record<string, unknown> | undefined;
    return row ? mapNetworkPolicyRow(row) : defaultNetworkPolicy();
  }

  async saveNetworkProtectionPolicy(input: NetworkProtectionPolicyInput): Promise<NetworkProtectionPolicyRecord> {
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `INSERT INTO security_network_policies (
          id, ip_blocklist_json, ip_allowlist_json, blocked_methods_json,
          suspicious_threshold_per_min, high_risk_limits_json, request_timeout_ms, updated_at
        ) VALUES ('singleton',?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET
          ip_blocklist_json = excluded.ip_blocklist_json,
          ip_allowlist_json = excluded.ip_allowlist_json,
          blocked_methods_json = excluded.blocked_methods_json,
          suspicious_threshold_per_min = excluded.suspicious_threshold_per_min,
          high_risk_limits_json = excluded.high_risk_limits_json,
          request_timeout_ms = excluded.request_timeout_ms,
          updated_at = excluded.updated_at`
      )
      .run(
        JSON.stringify(input.ipBlocklist),
        JSON.stringify(input.ipAllowlist),
        JSON.stringify(input.blockedMethods),
        input.suspiciousThresholdPerMin,
        JSON.stringify(input.highRiskLimits),
        input.requestTimeoutMs,
        now
      );
    return this.getNetworkProtectionPolicy();
  }

  async recordCredentialAccessAudit(
    input: Parameters<StorageRepository['recordCredentialAccessAudit']>[0]
  ): Promise<CredentialAccessAuditRecord> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.getDb()
      .prepare(
        `INSERT INTO credential_access_audit (
          id, user_id, credential_id, requesting_service, access_purpose,
          authorization_decision, result, correlation_id, created_at
        ) VALUES (?,?,?,?,?,?,?,?,?)`
      )
      .run(
        id,
        input.userId,
        input.credentialId,
        input.requestingService,
        redactString(input.accessPurpose).slice(0, 240),
        input.authorizationDecision,
        input.result,
        input.correlationId ?? null,
        now
      );
    const row = this.getDb()
      .prepare(`SELECT * FROM credential_access_audit WHERE id = ?`)
      .get(id) as Record<string, unknown>;
    return mapCredentialAccessAuditRow(row);
  }

  async listCredentialAccessAudits(userId: string, limit = 100): Promise<CredentialAccessAuditRecord[]> {
    const clamped = Math.max(1, Math.min(limit, 200));
    const rows = this.getDb()
      .prepare(`SELECT * FROM credential_access_audit WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`)
      .all(userId, clamped) as Record<string, unknown>[];
    return rows.map(mapCredentialAccessAuditRow);
  }

  async listUserSessions(userId: string, currentTokenHash?: string): Promise<ActiveSessionSummary[]> {
    const rows = this.getDb()
      .prepare(`SELECT * FROM sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`)
      .all(userId) as Record<string, unknown>[];
    return rows.map((r) => mapSessionSummaryRow(r, currentTokenHash));
  }

  async revokeSessionById(userId: string, sessionId: string, revokedAtIso: string): Promise<boolean> {
    const res = this.getDb()
      .prepare(`UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL`)
      .run(revokedAtIso, sessionId, userId);
    return Number(res.changes) > 0;
  }

  async revokeOtherSessions(userId: string, keepTokenHash: string, revokedAtIso: string): Promise<number> {
    const res = this.getDb()
      .prepare(`UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND token_hash != ? AND revoked_at IS NULL`)
      .run(revokedAtIso, userId, keepTokenHash);
    return Number(res.changes);
  }

  async upsertSecurityThreatAlert(
    input: Parameters<StorageRepository['upsertSecurityThreatAlert']>[0]
  ): Promise<SecurityThreatAlertRecord> {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const safeEvidence = redactSensitiveData(input.evidence);
    this.getDb()
      .prepare(
        `INSERT INTO security_threat_alerts (
          id, rule_id, category, severity, title, summary, occurrence_count,
          actor, target_resource, evidence_json, status, detected_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,'open',?,?)
        ON CONFLICT(rule_id) DO UPDATE SET
          severity = excluded.severity,
          title = excluded.title,
          summary = excluded.summary,
          occurrence_count = excluded.occurrence_count,
          actor = excluded.actor,
          target_resource = excluded.target_resource,
          evidence_json = excluded.evidence_json,
          updated_at = excluded.updated_at`
      )
      .run(
        id,
        input.ruleId,
        input.category,
        input.severity,
        redactString(input.title),
        redactString(input.summary),
        input.occurrenceCount,
        input.actor ?? null,
        input.targetResource ?? null,
        JSON.stringify(safeEvidence),
        now,
        now
      );
    const row = this.getDb()
      .prepare(`SELECT * FROM security_threat_alerts WHERE rule_id = ?`)
      .get(input.ruleId) as Record<string, unknown>;
    return mapThreatAlertRow(row);
  }

  async listSecurityThreatAlerts(limit = 100): Promise<SecurityThreatAlertRecord[]> {
    const clamped = Math.max(1, Math.min(limit, 200));
    const rows = this.getDb()
      .prepare(`SELECT * FROM security_threat_alerts ORDER BY updated_at DESC LIMIT ?`)
      .all(clamped) as Record<string, unknown>[];
    return rows.map(mapThreatAlertRow);
  }

  async updateSecurityThreatAlertStatus(
    alertId: string,
    status: 'open' | 'acknowledged' | 'resolved'
  ): Promise<SecurityThreatAlertRecord | null> {
    const now = new Date().toISOString();
    const res = this.getDb()
      .prepare(`UPDATE security_threat_alerts SET status = ?, updated_at = ? WHERE id = ?`)
      .run(status, now, alertId);
    if (Number(res.changes) === 0) return null;
    const row = this.getDb()
      .prepare(`SELECT * FROM security_threat_alerts WHERE id = ?`)
      .get(alertId) as Record<string, unknown>;
    return mapThreatAlertRow(row);
  }
}
