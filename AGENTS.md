# ROLANPRO CRM collaboration rules

This repository is the single source of truth for ROLANPRO CRM. Codex, Claude, and human contributors work in this same codebase.

## Mandatory synchronization protocol

Every agent and contributor must do this before starting work:

1. Fetch GitHub and start from the latest `origin/main`.
2. Read `PROJECT_STATE.md` completely.
3. Read `DECISIONS.md` completely before making an architectural or workflow decision.
4. Read `DESIGN.md` completely before any UI, CSS, modal, or visual change.
5. Check open pull requests and the current branch status so work is not duplicated.
6. State which task is being worked on and which branch owns it.

Before handing work to another device, chat, or contributor:

1. Commit and push the work to a dedicated branch.
2. Update `PROJECT_STATE.md` with the exact result, verification, branch/PR, blocker, and next action.
3. Add a dated entry to `DECISIONS.md` only when a durable product or architecture decision changed.
4. Never describe local-only work as shared, merged, deployed, or complete.

`PROJECT_STATE.md` is the canonical live handoff. Chat history, local files, browser state, and an agent's memory are not sources of truth.

## Claude + Codex: working together without collisions

Full rules: `.agents/PROTOCOL.md` → «Совместная работа без столкновений». In short:

- An open PR from `claude/…` or `codex/…` is the claim on a task — open it (draft is fine) as soon as work starts.
- Before starting, check open PRs; extend an existing task instead of duplicating it.
- `.github/workflows/agent-conflict-radar.yml` labels PRs that edit the same files (`conflict-risk`) and comments with whom. Hot files (legacy CRM HTML, Prisma schema, package files) are edited in turn: the PR ready first merges, the other rebases and re-verifies.
- Never push to, close, or rewrite another agent's branch; comment in their PR instead. Each PR is reviewed by the other agent.
- The owner sees all of this in `/legacy-crm/control-center` → «Агенты».

## Workflow

1. Start from the latest `main`.
2. Create a short-lived branch for each change (`codex/...`, `claude/...`, or `feature/...`).
3. Keep changes scoped and preserve unrelated work.
4. Run tests, TypeScript checks, and a production build before merging.
5. Merge through a pull request or a reviewed fast-forward into `main`.
6. Production deploys only from `main`.

## Releases and rollback (owner's rule, December 10, 2026)

Every CRM update ships as a numbered release, and the previous release can be brought back in one step. Full description: `docs/RELEASES.md`.

- Every change reaches the live CRM only through a PR merged into `main`. The deploy workflow gives it a release number (`vYYYY.MM.DD-N`, Los Angeles date) and publishes a GitHub Release with the list of changes. Never update production another way (manual edits or `git pull` on the server).
- The server keeps the last built releases. Rollback: GitHub → Actions → «Rollback production» (empty field = previous release), or `deploy/rollback.sh` on the server. After a rollback, fix forward with a new PR.
- Keep database migrations additive so a rollback stays safe: add new tables and columns (with defaults) first, remove old ones in a later release. If a migration drops, renames, retypes, or makes a column required, say in the PR that the rollback past it is not safe.
- Do not break this mechanism (`deploy/watch-production.sh`, `deploy/rollback.sh`, `.github/workflows/deploy-production.yml`, `.github/workflows/rollback-production.yml`) without the owner's word.

## Safety

- Never commit `.env` files, API keys, OAuth tokens, passwords, database dumps, uploads, or production customer data.
- Keep secrets in server environment variables.
- Keep production records in PostgreSQL, not in Git.
- Do not rewrite `main` history after public collaboration begins.
- Back up the legacy CRM HTML before large edits.

## CRM architecture

- `/crm` is the core and the only shell: one menu, one header, one address per section, for every role.
- `private/legacy/rolanpro-crm-cloud.html` is the working engine served by `/legacy-crm`. It is opened by people only inside the one frame of `/crm`; it is not a second CRM and gets no menu, header or section of its own.
- **Change the core, never lay over it (Owner, 2026-12-28, a standing rule).** A change is made in the place that already does the job. When a screen is redrawn, the old one is deleted in the same pull request: its code, its buttons and its links, with old addresses leading to the new one. Two screens for one job are never merged, not even «for now». Data is never deleted with a screen.
- `app/api/v1` contains authenticated server APIs.
- Prisma/PostgreSQL is the system of record for server data.
- Google Workspace is only for one-to-one client correspondence.
- Marketing broadcasts use a separate provider and sending subdomain.

Before editing the legacy CRM, search for existing functions and UI patterns. Preserve existing orders and client records, and verify the changed desktop and mobile flows.

## Design

Every screen, modal, button, and colour follows [`DESIGN.md`](./DESIGN.md). Light and dark themes, brand-green primary buttons, theme-aware modal headers, and the holiday logo rules live there. Cursor also loads `.cursor/rules/design.mdc`.
