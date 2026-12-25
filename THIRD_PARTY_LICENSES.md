# THIRD_PARTY_LICENSES.md — Dependencies, Skills & Assets

Maintained per Section 29 & Section 30. Every dependency was verified for permissive/zero-cost licensing and Windows compatibility before installation. **No new npm packages were added in Phase 3.**

## Workspace Runtime & Build Dependencies
- `typescript` (`^5.8.2`) — Apache-2.0
- `zod` (`^3.24.2`) — MIT
- `express` (`^4.21.2`) — MIT
- `helmet` (`^8.0.0`) — MIT
- `cors` (`^2.8.5`) — MIT
- `express-rate-limit` (`^7.5.0`) — MIT
- `pg` (`^8.13.3`) — MIT
- `dotenv` (`^16.4.7`) — BSD-2-Clause
- `react` & `react-dom` (`^19.0.0`) — MIT
- `vite` (`^6.2.0`) & `@vitejs/plugin-react` (`^4.3.4`) — MIT
- `electron` (`36.9.5`) — MIT
- `lucide-react` (`^0.475.0`) — ISC
- `vitest` (`^3.1.1`), `supertest` (`^7.0.0`), `tsx` (`^4.19.3`) — MIT

## External Skill Repositories (Reference Policy)
- Registered third-party GitHub skills are inspected dynamically via `GitHubSkillInspector`, checked against permissive SPDX licenses (`MIT`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `ISC`, `CC0-1.0`, `Unlicense`, `CC-BY-4.0`), pinned by exact 40-char commit SHA, and blocked from activation if `licenseVerified === false`. See [SKILLS_REGISTRY.md](SKILLS_REGISTRY.md) for Phase 0 audited candidates.
