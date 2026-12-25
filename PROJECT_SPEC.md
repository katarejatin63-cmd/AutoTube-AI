# PROJECT_SPEC.md — Active Requirements & Binding Owner Decisions

## Binding Constraints
- **Product:** AutoTube AI — Personal Autonomous YouTube Intelligence & Video Production System (SaaS-ready modular data boundaries, V1 single primary owner).
- **Execution Environment:** Cloud server API + Ephemeral Cloud rendering worker; Desktop app (Electron + React + Vite) is strictly a control UI.
- **Video Format:** Faceless AI videos rendered via FFmpeg (`16:9` and `9:16`).
- **Publishing Modes:** Approval Mode (default) and explicitly authorized Autopilot Mode (requires `CONNECTED` YouTube OAuth state).
- **Budget:** ₹0 target. Paid subscriptions, paid APIs, automatic cloud billing, and Docker are strictly prohibited.
- **Security:** AutoTube Shield layered defense + controlled provisioning bootstrap (`OWNER_BOOTSTRAP_SECRET`) + minimal YouTube OAuth scopes (`youtube.readonly` in Phase 2; upload scopes deferred until Phase 7) + untrusted GitHub Skill inspection and declarative-only execution policy (Phase 3).

## Operating Pipeline
`UNDERSTAND -> RESEARCH -> PLAN -> GENERATE -> RENDER -> VERIFY -> AUTHORIZE -> PUBLISH -> ANALYZE -> IMPROVE`

## Non-Negotiable Engineering Rules
- No placeholder features presented as live working integrations.
- Authoritative YouTube Channel IDs come solely from `channels.list?mine=true`, never user-entered names or URLs (`profileSource` distinguishes `verified_youtube`, `manual_profile`, and `dev_fixture`).
- Unconfigured external providers (Google OAuth, zero-cost AI inference, semantic embeddings) report `REQUIRES AUTHORIZATION` / `NOT_CONFIGURED` honestly.
- GitHub skills are treated as untrusted inputs: commit-pinned, license-verified, statically scanned, and restricted to `declarative_prompt_only` execution until genuine non-Docker isolation is verified.
- All external actions require explicit state transitions, idempotency keys, and verification evidence.
