-- AutoTube AI Migration 008: Phase 7 YouTube Upload, Publication Scheduling & Autopilot Policies

ALTER TABLE automation_settings
  ADD COLUMN IF NOT EXISTS autopilot_policy_json JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS youtube_upload_jobs (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  verified_youtube_channel_id TEXT,
  project_id UUID NOT NULL REFERENCES video_projects(id) ON DELETE CASCADE,
  render_job_id UUID NOT NULL REFERENCES video_render_jobs(id) ON DELETE CASCADE,
  output_asset_id UUID NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  thumbnail_asset_id UUID REFERENCES media_assets(id) ON DELETE SET NULL,
  task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL CHECK (
    state IN (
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
    )
  ),
  publishing_mode TEXT NOT NULL CHECK (publishing_mode IN ('approval', 'autopilot')),
  metadata_json JSONB NOT NULL,
  metadata_revision INTEGER NOT NULL DEFAULT 1,
  approved_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  youtube_video_id TEXT,
  resumable_session_encrypted TEXT,
  bytes_uploaded BIGINT NOT NULL DEFAULT 0,
  total_bytes BIGINT NOT NULL DEFAULT 0,
  chunk_size_bytes INTEGER NOT NULL DEFAULT 1048576,
  privacy_status TEXT NOT NULL DEFAULT 'private',
  scheduled_publish_at TIMESTAMPTZ,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  verification_evidence_json JSONB,
  worker_id TEXT,
  lease_expires_at TIMESTAMPTZ,
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3,
  error_code TEXT,
  error_message TEXT,
  paused BOOLEAN NOT NULL DEFAULT FALSE,
  state_history_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_live_youtube_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_youtube_upload_jobs_user ON youtube_upload_jobs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_youtube_upload_jobs_state ON youtube_upload_jobs(state, lease_expires_at);
CREATE INDEX IF NOT EXISTS idx_youtube_upload_jobs_channel ON youtube_upload_jobs(channel_id, created_at DESC);

CREATE TABLE IF NOT EXISTS youtube_publication_schedules (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  upload_job_id UUID NOT NULL UNIQUE REFERENCES youtube_upload_jobs(id) ON DELETE CASCADE,
  verified_youtube_channel_id TEXT,
  youtube_video_id TEXT,
  scheduled_date TEXT NOT NULL,
  scheduled_time TEXT NOT NULL,
  timezone TEXT NOT NULL,
  scheduled_utc_at TIMESTAMPTZ NOT NULL,
  publication_state TEXT NOT NULL CHECK (
    publication_state IN ('pending_upload', 'scheduled_on_youtube', 'published', 'paused', 'failed', 'cancelled')
  ),
  retry_count INTEGER NOT NULL DEFAULT 0,
  last_checked_at TIMESTAMPTZ,
  verification_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_yt_pub_schedules_channel ON youtube_publication_schedules(channel_id, scheduled_utc_at ASC);

CREATE TABLE IF NOT EXISTS youtube_upload_attempts (
  id UUID PRIMARY KEY,
  upload_job_id UUID NOT NULL REFERENCES youtube_upload_jobs(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL,
  worker_id TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  bytes_transferred BIGINT NOT NULL DEFAULT 0,
  total_bytes BIGINT NOT NULL DEFAULT 0,
  http_status INTEGER,
  status TEXT NOT NULL CHECK (status IN ('running', 'interrupted', 'completed', 'failed')),
  error_code TEXT,
  error_message TEXT
);
CREATE INDEX IF NOT EXISTS idx_yt_upload_attempts_job ON youtube_upload_attempts(upload_job_id, attempt_number DESC);

CREATE TABLE IF NOT EXISTS youtube_upload_events (
  id UUID PRIMARY KEY,
  upload_job_id UUID NOT NULL REFERENCES youtube_upload_jobs(id) ON DELETE CASCADE,
  from_state TEXT,
  to_state TEXT NOT NULL,
  actor TEXT NOT NULL,
  note TEXT,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_yt_upload_events_job ON youtube_upload_events(upload_job_id, created_at ASC);
