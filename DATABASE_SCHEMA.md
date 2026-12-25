# DATABASE_SCHEMA.md — Persistent Data Model

**Production Target:** PostgreSQL 15+ (Supabase Free / Neon Free). SQLite is strictly prohibited outside explicit `NODE_ENV=development` or `NODE_ENV=test`.

## Migrations
1. `001_initial_schema.sql` — Core 16 normalized tables + `schema_migrations`.
2. `002_worker_leases_and_storage.sql` — Worker leases, `storage_objects`, `worker_dispatch_runs`.
3. `003_youtube_oauth.sql` — Verified YouTube identity columns, `oauth_states`, `api_quota_usage`.
4. `004_channel_brain_and_skills.sql` — `profile_source`, memory provenance links, topic dedup columns, expanded `ai_skills` registry, `skill_executions`.
5. `005_ai_gateway_research_scripts.sql` — `ai_provider_state`, `ai_provider_usage`, `research_sessions`, `research_sources`, `content_candidates`, `script_versions`, `storyboards`, `claim_verifications` (Phase 4.1 normalizes legacy statuses on read to `SOURCE_OVERLAP_FOUND`, `NUMERIC_CONFLICT_DETECTED`, `SOURCE_CONFLICT`, `INSUFFICIENT_EVIDENCE`, `MANUALLY_CONFIRMED`, protected `INDEPENDENTLY_VERIFIED`), `generation_history`.
6. `006_media_production_infrastructure.sql` — Phase 5A tables (mirrored identically in `SqliteDevRepository`):
   - `media_assets`: ownership (`user_id`, `channel_id`, `project_id`), script/storyboard/scene links, `media_type` (`audio | visual | subtitle`), `asset_role`, `storage_provider`, `object_key` (`UNIQUE`), `storage_object_id`, verified `mime_type`, `file_extension`, `size_bytes`, `checksum_sha256`, `origin` (`AI_GENERATED | OWNER_UPLOADED | ORIGINAL_FIXTURE | EXTERNAL_LICENSED | UNAVAILABLE`), `provider_id`, `source_url`, `license`, `retrieved_at`, audio fields (`language`, `voice_identity`, `duration_ms`, `sample_rate_hz`, `channels`, `normalization_meta_json`), image fields (`width`, `height`), subtitle fields (`subtitle_format`, `encoding`, `cue_count`), `validation_status`, `validation_report_json`, `status`, redacted `metadata_json`, `expires_at`, `deleted_at`.
   - `media_jobs`: `UNIQUE (idempotency_key)`, `task_id`, `job_type` (`voice | visual | subtitle`), `state` (`QUEUED | PLANNED | PROCESSING | VALIDATING | READY | FAILED | BLOCKED | CANCELLED`), `provider_id`, `requested_format`, `requested_language`, `input_payload_json`, `output_asset_id`, `retry_count`, `max_retries`, `lease_owner`, `lease_expires_at`, `timeout_sec`, `error_code`, `error_message`, `verification_report_json`, `state_history_json`.
   - `media_generation_history`: audit trail of uploads, fixture generation, subtitle preparation, blocked provider attempts, and worker errors.
