# DATABASE_SCHEMA.md — Persistent Data Model

**Production Target:** PostgreSQL 15+ (Supabase Free / Neon Free). SQLite is strictly prohibited outside explicit `NODE_ENV=development` or `NODE_ENV=test`.

## Migrations
1. `001_initial_schema.sql` — Core 16 normalized tables (`users`, `sessions`, `youtube_channels`, `automation_settings`, `channel_memory`, `ai_skills`, `content_ideas`, `video_projects`, `video_assets`, `tasks`, `render_jobs`, `worker_heartbeats`, `publishing_schedules`, `analytics`, `security_events`, `job_events`) + `schema_migrations`.
2. `002_worker_leases_and_storage.sql` — Adds task lease/recovery columns and zero-cost tracking tables:
   - `tasks`: `leased_by_worker_id TEXT`, `lease_expires_at TIMESTAMPTZ`, `heartbeat_at TIMESTAMPTZ`, `timeout_sec INTEGER DEFAULT 1800`, index `idx_tasks_running_lease(state, lease_expires_at)`.
   - `storage_objects`: `id`, `task_id`, `project_id`, `category` (`temp_asset` | `rendered_video` | `video_preview` | `thumbnail`), `provider`, `object_key`, `size_bytes`, `mime_type`, `checksum_sha256`, `expires_at`, `deleted_at`, `created_at`.
   - `worker_dispatch_runs`: `id`, `dispatched_at`, `trigger_source`, `task_id`, `status`, `details_json` (enforces `MAX_DAILY_WORKER_RUNS` and `MAX_MONTHLY_WORKER_RUNS`).
