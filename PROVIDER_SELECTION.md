# PROVIDER_SELECTION.md — Zero-Cost Provider Selection & Automatic Failover

## 1. Hard INR 0 Budget Rule

Implemented in `packages/api/src/integrations/providerSelectionEngine.ts` and persisted in `provider_selection_policies` + `provider_switch_events` (`migrations/010_analytics_and_credential_center.sql`):
- **Permitted Pricing Classes:** `VERIFIED_FREE` and `FREE_WITH_LIMITS` only.
- **Permanently Blocked Classes:** `PAID`, `UNKNOWN`, and `UNAVAILABLE` are rejected during both policy creation (`403 COST_OR_POLICY_REJECTED`) and runtime evaluation (`skipped`).
- **Reference Guard Entries:** `commercial_paid_tts` (`PAID`) and `unknown_price_external_provider` (`UNKNOWN`) exist in the catalogue to keep cost-policy enforcement explicitly testable.

## 2. Eligibility Checks During Resolution

`resolveProviderForFeature()` checks candidates strictly in order (`primaryProviderId` -> `priorityOrder` -> `backupProviders` when `automaticFailover === true`):
1. Exists in version-controlled `INTEGRATION_CATALOGUE`.
2. Pricing classification in `{VERIFIED_FREE, FREE_WITH_LIMITS}`.
3. Present in `allowedProviders` (when configured).
4. Not bypassed by `forceSkipProviderIds` (active failure).
5. Owner authorized (`ownerAuthorized === true`).
6. Quota not exhausted (`quotaState !== 'exhausted'`).
7. Health state in `{CONNECTED, NOT_REQUIRED, CONFIGURED_UNVERIFIED}` (blocks `EXPIRED`, `REVOKED`, `INVALID_CREDENTIAL`, `BLOCKED_BY_POLICY`, `PROVIDER_UNAVAILABLE`, `REQUIRES_AUTHORIZATION`).
8. Respects `privacyRequirement` (`zero_external_data` blocks external API providers).

## 3. Failover & Safe Pause Behavior

- **Automatic Failover:** Only switches to an **already-configured, authorized, healthy, free** backup provider listed by the owner. Every switch persists a `provider_switch_events` row and emits a `security_events` entry.
- **Safe Pause:** When no eligible free candidate remains, the engine returns HTTP `409` with `selectedProviderId: null` and pauses cleanly rather than falling back to a paid or unapproved provider.

## 4. Feature Dependency Map

Tracks live readiness across 9 features (`content_research`, `ai_script_generation`, `voice_generation`, `image_generation`, `speech_recognition`, `video_rendering`, `youtube_upload`, `youtube_analytics`, `github_skills`) via `GET /api/v1/integrations/dependencies`.

> **Phase 9 Note:** AutoTube Shield Emergency Mode takes precedence over provider selection and failover policies — new uploads, credential writes, skill executions, and worker dispatches pause immediately (`423`) regardless of provider health.
