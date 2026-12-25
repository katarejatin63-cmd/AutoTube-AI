-- AutoTube AI Migration 004: Channel Brain Memory Provenance, Topic History & GitHub AI Skills Registry

ALTER TABLE youtube_channels
  ADD COLUMN IF NOT EXISTS profile_source TEXT NOT NULL DEFAULT 'manual_profile';

ALTER TABLE channel_memory
  ADD COLUMN IF NOT EXISTS related_project_id UUID REFERENCES video_projects(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS related_video_id TEXT;

ALTER TABLE content_ideas
  ADD COLUMN IF NOT EXISTS normalized_topic TEXT,
  ADD COLUMN IF NOT EXISTS duplicate_override BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS override_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_content_ideas_channel_status ON content_ideas(channel_id, status);

ALTER TABLE ai_skills
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'research',
  ADD COLUMN IF NOT EXISTS manifest_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS dependencies_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS inspection_report_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS last_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS change_history_json JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS skill_executions (
  id UUID PRIMARY KEY,
  skill_id UUID NOT NULL REFERENCES ai_skills(id) ON DELETE CASCADE,
  channel_id UUID REFERENCES youtube_channels(id) ON DELETE SET NULL,
  provider_id TEXT NOT NULL,
  status TEXT NOT NULL,
  input_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  output_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_skill_executions_skill ON skill_executions(skill_id, executed_at DESC);
