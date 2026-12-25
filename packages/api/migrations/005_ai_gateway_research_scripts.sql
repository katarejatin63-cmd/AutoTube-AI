-- AutoTube AI Migration 005: AI Inference Gateway, Research Engine, Content Planner, Scripts, Storyboards & Claim Verification

CREATE TABLE IF NOT EXISTS ai_provider_state (
  provider_id TEXT PRIMARY KEY,
  blocked BOOLEAN NOT NULL DEFAULT FALSE,
  blocked_reason TEXT,
  consecutive_errors INTEGER NOT NULL DEFAULT 0,
  last_error_code TEXT,
  last_error_at TIMESTAMPTZ,
  last_success_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_provider_usage (
  id UUID PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  channel_id UUID REFERENCES youtube_channels(id) ON DELETE SET NULL,
  task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
  provider_id TEXT NOT NULL,
  model_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  status TEXT NOT NULL,
  error_code TEXT,
  http_status INTEGER,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  is_fixture BOOLEAN NOT NULL DEFAULT FALSE,
  blocked_provider BOOLEAN NOT NULL DEFAULT FALSE,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_provider_usage_recorded ON ai_provider_usage(recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_provider_usage_provider ON ai_provider_usage(provider_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS research_sessions (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
  topic TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'sources_collected',
  summary TEXT NOT NULL DEFAULT '',
  conflicts_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  facts_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  interpretations_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  limitations_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  provider_id TEXT,
  model_id TEXT,
  is_fixture BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_research_sessions_channel ON research_sessions(channel_id, created_at DESC);

CREATE TABLE IF NOT EXISTS research_sources (
  id UUID PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES research_sessions(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL,
  url TEXT,
  title TEXT NOT NULL,
  published_at TEXT,
  retrieved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  content_excerpt TEXT NOT NULL DEFAULT '',
  content_sha256 TEXT,
  access_status TEXT NOT NULL,
  access_note TEXT,
  outdated_flag BOOLEAN NOT NULL DEFAULT FALSE,
  claims_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_untrusted_data BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_research_sources_session ON research_sources(session_id);

CREATE TABLE IF NOT EXISTS content_candidates (
  id UUID PRIMARY KEY,
  channel_id UUID NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  research_session_id UUID REFERENCES research_sessions(id) ON DELETE SET NULL,
  idea_id UUID REFERENCES content_ideas(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  main_angle TEXT NOT NULL,
  viewer_benefit TEXT NOT NULL,
  intended_audience TEXT NOT NULL,
  research_requirements_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  supporting_references_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  estimated_complexity TEXT NOT NULL DEFAULT 'medium',
  recommended_duration_sec INTEGER NOT NULL DEFAULT 480,
  duplicate_check_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  confidence DOUBLE PRECISION NOT NULL DEFAULT 0.5,
  selection_explanation TEXT NOT NULL,
  ranking_score DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'candidate',
  provider_id TEXT,
  model_id TEXT,
  is_fixture BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_content_candidates_channel ON content_candidates(channel_id, status, ranking_score DESC);

CREATE TABLE IF NOT EXISTS script_versions (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES video_projects(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  language TEXT NOT NULL DEFAULT 'English',
  title TEXT NOT NULL,
  hook TEXT NOT NULL DEFAULT '',
  sections_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  full_text TEXT NOT NULL DEFAULT '',
  word_count INTEGER NOT NULL DEFAULT 0,
  estimated_duration_sec INTEGER NOT NULL DEFAULT 0,
  provider_id TEXT,
  model_id TEXT,
  skill_id UUID REFERENCES ai_skills(id) ON DELETE SET NULL,
  is_fixture BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  approved_at TIMESTAMPTZ,
  UNIQUE (project_id, version_number)
);
CREATE INDEX IF NOT EXISTS idx_script_versions_project ON script_versions(project_id, version_number DESC);

CREATE TABLE IF NOT EXISTS storyboards (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES video_projects(id) ON DELETE CASCADE,
  script_version_id UUID NOT NULL REFERENCES script_versions(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  scenes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_estimated_duration_sec INTEGER NOT NULL DEFAULT 0,
  requested_duration_sec INTEGER NOT NULL DEFAULT 0,
  duration_variance_pct DOUBLE PRECISION NOT NULL DEFAULT 0,
  provider_id TEXT,
  model_id TEXT,
  is_fixture BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_storyboards_project ON storyboards(project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS claim_verifications (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES video_projects(id) ON DELETE CASCADE,
  script_version_id UUID NOT NULL REFERENCES script_versions(id) ON DELETE CASCADE,
  research_session_id UUID REFERENCES research_sessions(id) ON DELETE SET NULL,
  claim_text TEXT NOT NULL,
  supporting_source_id UUID REFERENCES research_sources(id) ON DELETE SET NULL,
  supporting_source_url TEXT,
  status TEXT NOT NULL DEFAULT 'missing_evidence',
  evidence_excerpt TEXT,
  verification_method TEXT NOT NULL DEFAULT 'deterministic_source_overlap',
  resolution_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_claim_verifications_script ON claim_verifications(script_version_id);

CREATE TABLE IF NOT EXISTS generation_history (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES youtube_channels(id) ON DELETE CASCADE,
  project_id UUID REFERENCES video_projects(id) ON DELETE SET NULL,
  task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
  operation TEXT NOT NULL,
  provider_id TEXT,
  model_id TEXT,
  skill_id UUID REFERENCES ai_skills(id) ON DELETE SET NULL,
  status TEXT NOT NULL,
  is_fixture BOOLEAN NOT NULL DEFAULT FALSE,
  input_summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  output_summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_code TEXT,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_generation_history_channel ON generation_history(channel_id, created_at DESC);
