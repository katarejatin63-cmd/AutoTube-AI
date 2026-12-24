# DATABASE_SCHEMA.md — Persistent Data Model

**Production Target:** PostgreSQL 15+ (Supabase Free / Neon Free). SQLite is strictly prohibited outside explicit `NODE_ENV=development` or `NODE_ENV=test`.

## Migrations
1. `001_initial_schema.sql` — Core 16 normalized tables + `schema_migrations`.
2. `002_worker_leases_and_storage.sql` — Worker task lease/timeout columns (`leased_by_worker_id`, `lease_expires_at`, `heartbeat_at`, `timeout_sec`), `storage_objects`, and `worker_dispatch_runs`.
3. `003_youtube_oauth.sql` — Google OAuth 2.0 & YouTube channel identity extensions:
   - `youtube_channels` updates: default `connection_status = 'DISCONNECTED'`, `oauth_provider`, `verified_channel_title`, `verified_channel_handle`, `verified_channel_thumbnail_url`, `verified_subscriber_count`, `granted_scopes_json`, `access_token_expires_at`, `refresh_token_status` (`missing | valid | expired | revoked`), `last_verified_at`, `revoked_at`, `oauth_error_message`.
   - `oauth_states`: `id`, `state_hash` (SHA-256 single-use token), `user_id`, `channel_profile_id`, `requested_scopes_json`, `expires_at`, `consumed_at`, `created_at`.
   - `api_quota_usage`: `id`, `provider` (`youtube_data_api_v3`), `operation` (`channels.list`), `units`, `channel_profile_id`, `http_status`, `recorded_at`.
