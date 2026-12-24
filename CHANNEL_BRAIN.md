# CHANNEL_BRAIN.md — Channel Intelligence & Persistent Memory Design

**Status:** Phase 1 stores deterministic Channel Configuration (`youtube_channels` + `automation_settings`). Persistent memory (`channel_memory`), semantic duplicate topic filtering, and feedback learning activate in Phase 3 & Phase 8.

## Channel Configuration Fields (Phase 1 Active)
- Identity: `channel_name`, `channel_url`, `channel_id` (verified in Phase 2 OAuth), `connection_status`.
- Strategy: `niche`, `subtopics`, `target_audience`, `audience_level`, `language`, `secondary_languages`.
- Production Profile: `video_formats` (`16:9`, `9:16`), `preferred_duration_sec`, `narration_style`, `voice_preference`, `visual_style`, `branding`, `intro_outro`.
- Guardrails: `publishing_frequency`, `preferred_times`, `content_restrictions`, `topics_to_avoid`.

## Memory Provenance Model (Schema Active, Population Phase 3+)
Every memory row tracks `source`, `confidence` (`0.0–1.0`), `confirmation_status` (`confirmed`, `ai_suggested`, `inferred`, `unverified`), `correction_history_json`, and `updated_at` so the owner can inspect, edit, or delete memory.
