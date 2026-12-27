export const SQLITE_PHASE8_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS analytics_sync_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL UNIQUE,
  sync_mode TEXT NOT NULL,
  state TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  source_api TEXT NOT NULL,
  metrics_requested_json TEXT NOT NULL DEFAULT '[]',
  rows_synced INTEGER NOT NULL DEFAULT 0,
  quota_units_used INTEGER NOT NULL DEFAULT 0,
  error_code TEXT,
  error_message TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3,
  started_at TEXT,
  finished_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS channel_analytics_snapshots (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  source_api TEXT NOT NULL,
  views INTEGER,
  estimated_minutes_watched REAL,
  average_view_duration_sec REAL,
  subscribers_gained INTEGER,
  subscribers_lost INTEGER,
  likes INTEGER,
  comments INTEGER,
  shares INTEGER,
  impressions INTEGER,
  impression_ctr REAL,
  verification_status TEXT NOT NULL,
  data_freshness TEXT NOT NULL,
  raw_metadata_json TEXT NOT NULL DEFAULT '{}',
  retrieved_at TEXT NOT NULL,
  UNIQUE (channel_id, period_start, period_end, source_api)
);

CREATE TABLE IF NOT EXISTS video_analytics (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  youtube_video_id TEXT NOT NULL,
  title TEXT NOT NULL,
  published_at TEXT,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  source_api TEXT NOT NULL,
  views INTEGER,
  estimated_minutes_watched REAL,
  average_view_duration_sec REAL,
  audience_watch_ratio_avg REAL,
  impressions INTEGER,
  impression_ctr REAL,
  subscribers_gained INTEGER,
  likes INTEGER,
  comments INTEGER,
  shares INTEGER,
  topic_tag TEXT,
  language TEXT,
  format TEXT,
  verification_status TEXT NOT NULL,
  data_freshness TEXT NOT NULL,
  retention_curve_json TEXT NOT NULL DEFAULT '[]',
  retrieved_at TEXT NOT NULL,
  UNIQUE (channel_id, youtube_video_id, period_start, period_end, source_api)
);

CREATE TABLE IF NOT EXISTS analytics_metric_history (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  youtube_video_id TEXT NOT NULL DEFAULT '',
  metric_name TEXT NOT NULL,
  metric_value REAL,
  reporting_period_start TEXT NOT NULL,
  reporting_period_end TEXT NOT NULL,
  source_api TEXT NOT NULL,
  verification_status TEXT NOT NULL,
  data_freshness TEXT NOT NULL,
  retrieved_at TEXT NOT NULL,
  UNIQUE (channel_id, youtube_video_id, metric_name, reporting_period_start, reporting_period_end, source_api)
);

CREATE TABLE IF NOT EXISTS analytics_insights (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  insight_type TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  evidence_json TEXT NOT NULL DEFAULT '{}',
  sample_size INTEGER NOT NULL DEFAULT 0,
  confidence_label TEXT NOT NULL,
  is_deterministic INTEGER NOT NULL DEFAULT 1,
  suggested_topic TEXT,
  correlation_warning TEXT NOT NULL,
  confirmed_by_owner INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'proposed',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS analytics_reports (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  report_type TEXT NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  summary_json TEXT NOT NULL DEFAULT '{}',
  is_deterministic INTEGER NOT NULL DEFAULT 1,
  source_note TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS integration_credentials (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  integration_id TEXT NOT NULL,
  category TEXT NOT NULL,
  provider_name TEXT NOT NULL,
  secret_kind TEXT NOT NULL,
  masked_identifier TEXT NOT NULL,
  last_four TEXT,
  encrypted_payload TEXT NOT NULL,
  key_version TEXT NOT NULL DEFAULT 'v1',
  version_number INTEGER NOT NULL DEFAULT 1,
  expires_at TEXT,
  rotation_reminder_at TEXT,
  health_state TEXT NOT NULL DEFAULT 'CONFIGURED_UNVERIFIED',
  last_verified_at TEXT,
  last_successful_op_at TEXT,
  last_failure_at TEXT,
  last_error_category TEXT,
  last_error_message TEXT,
  quota_state TEXT NOT NULL DEFAULT 'unknown',
  pricing_classification TEXT NOT NULL,
  owner_authorized INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, integration_id)
);

CREATE TABLE IF NOT EXISTS integration_credential_history (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  integration_id TEXT NOT NULL,
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  key_version TEXT,
  masked_identifier TEXT,
  health_state TEXT,
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS provider_selection_policies (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  feature_key TEXT NOT NULL,
  primary_provider_id TEXT,
  backup_providers_json TEXT NOT NULL DEFAULT '[]',
  allowed_providers_json TEXT NOT NULL DEFAULT '[]',
  priority_order_json TEXT NOT NULL DEFAULT '[]',
  automatic_failover INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 2,
  quota_limit INTEGER,
  privacy_requirement TEXT NOT NULL DEFAULT 'zero_external_data',
  active_provider_id TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, feature_key)
);

CREATE TABLE IF NOT EXISTS provider_switch_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  feature_key TEXT NOT NULL,
  previous_provider_id TEXT,
  new_provider_id TEXT,
  reason TEXT NOT NULL,
  cost_classification TEXT NOT NULL,
  authorization_decision TEXT NOT NULL,
  result TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS integration_health_snapshots (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  integration_id TEXT NOT NULL,
  health_state TEXT NOT NULL,
  latency_ms INTEGER,
  error_category TEXT,
  quota_state TEXT NOT NULL DEFAULT 'unknown',
  checked_at TEXT NOT NULL
);
`;
