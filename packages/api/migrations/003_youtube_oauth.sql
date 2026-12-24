-- AutoTube AI Migration 003: Google OAuth 2.0, YouTube Channel Identity & Quota Tracking

ALTER TABLE youtube_channels ALTER COLUMN connection_status SET DEFAULT 'DISCONNECTED';
UPDATE youtube_channels SET connection_status = 'DISCONNECTED' WHERE connection_status = 'disconnected';

ALTER TABLE youtube_channels ADD COLUMN IF NOT EXISTS oauth_provider TEXT NOT NULL DEFAULT 'google';
ALTER TABLE youtube_channels ADD COLUMN IF NOT EXISTS verified_channel_title TEXT;
ALTER TABLE youtube_channels ADD COLUMN IF NOT EXISTS verified_channel_handle TEXT;
ALTER TABLE youtube_channels ADD COLUMN IF NOT EXISTS verified_channel_thumbnail_url TEXT;
ALTER TABLE youtube_channels ADD COLUMN IF NOT EXISTS verified_subscriber_count BIGINT;
ALTER TABLE youtube_channels ADD COLUMN IF NOT EXISTS granted_scopes_json JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE youtube_channels ADD COLUMN IF NOT EXISTS access_token_expires_at TIMESTAMPTZ;
ALTER TABLE youtube_channels ADD COLUMN IF NOT EXISTS refresh_token_status TEXT NOT NULL DEFAULT 'missing';
ALTER TABLE youtube_channels ADD COLUMN IF NOT EXISTS last_verified_at TIMESTAMPTZ;
ALTER TABLE youtube_channels ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ;
ALTER TABLE youtube_channels ADD COLUMN IF NOT EXISTS oauth_error_message TEXT;

CREATE TABLE IF NOT EXISTS oauth_states (
  id UUID PRIMARY KEY,
  state_hash TEXT NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_profile_id UUID NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  requested_scopes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_oauth_states_expires ON oauth_states(expires_at);

CREATE TABLE IF NOT EXISTS api_quota_usage (
  id UUID PRIMARY KEY,
  provider TEXT NOT NULL,
  operation TEXT NOT NULL,
  units INTEGER NOT NULL,
  channel_profile_id UUID REFERENCES youtube_channels(id) ON DELETE SET NULL,
  http_status INTEGER,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_api_quota_usage_recorded ON api_quota_usage(provider, recorded_at DESC);
