-- AutoTube AI Migration 002: Worker Leases, Retry Recovery & Artifact Storage Tracking

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS leased_by_worker_id TEXT;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS lease_expires_at TIMESTAMPTZ;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS heartbeat_at TIMESTAMPTZ;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS timeout_sec INTEGER NOT NULL DEFAULT 1800;

CREATE INDEX IF NOT EXISTS idx_tasks_running_lease ON tasks(state, lease_expires_at);

CREATE TABLE IF NOT EXISTS storage_objects (
  id UUID PRIMARY KEY,
  task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
  project_id UUID REFERENCES video_projects(id) ON DELETE SET NULL,
  category TEXT NOT NULL,
  provider TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  size_bytes BIGINT NOT NULL,
  mime_type TEXT NOT NULL,
  checksum_sha256 TEXT NOT NULL,
  expires_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_storage_objects_expiry ON storage_objects(deleted_at, expires_at);

CREATE TABLE IF NOT EXISTS worker_dispatch_runs (
  id UUID PRIMARY KEY,
  dispatched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  trigger_source TEXT NOT NULL,
  task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
  status TEXT NOT NULL,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_worker_dispatch_runs_at ON worker_dispatch_runs(dispatched_at DESC);
