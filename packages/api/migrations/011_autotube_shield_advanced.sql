-- Migration 011: Phase 9 AutoTube Shield Advanced Security, Emergency Mode & Auditing
-- Strictly additive; preserves all existing Phase 0-8 tables and security_events rows.

CREATE TABLE IF NOT EXISTS security_emergency_state (
  id TEXT PRIMARY KEY,
  active BOOLEAN NOT NULL DEFAULT FALSE,
  activated_at TIMESTAMPTZ,
  activated_by TEXT,
  reason TEXT,
  in_progress_policy TEXT NOT NULL DEFAULT 'checkpoint_and_pause',
  blocks_json JSONB NOT NULL DEFAULT '{"newUploads":true,"newCredentialChanges":true,"newSkillExecutions":true,"newExternalIntegrations":true,"newWorkerDispatches":true}'::jsonb,
  paused_autopilot_channels INTEGER NOT NULL DEFAULT 0,
  recovered_at TIMESTAMPTZ,
  recovered_by TEXT,
  recovery_note TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS security_network_policies (
  id TEXT PRIMARY KEY,
  ip_blocklist_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ip_allowlist_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  blocked_methods_json JSONB NOT NULL DEFAULT '["TRACE","TRACK","CONNECT"]'::jsonb,
  suspicious_threshold_per_min INTEGER NOT NULL DEFAULT 60,
  high_risk_limits_json JSONB NOT NULL DEFAULT '{"oauthPerWindow":30,"vaultPerWindow":40,"skillsPerWindow":30,"mediaUploadPerWindow":60,"publishingPerWindow":60,"dataDeletionPerWindow":10,"securityPerWindow":60}'::jsonb,
  request_timeout_ms INTEGER NOT NULL DEFAULT 30000,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS credential_access_audit (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL,
  requesting_service TEXT NOT NULL,
  access_purpose TEXT NOT NULL,
  authorization_decision TEXT NOT NULL,
  result TEXT NOT NULL,
  correlation_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cred_access_audit_user_created
  ON credential_access_audit (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS security_threat_alerts (
  id UUID PRIMARY KEY,
  rule_id TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  severity TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  occurrence_count INTEGER NOT NULL DEFAULT 1,
  actor TEXT,
  target_resource TEXT,
  evidence_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'open',
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
