# AUTOTUBE_SHIELD.md — Firewall & Security Monitoring Architecture

## Defense Layers

| Layer | Phase 1 Baseline (Implemented in Phase 1) | Phase 9 Advanced (NOT STARTED) |
|---|---|---|
| **Layer 1: Network** | `helmet` headers, explicit CORS origin allowlist, `express-rate-limit` (global + stricter auth limiter), JSON payload size cap (`100kb`), malformed-JSON rejection | Edge WAF rules on Cloudflare / Render IP allowlisting, adaptive IP blocking |
| **Layer 2: Application** | Owner `scrypt` auth, hashed session tokens, role/ownership checks, `zod` input validation, correlation-ID audit logs with secret redaction, `SECURITY_EVENTS` persistence | Active session revocation UI, anomalous login alerting, audit export |
| **Layer 3: AI Skill Security** | Schema-ready `ai_skills` manifest status (`unverified`, `approved`, `blocked`), no unrestricted subprocess execution | Static GitHub skill scanner (`eval`, `child_process`, `fs`, `process.env`, hidden URLs), license compliance verifier |
| **Layer 4: Content/Prompt** | Strict separation between planner outputs and privileged actions (`idempotency_key` + `permission_state`) | Automated prompt-injection pattern detection on fetched web research |

**Honest Limitation Disclosure:** An application-layer firewall cannot mitigate DDoS attacks at the network edge or OS kernel exploits; edge protection relies on the chosen free hosting provider's TLS/edge proxy (Render/Cloudflare).
