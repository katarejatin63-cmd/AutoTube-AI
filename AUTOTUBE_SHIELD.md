# AUTOTUBE_SHIELD.md — Firewall & Security Monitoring Architecture

## Defense Layers

| Layer | Phase 1 / 1.1 Active Baseline | Phase 9 Advanced (NOT STARTED) |
|---|---|---|
| **Layer 1: Network** | `helmet` CSP headers, `trust proxy` reverse-proxy IP handling, strict CORS allowlist (wildcard `*` rejected at boot), global + auth `express-rate-limit`, `100kb` JSON size cap, malformed JSON rejection | Edge WAF rules on Cloudflare / Render IP allowlisting, adaptive IP blocking |
| **Layer 2: Application** | Atomic one-time `scrypt` owner bootstrap, SHA-256 hashed expiring sessions, separated owner/worker/scheduler auth, worker lease ownership enforcement (`LEASE_OWNERSHIP_MISMATCH`), `zod` schema validation, recursive log redaction, `SECURITY_EVENTS` audit trail, zero-cost quota guard (`ZERO_COST_QUOTA_EXHAUSTED`) | Active session revocation UI, anomalous login alerting, audit export |
| **Layer 3: AI Skill Security** | `ai_skills` manifest schema (`declarative_only`), unrestricted third-party subprocess execution disabled | Static GitHub skill scanner (`eval`, `child_process`, `fs`, `process.env`, hidden URLs), license compliance verifier |
| **Layer 4: Content/Prompt** | Strict separation between planner outputs and privileged actions (`idempotency_key`, lease ownership, `permission_state`) | Automated prompt-injection pattern detection on fetched web research |

**Honest Limitation Disclosure:** Application-layer controls cannot stop network-layer volumetric DDoS attacks or OS kernel exploits; edge protection relies on Render/Cloudflare TLS and proxy boundaries.
