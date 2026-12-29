# Workflow, Documents, and Git Lifecycle

Canonical workflow rules referenced by `CLAUDE.md` and `GEMINI.md`.

## 1. Document Map & Canonical Ownership
Write content in one canonical file only; reference it by path/`§` elsewhere.
- `CLAUDE.md` & `docs/to-be/rules/`: Agent rules & procedures
- `docs/to-be/design.md`: System architecture (edit only as Implementer, never by Claude subagents)
- `docs/to-be/spec/`: Implementation-grade specs (data model, sheet schema, validation, API, loader)
- `docs/to-be/glossary.md`: Canonical Japanese domain glossary
- `docs/to-be/delivery-flow.md`: Delivery, update, and test environment flow
- `docs/to-be/admin-requirements.md`: Admin web UI requirements (write finalized decisions back to `design.md`)
- `docs/to-be/work-plan.md`: Phase/task dependency order & D-items (task content/state live in GitHub Issues)
- `docs/to-be/spikes.md` & `docs/to-be/sources.md`: Verified spike results and quoted official Google docs
- `docs/as-is/` & `_work/`: Legacy analysis & evidence (read-only)

| Content Kind | Canonical Location |
|---|---|
| Phase status (`目的`, `子の Issue と状態`, `決定済み事項`, `次の一手`) | Parent GitHub Issue (4 sections only; children tracked via sub-issues) |
| Task spec (`目的`, `要件`, `受け入れ基準`, `前提条件一覧`, `参照範囲`) | Child GitHub Issue body |
| Finalized decisions | Exactly one canonical place: child Issue body, `docs/to-be/spec/`, or `docs/to-be/design.md` `§` |
| Discussion history & progress notes | Issue comments (mark reflected comments `Outdated`; never delete or append target links) |
| Customer UI design | Confirmed Figma frames (linked in task `前提条件一覧`) |

- **Parent Issues**: Use the 4 sections above (`目的`, `子の Issue と状態`, `決定済み事項`, `次の一手`); keep sub-issues as the sole source for child lists/states and link-only references in `決定済み事項` (never copy bodies). Link milestone-less Issues (workflow, checks, etc.) to parent Issue "進め方と点検の現在地". Keep no parent template and never create parent Issues retroactively for closed phases.

## 2. Issues, Branches, Commits, and PRs
- **Issues**: Start every task from a GitHub Issue (`yuk-wq/ouca`, `.github/ISSUE_TEMPLATE/`). Task Issues require `目的`, `要件` (Japanese Gherkin `# language: ja`), `受け入れ基準`, `前提条件一覧`, and `参照範囲` (specify `design.md` sections with `§`).
- **Branches**: `<type>/<issue#>-<task#>-<slug>` (or `<type>/<issue#>-<slug>`), where `<type>` is `feat|fix|docs|chore|test|spike`. Keep `main` passing `npm run verify`.
- **Commits**: Subject `<type>: <Japanese summary>`, optional body, trailing `Co-Authored-By:` line. Never commit `node_modules/`, `dist/`, `.clasp*.json` (only `.clasp.*.example.json`), or credentials. Release tags (`vX.Y.Z`) belong to Phase 6 only.
- **PRs**: Use `.github/pull_request_template.md` (non-draft). Line 1 must be `Closes #<N>` (list each closed Issue). Required Japanese sections: `なぜこの変更が必要か`, `使う人から見て変わること`, `何を変えたか`, `テストは十分か` (include `check:trace -- <N> --markdown` and `verify` status). Validate PR body via `npm run check:issue` before creating/updating.
- **Flow**: Push branch -> create PR -> run `npm run review:pr -- <PR>` -> fix & re-run -> verify CI green -> merge (`gh pr merge <PR> --merge --match-head-commit <sha>`) -> confirm Issue auto-closed. Issues without PRs (decision/manual tasks) close via Issue comment by Main.
- **Worktree Cleanup**: After merge, the merger runs `git worktree remove <path>` (without `--force`, keeping the branch) only after confirming: (1) zero uncommitted changes, (2) branch is in `main`, and (3) `git status --short --ignored` has no non-rebuildable untracked/ignored files (like `.clasp*.json`, `.env`, spike outputs) besides `node_modules/`, `dist/`, `coverage/`. Never remove worktrees used by other sessions. Ask developer if any check fails.

## 3. Implementer Assignment & Sub-Workflows
- **Assignment**:
  - Code, tests, `design.md`, `spec/`, rule docs (`CLAUDE.md`, `docs/to-be/rules/`, `GEMINI.md`), and GAS entrypoints/loader/self-update/PII/orders/pricing -> **Claude**
  - Research, Japanese copy, summaries, option lists, Issue breakdown proposals -> **Gemini (Coordinator)** (specs/criteria finalized by Judge)
  - Terminology/formatting edits on non-spec docs (`docs/to-be/glossary.md`, etc.) -> **Gemini or Claude** (`reviewer` paths still require Claude review)
  - Unclear assignment -> Coordinator lists options & impacts; **Judge** decides (never adopt Coordinator proposals unilaterally)
- **Claude as Implementer**: Claude Main designs and delegates to `.claude/agents/` (`scout` Haiku for broad search, `spec-writer` Sonnet for specs/schemas/mocks, `implementer` Sonnet for code/tests) using `docs/to-be/rules/dispatch-template.md`. Main resolves reported `論点` per `CLAUDE.md` and writes decisions back to `design.md` or `spec/`. Main edits files directly only for trivial typo/1-2 line non-behavioral fixes.
- **Gemini as Implementer**: Work in an external worktree under `~/.gemini/antigravity/worktrees/OUCA/` created from `origin/main` (reuse PR worktree on rework), install deps with `npm ci`, self-check with `.agents/skills/ouca-review/SKILL.md`, post self-check summary on PR comment, and append `Co-Authored-By: Gemini <noreply@google.com>` to commits.
