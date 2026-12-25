-- AutoTube AI Migration 006: Phase 5A Voice, Visual Asset, Subtitle & Media Job Infrastructure

CREATE TABLE IF NOT EXISTS media_assets (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES video_projects(id) ON DELETE CASCADE,
  script_version_id UUID REFERENCES script_versions(id) ON DELETE SET NULL,
  storyboard_id UUID REFERENCES storyboards(id) ON DELETE SET NULL,
  scene_id TEXT NOT NULL,
  media_type TEXT NOT NULL CHECK (media_type IN ('audio', 'visual', 'subtitle')),
  asset_role TEXT NOT NULL DEFAULT 'scene_asset',
  title TEXT NOT NULL,
  storage_provider TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  storage_object_id UUID REFERENCES storage_objects(id) ON DELETE SET NULL,
  mime_type TEXT NOT NULL,
  file_extension TEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
  checksum_sha256 TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('AI_GENERATED', 'OWNER_UPLOADED', 'ORIGINAL_FIXTURE', 'EXTERNAL_LICENSED', 'UNAVAILABLE')),
  provider_id TEXT NOT NULL,
  source_url TEXT,
  license TEXT NOT NULL,
  retrieved_at TIMESTAMPTZ,
  language TEXT,
  voice_identity TEXT,
  duration_ms INTEGER,
  sample_rate_hz INTEGER,
  channels INTEGER,
  normalization_meta_json JSONB,
  width INTEGER,
  height INTEGER,
  subtitle_format TEXT,
  encoding TEXT,
  cue_count INTEGER,
  validation_status TEXT NOT NULL DEFAULT 'pending' CHECK (validation_status IN ('pending', 'valid', 'invalid')),
  validation_report_json JSONB,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('ready', 'pending', 'invalid', 'deleted')),
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  expires_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_media_assets_project_scene ON media_assets(project_id, scene_id);
CREATE INDEX IF NOT EXISTS idx_media_assets_user_type ON media_assets(user_id, media_type, deleted_at);
CREATE INDEX IF NOT EXISTS idx_media_assets_expiry ON media_assets(deleted_at, expires_at);

CREATE TABLE IF NOT EXISTS media_jobs (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES video_projects(id) ON DELETE CASCADE,
  script_version_id UUID REFERENCES script_versions(id) ON DELETE SET NULL,
  storyboard_id UUID REFERENCES storyboards(id) ON DELETE SET NULL,
  scene_id TEXT NOT NULL,
  task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
  job_type TEXT NOT NULL CHECK (job_type IN ('voice', 'visual', 'subtitle')),
  state TEXT NOT NULL CHECK (state IN ('QUEUED', 'PLANNED', 'PROCESSING', 'VALIDATING', 'READY', 'FAILED', 'BLOCKED', 'CANCELLED')),
  idempotency_key TEXT NOT NULL UNIQUE,
  provider_id TEXT NOT NULL,
  requested_format TEXT NOT NULL,
  requested_language TEXT,
  input_payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  output_asset_id UUID REFERENCES media_assets(id) ON DELETE SET NULL,
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3,
  lease_owner TEXT,
  lease_expires_at TIMESTAMPTZ,
  timeout_sec INTEGER NOT NULL DEFAULT 600,
  error_code TEXT,
  error_message TEXT,
  verification_report_json JSONB,
  state_history_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_media_jobs_project ON media_jobs(project_id, job_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_jobs_state_lease ON media_jobs(state, lease_expires_at);
CREATE INDEX IF NOT EXISTS idx_media_jobs_task ON media_jobs(task_id);

CREATE TABLE IF NOT EXISTS media_generation_history (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES video_projects(id) ON DELETE CASCADE,
  media_job_id UUID REFERENCES media_jobs(id) ON DELETE SET NULL,
  media_asset_id UUID REFERENCES media_assets(id) ON DELETE SET NULL,
  operation TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  origin TEXT NOT NULL,
  status TEXT NOT NULL,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_code TEXT,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_media_gen_history_project ON media_generation_history(project_id, created_at DESC);
