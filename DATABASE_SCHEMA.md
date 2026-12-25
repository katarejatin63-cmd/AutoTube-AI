# DATABASE_SCHEMA.md — Persistent Data Model

**Production Target:** PostgreSQL 15+ (Supabase Free / Neon Free). SQLite is strictly prohibited outside explicit `NODE_ENV=development` or `NODE_ENV=test`.

## Migrations
1. `001_initial_schema.sql` — Core 16 normalized tables + `schema_migrations`.
2. `002_worker_leases_and_storage.sql` — Worker leases, `storage_objects`, `worker_dispatch_runs`.
3. `003_youtube_oauth.sql` — Verified YouTube identity columns, `oauth_states`, `api_quota_usage`.
4. `004_channel_brain_and_skills.sql` — `profile_source`, memory provenance links, topic dedup columns, expanded `ai_skills` registry, `skill_executions`.
5. `005_ai_gateway_research_scripts.sql` — Phase 4 tables (mirrored in `SqliteDevRepository` alongside `video_projects`):
   - `ai_provider_state`: persistent provider health & HTTP `402` billing block flag.
   - `ai_provider_usage`: provider, model ID, operation, status, error code, HTTP status, token counts, duration, `is_fixture`, `blocked_provider`.
   - `research_sessions` & `research_sources`: session summaries/facts/interpretations/conflicts/limitations, source URLs, dates, SHA-256 excerpts, access status, outdated flag, `is_untrusted_data`.
   - `content_candidates`: angle, viewer benefit, research requirements, references, complexity, duration, duplicate check JSON, confidence, ranking score, status, linked `idea_id`, provider/model metadata.
   - `script_versions`: `UNIQUE (project_id, version_number)`, immutable approved snapshots, language, hook, `sections_json`, `full_text`, `word_count`, duration, provider/model/skill, `is_fixture`.
   - `storyboards`: validated `scenes_json`, total/requested duration, `duration_variance_pct`, provider/model.
   - `claim_verifications`: claim text, linked source ID/URL, status (`supported | conflicting | missing_evidence | uncertain | qualified | excluded`), evidence excerpt, `verification_method`, resolution note.
   - `generation_history`: complete audit trail of research, planner, script, storyboard, and manual edit operations.
