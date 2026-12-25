-- AutoTube AI Migration 007: Phase 6 Cloud FFmpeg Video Render Jobs & QA Verification

CREATE TABLE IF NOT EXISTS video_render_jobs (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES video_projects(id) ON DELETE CASCADE,
  task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL CHECK (state IN ('QUEUED', 'PLANNED', 'PROCESSING', 'VALIDATING', 'READY', 'FAILED', 'BLOCKED', 'CANCELLED')),
  profile TEXT NOT NULL CHECK (profile IN ('eco', 'standard')),
  format TEXT NOT NULL CHECK (format IN ('landscape', 'vertical')),
  output_origin TEXT NOT NULL,
  manifest_json JSONB NOT NULL,
  input_asset_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  worker_id TEXT,
  lease_expires_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  render_duration_ms INTEGER,
  output_asset_id UUID REFERENCES media_assets(id) ON DELETE SET NULL,
  output_storage_object_id UUID REFERENCES storage_objects(id) ON DELETE SET NULL,
  output_object_key TEXT,
  output_checksum_sha256 TEXT,
  preview_asset_id UUID REFERENCES media_assets(id) ON DELETE SET NULL,
  thumbnail_asset_id UUID REFERENCES media_assets(id) ON DELETE SET NULL,
  subtitle_sidecar_asset_id UUID REFERENCES media_assets(id) ON DELETE SET NULL,
  ffprobe_report_json JSONB,
  resource_usage_json JSONB,
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 2,
  error_code TEXT,
  error_message TEXT,
  state_history_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_remote_cloud_verified BOOLEAN NOT NULL DEFAULT FALSE,
  stage_label TEXT NOT NULL DEFAULT 'Queued',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_video_render_jobs_project ON video_render_jobs(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_video_render_jobs_state_lease ON video_render_jobs(state, lease_expires_at);
CREATE INDEX IF NOT EXISTS idx_video_render_jobs_user ON video_render_jobs(user_id, created_at DESC);
