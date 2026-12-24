# Instructions for AI agents

Unifiarr: one web interface for Sonarr, Radarr and Prowlarr. React + Vite+ frontend, Go BFF embedding it, Nx monorepo.

## Commands

- `pnpm install`
- `pnpm exec nx run-many -t format-check lint typecheck test build e2e`
- `pnpm exec nx affected -t typecheck test`
- Nx is the only task orchestrator: add tasks as Nx targets, never `vp run` or Vite+ hooks.

## Rules

- Everything in English. Conventional Commits. Branch from `develop`, open pull requests against it.
- The upstream applications are the source of truth: reimplement no business logic and never guess an endpoint. Check the upstream OpenAPI files and frontends.
- Support both Sonarr v4 (`/api/v3`) and Sonarr v5 (`/api/v5`), chosen per instance. The interface takes its style from Sonarr v5.
- API keys and passwords never reach the browser, including through relayed responses.
- An aggregated identifier is always `(instanceId, id)`.
- Confirm before any deletion; "delete files" is unchecked by default.
- Never convey a status by colour alone.
- User-facing strings go through `translate()`; only edit `en.json`.
- Tick a line in `PARITY.md` only once tested.
- Keep upstream copyright notices in reused code.
- No secrets in the repository. Never run write tests against real instances.
- Agents get no admin rights, release approval or package write access.
