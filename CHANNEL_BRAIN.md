# CHANNEL_BRAIN.md — Channel Intelligence & Persistent Memory Design

**Status:** Phase 3 Implemented (verified via API + persistent SQLite restart integration tests; PostgreSQL migration `004` included). Autonomous research/script generation remains Phase 4.

## 1. Channel Profile & Source Labeling
Every channel profile separates strategy preferences from authoritative YouTube identity and carries an explicit `profileSource` indicator:
- `verified_youtube`: Only assigned server-side when Google OAuth + `channels.list?mine=true` confirms a live `channelId` (`connectionStatus === 'CONNECTED'`). Spoofing `verified_youtube` during manual profile creation is rejected/overridden to `manual_profile`.
- `manual_profile`: Manually configured channel strategy and branding without live YouTube OAuth verification.
- `dev_fixture`: Local development fixture profile, never treated as an authorized YouTube channel.

Configurable fields include `niche`, `mainTopics`, `subtopics`, `targetAudience`, `audienceLevel`, `language`, `secondaryLanguages`, `videoFormats` (`16:9`, `9:16`), `preferredDurationSec`, `narrationStyle`, `storytellingStructure`, `voicePreference`, `visualStyle`, `branding` (`tagline`, `colorPalette`, `watermarkText`), `publishingFrequency`, `preferredTimes`, `contentRestrictions`, and `topicsToAvoid`.

## 2. Persistent Channel Memory (`channel_memory`)
Supported categories (10):
- `channel_identity`, `content_preferences`, `audience_preferences`, `previous_topics`, `approved_content`, `rejected_content`, `published_video_history`, `user_corrections`, `production_preferences`, `content_strategy_decisions`.

Each memory entry tracks:
- `id`, `channelId`, `category`, `content` (JSON object redacted via `redactSensitiveData`), `source`, `confidence` (`0.0–1.0`), `confirmationStatus` (`confirmed`, `ai_assumed`, `inferred`, `unverified`), `relatedProjectId`, `relatedVideoId`, `correctionHistory[]` (`correctedAt`, `previousContent`, `previousConfirmationStatus`, `reason`), `createdAt`, `updatedAt`.
- Owner endpoints support filtering, creation, audit-logged correction (preserving prior states in `correctionHistory`), and deletion.

## 3. Deterministic Topic Normalization & Duplicate Detection
- `normalizeTopic` (`packages/api/src/brain/topicSimilarity.ts`) applies Unicode `NFKC` normalization, lowercasing, stopword removal, and punctuation stripping while preserving Unicode letters (`\p{L}`), **combining marks (`\p{M}`, essential for Hindi/Devanagari matras & halant)**, and digits (`\p{N}`).
- `analyzeTopicSimilarity` compares candidate topics against both `content_ideas` (`topic_history`) and relevant `channel_memory` entries (`previous_topics`, `approved_content`, `published_video_history`, `rejected_content`) using Jaccard token overlap + character trigram similarity.
- **Honesty Disclosure:** Currently uses `comparisonMethod: 'deterministic_lexical_similarity'`. The `SemanticEmbeddingAdapter` interface reports `semanticAdapterStatus: 'NOT_CONFIGURED'` until a zero-cost embedding adapter is configured.
- Recording a near-duplicate fails (`409 DUPLICATE_TOPIC_DETECTED`) unless the owner sets `overrideDuplicate: true` with an explicit `overrideReason` (`>= 3` chars), which is recorded alongside an AutoTube Shield `TOPIC_DUPLICATE_OVERRIDDEN` audit event.
- Approving, rejecting, or publishing a topic via `/api/v1/brain/:channelId/topics` automatically synchronizes a `confirmed` entry into `channel_memory`.
