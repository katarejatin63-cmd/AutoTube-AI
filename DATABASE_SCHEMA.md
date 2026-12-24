# DATABASE_SCHEMA.md — Persistent Data Model

**Primary Target:** PostgreSQL 15+ (Supabase Free / Neon Free)
**Offline Test/Dev Target:** Node 24 built-in `node:sqlite` (mirrors logical tables/constraints for isolated testing)

## Entities & Relationships (Migration `001_initial_schema.sql`)

1. **`users`**: Single owner in V1 (SaaS-ready `id` FK on child resources). Stores `id`, `email`, `password_hash` (`scrypt`), `auth_provider`, `preferences_json`, `created_at`, `updated_at`.
2. **`sessions`**: Active owner sessions (`id`, `user_id`, `token_hash`, `user_agent`, `ip_address`, `expires_at`, `revoked_at`, `created_at`).
3. **`youtube_channels`**: `id`, `user_id`, `channel_id` (nullable until OAuth verified), `channel_name`, `channel_url`, `niche`, `subtopics_json`, `target_audience`, `audience_level`, `language`, `secondary_languages_json`, `video_formats_json`, `preferred_duration_sec`, `narration_style`, `voice_preference`, `visual_style`, `branding_json`, `intro_outro_json`, `publishing_frequency`, `preferred_times_json`, `content_restrictions_json`, `topics_to_avoid_json`, `connection_status`, `oauth_tokens_encrypted` (AES-256-GCM server-only), `created_at`, `updated_at`.
4. **`channel_memory`**: `id`, `channel_id`, `memory_type`, `content_json`, `source`, `confidence`, `confirmation_status`, `correction_history_json`, `created_at`, `updated_at`.
5. **`ai_skills`**: `id`, `skill_name`, `description`, `repository_url`, `commit_hash`, `version`, `license`, `execution_mode` (`declarative_only`), `permissions_json`, `input_schema_json`, `output_schema_json`, `security_status`, `verification_status`, `created_at`, `updated_at`.
6. **`content_ideas`**: `id`, `channel_id`, `topic`, `research_json`, `relevance_score`, `status`, `created_at`, `updated_at`.
7. **`video_projects`**: `id`, `channel_id`, `idea_id`, `title`, `script_json`, `storyboard_json`, `duration_sec`, `format`, `status`, `created_at`, `updated_at`.
8. **`video_assets`**: `id`, `project_id`, `scene_id`, `asset_type`, `source`, `storage_path`, `license`, `metadata_json`, `created_at`.
9. **`tasks`**: Persistent workflow orchestrator records (`id`, `channel_id`, `project_id`, `objective`, `trigger_source`, `state`, `input_refs_json`, `skill_refs_json`, `resource_reqs_json`, `permission_state`, `idempotency_key`, `deadline_at`, `retry_count`, `max_retries`, `expected_outputs_json`, `verification_method`, `result_evidence_json`, `error_info`, `cancelled_at`, `created_at`, `updated_at`).
10. **`render_jobs`**: `id`, `task_id`, `project_id`, `worker_id`, `status`, `lease_expires_at`, `progress`, `error`, `output_path`, `created_at`, `updated_at`.
11. **`worker_heartbeats`**: `worker_id`, `environment`, `capabilities_json`, `ffmpeg_version`, `status`, `last_seen_at`, `started_at`.
12. **`publishing_schedules`**: `id`, `channel_id`, `project_id`, `scheduled_at`, `timezone`, `publishing_status`, `youtube_video_id`, `idempotency_key`, `created_at`, `updated_at`.
13. **`automation_settings`**: `id`, `channel_id`, `publishing_mode` (`approval` default | `autopilot`), `frequency_json`, `limits_json`, `preferences_json`, `active`, `paused_reason`, `updated_at`.
14. **`analytics`**: `id`, `channel_id`, `video_id`, `metric`, `value`, `date_range_start`, `date_range_end`, `source`, `recorded_at`.
15. **`security_events`**: `id`, `event_type`, `severity`, `source`, `ip_address`, `details_json`, `timestamp`.
16. **`job_events`**: `id`, `task_id`, `event`, `verification_evidence_json`, `timestamp`.
