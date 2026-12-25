# DATABASE_SCHEMA.md — Persistent Data Model

**Production Target:** PostgreSQL 15+ (Supabase Free / Neon Free). SQLite is strictly prohibited outside explicit `NODE_ENV=development` or `NODE_ENV=test`.

## Migrations
1. `001_initial_schema.sql` — Core 16 normalized tables + `schema_migrations`.
2. `002_worker_leases_and_storage.sql` — Worker leases, `storage_objects`, `worker_dispatch_runs`.
3. `003_youtube_oauth.sql` — Verified YouTube identity columns, `oauth_states`, `api_quota_usage`.
4. `004_channel_brain_and_skills.sql` — `profile_source`, memory provenance links, topic dedup columns, expanded `ai_skills` registry, `skill_executions`.
5. `005_ai_gateway_research_scripts.sql` — `ai_provider_state`, `ai_provider_usage`, `research_sessions`, `research_sources`, `content_candidates`, `script_versions`, `storyboards`, `claim_verifications`, `generation_history`.
6. `006_media_production_infrastructure.sql` — `media_assets`, `media_jobs`, `media_generation_history`.
7. `007_video_render_jobs.sql` — Phase 6 cloud render queue & QA records (mirrored identically in `SqliteDevRepository`, preserving `001` placeholder `render_jobs` untouched):
   - `video_render_jobs`: `id`, `user_id`, `channel_id`, `project_id`, `task_id`, `UNIQUE (idempotency_key)`, `state` (`QUEUED | PLANNED | PROCESSING | VALIDATING | READY | FAILED | BLOCKED | CANCELLED`), `profile` (`eco | standard`), `format` (`landscape | vertical`), `output_origin`, `manifest_json`, `input_asset_ids_json`, `worker_id`, `lease_expires_at`, `started_at`, `completed_at`, `render_duration_ms`, `output_asset_id`, `output_storage_object_id`, `output_object_key`, `output_checksum_sha256`, `preview_asset_id`, `thumbnail_asset_id`, `subtitle_sidecar_asset_id`, `ffprobe_report_json`, `resource_usage_json`, `retry_count`, `max_retries`, `error_code`, `error_message`, `state_history_json`, `is_remote_cloud_verified`, `stage_label`, `created_at`, `updated_at`.
