export const SQLITE_PHASE9_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS security_emergency_state (
  id TEXT PRIMARY KEY,
  active INTEGER NOT NULL DEFAULT 0,
  activated_at TEXT,
  activated_by TEXT,
  reason TEXT,
  in_progress_policy TEXT NOT NULL DEFAULT 'checkpoint_and_pause',
  blocks_json TEXT NOT NULL DEFAULT '{"newUploads":true,"newCredentialChanges":true,"newSkillExecutions":true,"newExternalIntegrations":true,"newWorkerDispatches":true}',
  paused_autopilot_channels INTEGER NOT NULL DEFAULT 0,
  recovered_at TEXT,
  recovered_by TEXT,
  recovery_note TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS security_network_policies (
  id TEXT PRIMARY KEY,
  ip_blocklist_json TEXT NOT NULL DEFAULT '[]',
  ip_allowlist_json TEXT NOT NULL DEFAULT '[]',
  blocked_methods_json TEXT NOT NULL DEFAULT '["TRACE","TRACK","CONNECT"]',
  suspicious_threshold_per_min INTEGER NOT NULL DEFAULT 60,
  high_risk_limits_json TEXT NOT NULL DEFAULT '{"oauthPerWindow":30,"vaultPerWindow":40,"skillsPerWindow":30,"mediaUploadPerWindow":60,"publishingPerWindow":60,"dataDeletionPerWindow":10,"securityPerWindow":60}',
  request_timeout_ms INTEGER NOT NULL DEFAULT 30000,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS credential_access_audit (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL,
  requesting_service TEXT NOT NULL,
  access_purpose TEXT NOT NULL,
  authorization_decision TEXT NOT NULL,
  result TEXT NOT NULL,
  correlation_id TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cred_access_audit_user_created
  ON credential_access_audit (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS security_threat_alerts (
  id TEXT PRIMARY KEY,
  rule_id TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  severity TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  occurrence_count INTEGER NOT NULL DEFAULT 1,
  actor TEXT,
  target_resource TEXT,
  evidence_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'open',
  detected_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;
