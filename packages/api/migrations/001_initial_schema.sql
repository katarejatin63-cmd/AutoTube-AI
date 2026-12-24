-- AutoTube AI Initial PostgreSQL Schema (Migration 001)
-- Compatible with PostgreSQL 15+ (Supabase Free / Neon Free)

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT,
  password_hash TEXT NOT NULL,
  auth_provider TEXT NOT NULL DEFAULT 'local_owner',
  preferences_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  user_agent TEXT,
  ip_address TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS youtube_channels (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT UNIQUE,
  channel_name TEXT NOT NULL,
  channel_url TEXT,
  niche TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'English',
  configuration_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  connection_status TEXT NOT NULL DEFAULT 'disconnected',
  oauth_tokens_encrypted TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_youtube_channels_user_id ON youtube_channels(user_id);

CREATE TABLE IF NOT EXISTS automation_settings (
  id UUID PRIMARY KEY,
  channel_id UUID NOT NULL UNIQUE REFERENCES youtube_channels(id) ON DELETE CASCADE,
  publishing_mode TEXT NOT NULL DEFAULT 'approval',
  frequency_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  limits_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  preferences_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  active BOOLEAN NOT NULL DEFAULT FALSE,
  paused_reason TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS channel_memory (
  id UUID PRIMARY KEY,
  channel_id UUID NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  memory_type TEXT NOT NULL,
  content_json JSONB NOT NULL,
  source TEXT NOT NULL,
  confidence DOUBLE PRECISION NOT NULL DEFAULT 0.5,
  confirmation_status TEXT NOT NULL DEFAULT 'unverified',
  correction_history_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_channel_memory_channel_id ON channel_memory(channel_id);

CREATE TABLE IF NOT EXISTS ai_skills (
  id UUID PRIMARY KEY,
  skill_name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  repository_url TEXT NOT NULL,
  commit_hash TEXT NOT NULL,
  version TEXT NOT NULL,
  license TEXT NOT NULL,
  execution_mode TEXT NOT NULL DEFAULT 'declarative_only',
  permissions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  input_schema_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  output_schema_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  security_status TEXT NOT NULL DEFAULT 'unverified',
  verification_status TEXT NOT NULL DEFAULT 'NOT STARTED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS content_ideas (
  id UUID PRIMARY KEY,
  channel_id UUID NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  topic TEXT NOT NULL,
  research_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  relevance_score DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'candidate',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_content_ideas_channel_id ON content_ideas(channel_id);

CREATE TABLE IF NOT EXISTS video_projects (
  id UUID PRIMARY KEY,
  channel_id UUID NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  idea_id UUID REFERENCES content_ideas(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  script_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  storyboard_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  format TEXT NOT NULL DEFAULT '16:9',
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_video_projects_channel_id ON video_projects(channel_id);

CREATE TABLE IF NOT EXISTS video_assets (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES video_projects(id) ON DELETE CASCADE,
  scene_id TEXT NOT NULL,
  asset_type TEXT NOT NULL,
  source TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  license TEXT NOT NULL,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_video_assets_project_id ON video_assets(project_id);

CREATE TABLE IF NOT EXISTS tasks (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id UUID REFERENCES youtube_channels(id) ON DELETE SET NULL,
  project_id UUID REFERENCES video_projects(id) ON DELETE SET NULL,
  objective TEXT NOT NULL,
  trigger_source TEXT NOT NULL,
  state TEXT NOT NULL,
  input_refs_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  skill_refs_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  resource_reqs_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  permission_state TEXT NOT NULL DEFAULT 'authorized_owner',
  idempotency_key TEXT NOT NULL UNIQUE,
  deadline_at TIMESTAMPTZ,
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3,
  expected_outputs_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  verification_method TEXT NOT NULL DEFAULT 'worker_evidence',
  result_evidence_json JSONB,
  error_info TEXT,
  cancelled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tasks_user_state ON tasks(user_id, state);
CREATE INDEX IF NOT EXISTS idx_tasks_channel_id ON tasks(channel_id);

CREATE TABLE IF NOT EXISTS worker_heartbeats (
  worker_id TEXT PRIMARY KEY,
  environment TEXT NOT NULL,
  ffmpeg_version TEXT,
  capabilities_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'online',
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS render_jobs (
  id UUID PRIMARY KEY,
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  project_id UUID REFERENCES video_projects(id) ON DELETE SET NULL,
  worker_id TEXT REFERENCES worker_heartbeats(worker_id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  lease_expires_at TIMESTAMPTZ,
  progress INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  output_path TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_render_jobs_task_id ON render_jobs(task_id);

CREATE TABLE IF NOT EXISTS publishing_schedules (
  id UUID PRIMARY KEY,
  channel_id UUID NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES video_projects(id) ON DELETE CASCADE,
  scheduled_at TIMESTAMPTZ NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  publishing_status TEXT NOT NULL DEFAULT 'scheduled',
  youtube_video_id TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_publishing_schedules_channel ON publishing_schedules(channel_id, scheduled_at);

CREATE TABLE IF NOT EXISTS analytics (
  id UUID PRIMARY KEY,
  channel_id UUID NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  video_id TEXT NOT NULL,
  metric TEXT NOT NULL,
  value DOUBLE PRECISION NOT NULL,
  date_range_start DATE,
  date_range_end DATE,
  source TEXT NOT NULL DEFAULT 'youtube_analytics_api',
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_analytics_channel_video ON analytics(channel_id, video_id);

CREATE TABLE IF NOT EXISTS security_events (
  id UUID PRIMARY KEY,
  event_type TEXT NOT NULL,
  severity TEXT NOT NULL,
  source TEXT NOT NULL,
  ip_address TEXT,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_security_events_timestamp ON security_events(timestamp DESC);

CREATE TABLE IF NOT EXISTS job_events (
  id UUID PRIMARY KEY,
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  event TEXT NOT NULL,
  verification_evidence_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_job_events_task_id ON job_events(task_id, timestamp);
