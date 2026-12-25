# PROJECT_SPEC.md — Active Requirements & Binding Owner Decisions

## Binding Constraints
- **Product:** AutoTube AI — Personal Autonomous YouTube Intelligence & Video Production System (SaaS-ready modular data boundaries, V1 single primary owner).
- **Execution Environment:** Cloud server API + Ephemeral Cloud rendering worker; Desktop app (Electron + React + Vite) is strictly a control UI.
- **Video Format:** Faceless AI videos rendered via FFmpeg (`16:9` and `9:16`).
- **Publishing Modes:** Approval Mode (default) and explicitly authorized Autopilot Mode (requires `CONNECTED` YouTube OAuth state).
- **Budget:** ₹0 target. Paid subscriptions, paid AI models, paid search APIs, automatic cloud billing, and Docker are strictly prohibited.
- **Security:** AutoTube Shield layered defense + controlled provisioning bootstrap (`OWNER_BOOTSTRAP_SECRET`) + minimal YouTube OAuth scopes (`youtube.readonly` in Phase 2) + declarative-only GitHub skills (Phase 3) + governed zero-cost AI Provider Gateway with persistent HTTP 402 billing blocks, DNS-pinned SSRF defenses, prompt privacy redaction, and untrusted-data boundaries (Phases 4–4.1).

## Operating Pipeline
`UNDERSTAND -> RESEARCH -> PLAN -> GENERATE -> RENDER -> VERIFY -> AUTHORIZE -> PUBLISH -> ANALYZE -> IMPROVE`

## Non-Negotiable Engineering Rules
- No placeholder features or mock fixtures presented as live working integrations.
- Authoritative YouTube Channel IDs come solely from `channels.list?mine=true`, never user-entered names or URLs (`profileSource` distinguishes `verified_youtube`, `manual_profile`, and `dev_fixture`).
- **Phase 4.1 Provider Compliance:** `NullFreeAiProvider` is the unconditional default; external adapters (`GeminiFreeAiProvider`, `OpenRouterFreeAiProvider`) stay disabled (`DISABLED_PENDING_COMPLIANCE`) unless independently verified as eligible and compliant (`AI_EXTERNAL_PROVIDERS_VERIFIED=true`). Live AI inference remains explicitly **`BLOCKED`** — no credential sharing, borrowed accounts, eligibility workarounds, or age-confirmation checkboxes are used or permitted.
- **Output Origin Honesty:** Every content API response, stored record, and Content Studio view must report its true `outputOrigin`: `REAL_AI_GENERATED`, `DETERMINISTIC_FIXTURE`, `MANUALLY_EDITED`, `RESEARCH_ONLY`, `AI_PROVIDER_NOT_CONFIGURED`, or `AI_PROVIDER_UNAVAILABLE`. Failed inference never writes a `completed` generation history record.
- **Claim Evidence Honesty:** Deterministic source-excerpt overlap is **never** independent factual verification. Allowed claim statuses are `SOURCE_OVERLAP_FOUND`, `NUMERIC_CONFLICT_DETECTED`, `INSUFFICIENT_EVIDENCE`, `SOURCE_CONFLICT`, `MANUALLY_CONFIRMED`, and `INDEPENDENTLY_VERIFIED` (which automatic verification never emits and manual PATCH cannot spoof).
- Approved script versions are immutable: regenerating a section or saving manual edits always creates a new `version_number`.
