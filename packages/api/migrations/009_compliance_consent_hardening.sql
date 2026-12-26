-- AutoTube AI Migration 009: Phase 7.1 YouTube API Compliance, Consent Records & Approval Integrity Hardening

ALTER TABLE youtube_upload_jobs
  ADD COLUMN IF NOT EXISTS approval_snapshot_hash TEXT,
  ADD COLUMN IF NOT EXISTS approval_token_hash TEXT,
  ADD COLUMN IF NOT EXISTS approval_token_used_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS user_consent_records (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id UUID REFERENCES youtube_channels(id) ON DELETE CASCADE,
  policy_version TEXT NOT NULL,
  youtube_tos_accepted BOOLEAN NOT NULL DEFAULT FALSE,
  google_privacy_accepted BOOLEAN NOT NULL DEFAULT FALSE,
  app_privacy_accepted BOOLEAN NOT NULL DEFAULT FALSE,
  data_scope_acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
  single_owner_personal_app_acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
  requested_scopes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  upload_permission_granted BOOLEAN NOT NULL DEFAULT FALSE,
  publishing_mode TEXT NOT NULL DEFAULT 'approval' CHECK (publishing_mode IN ('approval', 'autopilot')),
  default_visibility TEXT NOT NULL DEFAULT 'private' CHECK (default_visibility IN ('private', 'unlisted', 'public')),
  scheduled_publishing_acknowledged BOOLEAN NOT NULL DEFAULT TRUE,
  retention_days INTEGER NOT NULL DEFAULT 90,
  consent_history_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  consented_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_consent_user ON user_consent_records(user_id, channel_id, updated_at DESC);
