# RESEARCH_ENGINE.md — Source-Aware Research & Claim Verification

**Status:** Phase 4 Implemented (`packages/api/src/research/researchEngine.ts`, `packages/api/src/content/claimVerifier.ts`). Offline tests verify HTML parsing, RSS parsing, SSRF blocking, prompt-injection sanitization, and deterministic claim verification.

## 1. Zero-Cost Permitted Sources
No paid web search APIs and no unauthorized scraping are used. Supported source inputs:
- **Owner-provided public URLs** (`source_type: 'owner_url'`)
- **Permitted RSS 2.0 / Atom feeds** (`source_type: 'rss_feed'`, up to 5 entries extracted per feed, regex/string extraction with zero XXE risk)
- **Existing owner references** (`source_type: 'existing_reference'`, pasted title/URL/excerpt)

LLM internal knowledge is **never** stored or presented as live research.

## 2. Security & SSRF Controls
- `assertSafePublicUrl` permits only `http:` / `https:` URLs without credentials and blocks `localhost`, `.localhost`, `.local`, `.internal`, `0.0.0.0`, `127.0.0.0/8`, `10.0.0.0/8`, `169.254.0.0/16`, `172.16.0.0/12`, `192.168.0.0/16`, `>=224.0.0.0`, `::1`, `fc/fd/fe80` IPv6 addresses.
- `safePublicFetch` uses `redirect: 'manual'` (re-validating every redirect hop up to 3 hops), 10s timeout (`AbortController`), and a `512 KB` response byte cap.
- Every retrieved source sets `is_untrusted_data = TRUE`, strips `<script>/<style>/<noscript>`, neutralizes delimiter/injection phrases (`sanitizeUntrustedExcerpt` -> `[REDACTED_INJECTION_PHRASE]`), records `retrieved_at`, `published_at`, `content_sha256`, `access_status` (`accessible | blocked | unreachable | invalid_url | owner_provided`), `access_note`, and flags `outdated_flag = TRUE` when publication date exceeds 24 months.

## 3. Independent Deterministic Claim Verification
- AutoTube AI does **not** trust an LLM to fact-check its own output.
- `claimVerifier.ts` extracts structured claims + factual sentences containing numbers, years, percentages, or research cues, then compares each claim against **actual `research_sources.content_excerpt`** text using Unicode/Hindi-aware lexical overlap (`computeLexicalSimilarity` + `normalizeTopic`).
- **Numeric Mismatch Guard:** ALL numbers in a claim must appear in the matched source excerpt (`claimNumbers.every(...)`). Altering even one figure (e.g., `4.3 microns` -> `9.8 microns` while keeping `2025`) flags `status = 'conflicting'`.
- **Negation Guard:** Polarity mismatch (`not`/`no`/`never`/`nahi`/`नहीं`) across overlapping source sentences flags `status = 'conflicting'`.
- States: `supported`, `conflicting`, `uncertain`, `missing_evidence`, plus owner resolution states `qualified` and `excluded`.
