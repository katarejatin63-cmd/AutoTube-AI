# SKILLS_REGISTRY.md — GitHub AI Skills Registry & Inspection Policy

**Status:** Phase 3 Implemented (`GitHubSkillInspector`, `ai_skills` & `skill_executions` tables, `/api/v1/skills/*` endpoints, and Desktop `SkillsManagerView`). Zero-cost inference adapter defaults to `NullFreeAiProvider` (`NOT_CONFIGURED`) when no free API key is configured.

## 1. Security Policy for Untrusted GitHub Repositories
1. **Strict URL & SSRF Validation:** Only clean `https://github.com/<owner>/<repo>` URLs without userinfo are accepted. All outbound inspection fetches allowlist only `api.github.com` and `raw.githubusercontent.com` over HTTPS with `redirect: 'manual'` (up to 3 hops re-validated per hop), 10-second timeouts, 30-file inspection cap, 128 KB single-file limit, and 512 KB total archive cap.
2. **Archive & Symlink Safety:** Repository tree entries containing symlinks (`mode === '120000'`), path traversal (`..`, `.`), drive letters, null bytes, or leading `/` are immediately rejected (`400 UNSAFE_ARCHIVE_PATH` / `SYMLINK_REJECTED`).
3. **Commit Pinning & No Silent Replacement:** Registration resolves `commitRef` (or `default_branch`) to an exact 40-character commit SHA. Subsequent registration attempts against an already-registered repo with a newer remote commit fail with `409 PINNED_COMMIT_CONFLICT` unless `commitRef` is explicitly provided; cross-repository `skillName` overwrites fail with `409 SKILL_NAME_CONFLICT`.
4. **License Verification:** Detects repository SPDX ID, `SKILL.md` frontmatter `license`, or `LICENSE`/`LICENSE.md`/`LICENSE.txt` text against permissive open-source licenses (`MIT`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `ISC`, `CC0-1.0`, `Unlicense`, `CC-BY-4.0`). Missing or non-permissive licenses mark `securityStatus = 'missing_license'`.
5. **Static Inspection & No-Docker Isolation Gate:** Parses `SKILL.md` YAML frontmatter (including multi-line `- item` lists for `permissions` and `allowed-tools`), `package.json` dependencies/scripts, and `requirements.txt` PEP 508 specifiers, and scans for shell execution (`child_process`, `subprocess`, `curl|bash`), `process.env`/secret access, `eval`/`new Function`, network primitives, filesystem access, and prompt-override injection phrases.
   - Any prompt override, `process.env`, install lifecycle script, or shell command marks `securityStatus = 'rejected_malicious'` and `executionMode = 'disabled_executable'`.
   - Repositories with executable files (`.js`, `.ts`, `.py`, `.sh`, etc.), dependencies, network/fs calls, or missing `SKILL.md` mark `securityStatus = 'disabled_executable_unsupported'` and `executionMode = 'disabled_executable'`.
   - **Only** clean, permissively licensed, declarative `SKILL.md` skills receive `securityStatus = 'inspected_safe_declarative'` and `executionMode = 'declarative_prompt_only'`, and all skills register `active: false` by default until explicitly activated by the owner.

## 2. AI Inference Provider Abstraction (INR 0 Policy)
- `NullFreeAiProvider` *(default when unconfigured)*: Reports `mode: 'not_configured'` and returns HTTP `503 AI_PROVIDER_NOT_CONFIGURED` on `/execute` without fake output.
- `GeminiFreeAiProvider` *(optional free tier when `GEMINI_API_KEY` is set in backend env)*: Sends `x-goog-api-key` header over HTTPS; never exposes key to UI or skills.
- `DeterministicFixtureAiProvider` *(automated test harness only)*: Marks every output `isFixture: true` (`[FIXTURE OUTPUT - NOT LIVE AI]`).

## 3. Phase 0 Audited Candidate Repositories (Reference Candidates — Not Auto-Installed)
Owner can inspect and register candidate repositories manually from the Desktop UI (`AI Skills Manager`) or `POST /api/v1/skills/register`:

| Candidate Repository | License Status | Format | Scope Relevance | Policy Note |
|---|---|---|---|---|
| `anthropics/skills` (selected Apache-2.0 folders only; exclude source-available `pdf`/`docx`/`pptx`/`xlsx`) | Apache-2.0 (selected folders) | `SKILL.md` | Reference `SKILL.md` design patterns | Pass specific `skillPath` & `commitRef`; verify folder `LICENSE.txt` |
| `Jakeschincariol/youtube-agent-skill` | MIT | `SKILL.md` | Hook formulas, title/thumbnail linting | Will mark executable scripts `disabled_executable` unless pure declarative path |
| `ahmedsakri/youtube-agent-pro` | MIT | `SKILL.md` + scripts | Video planning & YouTube SEO | Any shell/script files trigger `disabled_executable_unsupported` |
| `deeployCO/youtube-seo-skills` | MIT | `SKILL.md` | YouTube SEO & keyword audit | Declarative `SKILL.md` candidate after live tree inspection |
