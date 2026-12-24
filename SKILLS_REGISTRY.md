# SKILLS_REGISTRY.md — GitHub AI Skills Registry

**Policy:** Untrusted third-party inputs. No arbitrary third-party executable scripts are run in the Cloud API process. V1 supports verified declarative `SKILL.md` skills only until isolated execution is verified.

## Phase 0 Audited Candidate Repositories (Not Yet Integrated — Phase 3)

| Candidate Repository | License Verified | Format | Scope Relevance | Phase 3 Action |
|---|---|---|---|---|
| `anthropics/skills` (selected Apache-2.0 folders only; exclude source-available `pdf`/`docx`/`pptx`/`xlsx`) | Apache-2.0 (selected skills) | `SKILL.md` | Reference `SKILL.md` standard & design patterns | Inspect individual folder `LICENSE.txt` & pin commit before import |
| `Jakeschincariol/youtube-agent-skill` | MIT | `SKILL.md` | Hook formulas, title/thumbnail linting | Inspect full tree & sanitize scripts before declarative import |
| `ahmedsakri/youtube-agent-pro` | MIT | `SKILL.md` + subagents | Video planning & YouTube SEO | Inspect full tree; strip/disable unrestricted shell/local scripts |
| `deeployCO/youtube-seo-skills` | MIT | `SKILL.md` | YouTube recommender SEO & keyword audit | Inspect full tree & pin commit hash |
