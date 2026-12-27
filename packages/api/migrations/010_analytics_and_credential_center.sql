-- AutoTube AI Migration 010: Phase 8 Analytics Intelligence Engine, Credential Vault & Provider Selection

-- Part B: Analytics Intelligence Tables
CREATE TABLE IF NOT EXISTS analytics_sync_jobs (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL UNIQUE,
  sync_mode TEXT NOT NULL CHECK (sync_mode IN ('manual', 'scheduled', 'incremental')),
  state TEXT NOT NULL CHECK (state IN ('QUEUED', 'SYNCING', 'COMPLETED', 'PARTIAL', 'BLOCKED', 'FAILED')),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  source_api TEXT NOT NULL,
  metrics_requested_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  rows_synced INTEGER NOT NULL DEFAULT 0,
  quota_units_used INTEGER NOT NULL DEFAULT 0,
  error_code TEXT,
  error_message TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_analytics_sync_jobs_channel ON analytics_sync_jobs(channel_id, created_at DESC);

CREATE TABLE IF NOT EXISTS channel_analytics_snapshots (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  source_api TEXT NOT NULL,
  views BIGINT,
  estimated_minutes_watched DOUBLE PRECISION,
  average_view_duration_sec DOUBLE PRECISION,
  subscribers_gained INTEGER,
  subscribers_lost INTEGER,
  likes INTEGER,
  comments INTEGER,
  shares INTEGER,
  impressions BIGINT,
  impression_ctr DOUBLE PRECISION,
  verification_status TEXT NOT NULL,
  data_freshness TEXT NOT NULL,
  raw_metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  retrieved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (channel_id, period_start, period_end, source_api)
);
CREATE INDEX IF NOT EXISTS idx_channel_analytics_snapshots_ch ON channel_analytics_snapshots(channel_id, period_end DESC);

CREATE TABLE IF NOT EXISTS video_analytics (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  youtube_video_id TEXT NOT NULL,
  title TEXT NOT NULL,
  published_at TIMESTAMPTZ,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  source_api TEXT NOT NULL,
  views BIGINT,
  estimated_minutes_watched DOUBLE PRECISION,
  average_view_duration_sec DOUBLE PRECISION,
  audience_watch_ratio_avg DOUBLE PRECISION,
  impressions BIGINT,
  impression_ctr DOUBLE PRECISION,
  subscribers_gained INTEGER,
  likes INTEGER,
  comments INTEGER,
  shares INTEGER,
  topic_tag TEXT,
  language TEXT,
  format TEXT,
  verification_status TEXT NOT NULL,
  data_freshness TEXT NOT NULL,
  retention_curve_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  retrieved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (channel_id, youtube_video_id, period_start, period_end, source_api)
);
CREATE INDEX IF NOT EXISTS idx_video_analytics_ch ON video_analytics(channel_id, views DESC);

CREATE TABLE IF NOT EXISTS analytics_metric_history (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  youtube_video_id TEXT NOT NULL DEFAULT '',
  metric_name TEXT NOT NULL,
  metric_value DOUBLE PRECISION,
  reporting_period_start TEXT NOT NULL,
  reporting_period_end TEXT NOT NULL,
  source_api TEXT NOT NULL,
  verification_status TEXT NOT NULL,
  data_freshness TEXT NOT NULL,
  retrieved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (channel_id, youtube_video_id, metric_name, reporting_period_start, reporting_period_end, source_api)
);
CREATE INDEX IF NOT EXISTS idx_analytics_metric_hist_ch ON analytics_metric_history(channel_id, reporting_period_end DESC);

CREATE TABLE IF NOT EXISTS analytics_insights (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  insight_type TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  evidence_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  sample_size INTEGER NOT NULL DEFAULT 0,
  confidence_label TEXT NOT NULL CHECK (confidence_label IN ('insufficient_sample', 'low', 'moderate')),
  is_deterministic BOOLEAN NOT NULL DEFAULT TRUE,
  suggested_topic TEXT,
  correlation_warning TEXT NOT NULL,
  confirmed_by_owner BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'confirmed', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_analytics_insights_ch ON analytics_insights(channel_id, created_at DESC);

CREATE TABLE IF NOT EXISTS analytics_reports (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  report_type TEXT NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_deterministic BOOLEAN NOT NULL DEFAULT TRUE,
  source_note TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_analytics_reports_ch ON analytics_reports(channel_id, created_at DESC);

-- Part C: Credential Vault, Health Monitoring & Provider Selection Tables
CREATE TABLE IF NOT EXISTS integration_credentials (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  integration_id TEXT NOT NULL,
  category TEXT NOT NULL,
  provider_name TEXT NOT NULL,
  secret_kind TEXT NOT NULL,
  masked_identifier TEXT NOT NULL,
  last_four TEXT,
  encrypted_payload TEXT NOT NULL,
  key_version TEXT NOT NULL DEFAULT 'v1',
  version_number INTEGER NOT NULL DEFAULT 1,
  expires_at TIMESTAMPTZ,
  rotation_reminder_at TIMESTAMPTZ,
  health_state TEXT NOT NULL DEFAULT 'CONFIGURED_UNVERIFIED',
  last_verified_at TIMESTAMPTZ,
  last_successful_op_at TIMESTAMPTZ,
  last_failure_at TIMESTAMPTZ,
  last_error_category TEXT,
  last_error_message TEXT,
  quota_state TEXT NOT NULL DEFAULT 'unknown',
  pricing_classification TEXT NOT NULL,
  owner_authorized BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, integration_id)
);
CREATE INDEX IF NOT EXISTS idx_integration_creds_user ON integration_credentials(user_id, integration_id);

CREATE TABLE IF NOT EXISTS integration_credential_history (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  integration_id TEXT NOT NULL,
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  key_version TEXT,
  masked_identifier TEXT,
  health_state TEXT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_integration_cred_hist_user ON integration_credential_history(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS provider_selection_policies (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  feature_key TEXT NOT NULL,
  primary_provider_id TEXT,
  backup_providers_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  allowed_providers_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  priority_order_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  automatic_failover BOOLEAN NOT NULL DEFAULT FALSE,
  max_retries INTEGER NOT NULL DEFAULT 2,
  quota_limit INTEGER,
  privacy_requirement TEXT NOT NULL DEFAULT 'zero_external_data',
  active_provider_id TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, feature_key)
);

CREATE TABLE IF NOT EXISTS provider_switch_events (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  feature_key TEXT NOT NULL,
  previous_provider_id TEXT,
  new_provider_id TEXT,
  reason TEXT NOT NULL,
  cost_classification TEXT NOT NULL,
  authorization_decision TEXT NOT NULL,
  result TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_provider_switch_user ON provider_switch_events(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS integration_health_snapshots (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  integration_id TEXT NOT NULL,
  health_state TEXT NOT NULL,
  latency_ms INTEGER,
  error_category TEXT,
  quota_state TEXT NOT NULL DEFAULT 'unknown',
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
