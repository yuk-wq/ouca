# OUCA Project Rules

Coffee bean ordering app: GAS + Google Sheets (backend/admin), Vite + Preact on Cloudflare Pages (customer UI).
Always respond to the user in Japanese (`敬体` in chat, `常体` in docs/Issues/PRs).

## Sources of Truth
- Design `docs/to-be/design.md` | Specs `docs/to-be/spec/` | Terms `docs/to-be/glossary.md` | Task order `docs/to-be/work-plan.md` | Task state: GitHub Issues (`yuk-wq/ouca`)
- Read-only: `docs/as-is/`, `_work/`

## Commands
- One test: `npm test -- --reporter=dot <test-file>`
- Before commit/report: `npm run verify -- --issue <N>`; also `npm run test:spikes` when editing `spikes/`, `src/loader/`, `src/shared/lock.ts`, or `docs/to-be/spec/validation.md`

## Roles & Authority
Full rules and assignment: `docs/to-be/rules/roles.md`.
- **Decider (開発者)**: the items under "Decide or Ask", role tables.
- **Judge (判定役, Claude)**: priority, Issue order, acceptance, `reviewer`-tier merges, escalated doubts.
- **Coordinator (進行役, Gemini)**: developer contact, proposals, dispatch; finalizes nothing.
- **Implementer (実装者)**: technical decisions, spec interpretation, TDD, PR, `reviewer-lite` merges.
- **Reviewer**: verdict via `npm run review:pr`. **Auditor (Muse)**: on request.

## Decide or Ask
- Decide yourself and record it in `design.md`/`spec/` and the PR, unless it affects: (1) customer/owner behavior or wording not settled in the Issue, design, or specs; (2) paid/external services or dependencies; (3) immutable contracts (GAS entrypoints, loader/module protocol, `oauthScopes`, template); (4) an existing developer decision.
- Ask the developer about those in one batch with one recommendation; continue independent work meanwhile.
- Claude execution agents stop and report instead of asking (`docs/to-be/rules/engineering.md` §1).

## Always
- Start from a GitHub Issue; one session per Issue. Read only the parent Issue's `次の一手` and `決定済み事項`, the child Issue, its unreflected decision comments, and its `参照範囲` (`design.md` by `§`).
- Every changed line traces to the Issue. Write the failing test first. Never cite GAS behavior from memory.
- Never touch production sheets or PII; use dummy data. Run `clasp push` only to the developer test script; never add a command that pushes to a production script. Ask the developer to do Google-account actions (`clasp login`, script approval/execution, sheet creation) with exact steps.
- The owner is non-technical: usability beats implementation convenience. Design screens from the business task and change specs or code to fit (`docs/to-be/rules/engineering.md` §2).
- Keep progress reports brief. Final report: (1) what was done, (2) user/business outcome, (3) open blockers, (4) recommended next action.

## Read Before You Start
| When | Read in `docs/to-be/rules/` |
|---|---|
| Issues, branches, commits, PRs, merging, cleanup, where to record | `workflow.md` |
| Code, tests, checks, specs, GAS claims, any screen | `engineering.md` |
| Running or answering a review, self-check, subagent work | `review.md` |
| Docs, UI copy, Issue/PR text, reports to the developer | `writing.md` |
| Assigning or judging work, changing these rules | `roles.md` |
| Delegating to subagents or workers | `dispatch-template.md` |
