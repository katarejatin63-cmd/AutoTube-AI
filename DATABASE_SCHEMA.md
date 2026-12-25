# DATABASE_SCHEMA.md — Persistent Data Model

**Production Target:** PostgreSQL 15+ (Supabase Free / Neon Free). SQLite is strictly prohibited outside explicit `NODE_ENV=development` or `NODE_ENV=test`.

## Migrations
1. `001_initial_schema.sql` — Core 16 normalized tables + `schema_migrations`.
2. `002_worker_leases_and_storage.sql` — Worker task lease/timeout columns (`leased_by_worker_id`, `lease_expires_at`, `heartbeat_at`, `timeout_sec`), `storage_objects`, and `worker_dispatch_runs`.
3. `003_youtube_oauth.sql` — Google OAuth 2.0 & YouTube channel identity extensions:
   - `youtube_channels` updates: default `connection_status = 'DISCONNECTED'`, `oauth_provider`, verified channel identity columns, `granted_scopes_json`, `access_token_expires_at`, `refresh_token_status`, `last_verified_at`, `revoked_at`, `oauth_error_message`.
   - `oauth_states` and `api_quota_usage`.
4. `004_channel_brain_and_skills.sql` — Channel Brain & GitHub AI Skills registry extensions:
   - `youtube_channels`: adds `profile_source` (`verified_youtube | manual_profile | dev_fixture`).
   - `channel_memory`: adds `related_project_id`, `related_video_id`, and composite index `idx_channel_memory_channel_category`.
   - `content_ideas`: adds `normalized_topic`, `duplicate_override`, `override_reason`, and `idx_content_ideas_channel_norm`.
   - `ai_skills`: adds `category`, `manifest_json`, `dependencies_json`, `inspection_report_json`, `active`, `last_verified_at`, `change_history_json`, and `idx_ai_skills_repo_url`.
   - `skill_executions`: `id`, `skill_id` (`REFERENCES ai_skills(id) ON DELETE CASCADE`), `channel_id` (`REFERENCES youtube_channels(id) ON DELETE SET NULL`), `provider_id`, `status` (`completed | not_configured | provider_unavailable | blocked`), `input_payload_json`, `output_payload_json`, `error_message`, `executed_at`, plus `idx_skill_executions_skill`.
