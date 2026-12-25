# RESEARCH_ENGINE.md — Source-Aware Research & Claim Evidence Hardening

**Status (Phase 4.1):** Implemented and adversarially tested offline (`packages/api/src/research/researchEngine.ts`, `packages/api/src/content/claimVerifier.ts`). Live external web/RSS fetching has not been executed in automated offline CI tests.

## 1. Zero-Cost Permitted Sources & Evidence Integrity
No paid web search APIs and no unauthorized scraping are used. Supported source inputs:
- **Owner-provided public URLs** (`source_type: 'owner_url'`)
- **Permitted RSS 2.0 / Atom feeds** (`source_type: 'rss_feed'`, up to 5 entries extracted per feed, regex/string extraction with zero XXE risk)
- **Existing owner references** (`source_type: 'existing_reference'`, pasted title/URL/excerpt — explicitly labeled `owner_provided`, not server-fetched)

Every source record preserves:
- Actual `url` (never fabricated references)
- `retrieved_at` ISO timestamp
- `published_at` when exposed by HTML metadata / RSS / owner input (null otherwise)
- `content_sha256` checksum of the sanitized excerpt
- `access_status` (`accessible | blocked | unreachable | invalid_url | owner_provided`) and `access_note`
- Extracted `content_excerpt`, `claims_extracted`, `outdated_flag` (>24 months), and `is_untrusted_data = TRUE`
- Conflicts and limitations on `research_sessions`

LLM internal knowledge and test fixtures are **never** stored or presented as live research.

## 2. Hardened SSRF, DNS Rebinding & Redirect Defenses (Phase 4.1)
- **`assertSafePublicUrl`:**
  - Rejects backslashes (`\`), null bytes (`\0`), and encoded bypass characters (`%00`, `%2f`, `%5c`, `%40`, `%2e`).
  - Allows only `http:` and `https:` without userinfo (`user:pass@`).
  - Allows only standard ports (`80` / `443` or omitted); blocks arbitrary ports (e.g., `:4000`, `:6379`).
  - Blocks `localhost`, `.localhost`, `.local`, `.internal`, `metadata`, `metadata.google.internal`, `metadata.goog`, `metadata.azure.com`, `instance-data`.
  - Rejects obfuscated single-integer (`2130706433`), hex (`0x7f000001`), and octal (`0177.0.0.1`) IPv4 hostnames before DNS lookup.
- **`isBlockedIpAddress`:**
  - IPv4: `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10` (CGNAT + Alibaba metadata `100.100.100.200`), `127.0.0.0/8`, `169.254.0.0/16` (link-local + AWS/GCP/Azure metadata `169.254.169.254`, ECS `169.254.170.2`), `172.16.0.0/12`, `192.0.0.0/24`, `192.0.2.0/24`, `192.168.0.0/16`, `198.18.0.0/15`, and `>= 224.0.0.0`.
  - IPv6: `::`, `::1`, `fc00::/7` (ULA including AWS `fd00:ec2::254`), `fe80::/10`, `ff00::/8`, `2001:db8::/32`, `64:ff9b::/96`, plus dotted (`::ffff:127.0.0.1`) and hex-pair (`::ffff:7f00:1`, `::ffff:a9fe:a9fe`) IPv4-mapped addresses.
- **DNS Resolution & TOCTOU Rebinding Protection (`validateAndResolvePublicHost` + `performPinnedRequest`):**
  - Resolves all DNS records (`all: true, verbatim: true`) and rejects the host if **any** returned record is blocked.
  - Real HTTP/HTTPS requests use `node:http` / `node:https` with a custom `lookup` pinned strictly to the pre-validated IP address (preserving TLS SNI `servername` and `Host` header, stripping IPv6 brackets for `hostname` / `net.isIP`), preventing TOCTOU DNS rebinding between validation and socket connect.
- **Manual Redirect & Size Policy (`safePublicFetch`):**
  - Manual redirect handling (`max 3 hops`); every redirect target is re-validated via `assertSafePublicUrl` and DNS lookup.
  - Refuses `https: -> http:` redirect downgrades (`SSRF_BLOCKED`).
  - Streaming byte cap of `512 KB` (both `Content-Length` pre-check and live stream destruction) plus `10s` timeout.
- **Content Sanitization (`sanitizeUntrustedExcerpt`):**
  - Strips `<script>/<style>/<noscript>`, strips `<<</>>>` delimiters, neutralizes prompt-injection phrases (`[REDACTED_INJECTION_PHRASE]`), and runs `redactString` to remove leaked tokens/keys/credentials.

## 3. Claim Verification Accuracy (NOT Independent Fact-Checking)
- `claimVerifier.ts` performs **deterministic lexical/numeric/negation overlap** against retrieved `research_sources.content_excerpt` text (`verification_method: 'deterministic_source_overlap_not_independent_verification'`).
- It explicitly does **not** perform independent factual verification of source truth.
- Exact Phase 4.1 statuses:
  - `SOURCE_OVERLAP_FOUND` — lexical and numeric overlap found with retrieved source excerpt (**NOT** independent factual verification).
  - `NUMERIC_CONFLICT_DETECTED` — claim numbers disagree with overlapping source text (e.g., `9.8` vs `4.3` even when `2025` matches).
  - `SOURCE_CONFLICT` — polarity/negation disagreement detected across overlapping source text.
  - `INSUFFICIENT_EVIDENCE` — no usable source text or insufficient lexical overlap.
  - `MANUALLY_CONFIRMED` — explicit human owner confirmation with resolution note.
  - `INDEPENDENTLY_VERIFIED` — reserved exclusively for genuinely independent verification; automatic checks **never** emit it and manual `PATCH /api/v1/content/projects/:projectId/claims/:claimId` rejects attempts to set it (`400 VALIDATION_ERROR`).
- Legacy persisted statuses (`supported`, `conflicting`, `missing_evidence`, `uncertain`, `excluded`, `qualified`) are gracefully normalized on read via `packages/api/src/db/mappers.ts`.
