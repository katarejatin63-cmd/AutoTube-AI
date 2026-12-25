# CHANNEL_BRAIN.md — Channel Intelligence & Persistent Memory Design

**Status:** Phase 3 Implemented + Phase 4 Integrated (AI Content Studio consumes ONLY `confirmationStatus === 'confirmed'` channel memories alongside Channel Brain profile and topic history; owner approvals/rejections sync back into `channel_memory`).

## 1. Channel Profile & Source Labeling
- `profileSource` distinguishes `verified_youtube` (OAuth-verified only), `manual_profile`, and `dev_fixture`.
- Editable preferences: `niche`, `mainTopics`, `subtopics`, `targetAudience`, `audienceLevel`, `language`, `secondaryLanguages`, `videoFormats`, `preferredDurationSec`, `narrationStyle`, `storytellingStructure`, `voicePreference`, `visualStyle`, `branding` (`tagline`, `colorPalette`, `watermarkText`), `publishingFrequency`, `preferredTimes`, `contentRestrictions`, `topicsToAvoid`.

## 2. Persistent Channel Memory (`channel_memory`)
- 10 categories tracking `source`, `confidence` (`0.0–1.0`), `confirmationStatus` (`confirmed`, `ai_assumed`, `inferred`, `unverified`), `relatedProjectId`, `relatedVideoId`, and immutable `correctionHistory[]`.
- **Phase 4 Memory Boundary:** `buildGovernedPrompt` (`packages/api/src/ai/aiGateway.ts`) filters attached memories strictly to `confirmationStatus === 'confirmed'`, preventing unverified assumptions from contaminating topic generation, research synthesis, scripts, or storyboards.
- Approving/rejecting content candidates or approving script versions in Phase 4 automatically records `confirmed` entries (`approved_content` / `rejected_content`) in `channel_memory`.

## 3. Deterministic Topic Normalization & Duplicate Detection
- `normalizeTopic` preserves Unicode letters (`\p{L}`), combining marks (`\p{M}` for Hindi/Devanagari), and digits (`\p{N}`).
- Integrated into both Phase 3 Brain (`/api/v1/brain/:channelId/topics`) and Phase 4 Content Planner candidate ranking & approval (`409 DUPLICATE_TOPIC_DETECTED` unless owner supplies `overrideDuplicate=true` and `overrideReason`).
- `SemanticEmbeddingAdapter` remains honestly marked `NOT_CONFIGURED`.
