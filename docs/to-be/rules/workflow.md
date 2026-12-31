# Workflow, Documents, and Git Lifecycle

Canonical workflow rules referenced by `CLAUDE.md` and `GEMINI.md`.

## 1. Document Map & Canonical Ownership
Write content in one canonical file only; reference it by path/`§` elsewhere.
- `CLAUDE.md` & `docs/to-be/rules/`: Agent rules & procedures (`GEMINI.md`: Gemini-only procedure)
- `docs/to-be/design.md`: System architecture (edit only as Implementer, never by Claude subagents)
- `docs/to-be/spec/`: Implementation-grade specs (data model, sheet schema, validation, API, loader)
- `docs/to-be/glossary.md`: Canonical Japanese domain glossary
- `docs/to-be/delivery-flow.md`: Delivery, update, and test environment flow
- `docs/to-be/admin-requirements.md`: Admin web UI requirements (write finalized decisions back to `design.md`)
- `docs/to-be/work-plan.md`: Phase/task dependency order & D-items (task content/state live in GitHub Issues)
- `docs/to-be/spikes.md` & `docs/to-be/sources.md`: Verified spike results and quoted official Google docs
- `docs/as-is/` & `_work/`: Legacy analysis & evidence (read-only)
- Code: `src/shared/` pure domain logic | `src/client/` Preact UI (`domain/` pure) | `src/server/` GAS handlers | `src/loader/` GAS entrypoints & module loader | `test/` verification tests | `scripts/` build, docs, review CLIs | `spikes/` tech spikes | `mock/` dummy data

| Content Kind | Canonical Location |
|---|---|
| Phase status (`目的`, `子の Issue と状態`, `決定済み事項`, `次の一手`) | Parent GitHub Issue (4 sections only; children tracked via sub-issues) |
| Task spec (`目的`, `要件`, `受け入れ基準`, `前提条件一覧`, `参照範囲`) | Child GitHub Issue body |
| Finalized decisions | Exactly one canonical place: child Issue body, `docs/to-be/spec/`, or `docs/to-be/design.md` `§` |
| Discussion history & progress notes | Issue comments (mark reflected comments `Outdated`; never delete or append target links) |
| Customer & admin UI design | Confirmed Figma frames (linked in the task `前提条件一覧` or in `docs/to-be/admin-requirements.md` §5) |

- **Parent Issues**: Use the 4 sections above (`目的`, `子の Issue と状態`, `決定済み事項`, `次の一手`); keep sub-issues as the sole source for child lists/states and link-only references in `決定済み事項` (never copy bodies). Link milestone-less Issues (workflow, checks, etc.) to parent Issue "進め方と点検の現在地". Each phase has one parent Issue with the label `進め方` and the same milestone as its children. Keep no parent template and never create parent Issues retroactively for closed phases.

## 2. Issues, Branches, Commits, and PRs
- **Issues**: Start every task from a GitHub Issue (`yuk-wq/ouca`, `.github/ISSUE_TEMPLATE/`). Task Issues require `目的`, `要件` (Japanese Gherkin `# language: ja`), `受け入れ基準`, `前提条件一覧`, and `参照範囲` (specify `design.md` sections with `§`). Even trivial changes never skip the Issue, PR, checks, or review.
- **Branches**: `<type>/<issue#>-<task#>-<slug>` (or `<type>/<issue#>-<slug>`), where `<type>` is `feat|fix|docs|chore|test|spike`. Closely related small Issues may share one branch. Keep `main` passing `npm run verify`.
- **Commits**: Subject `<type>: <Japanese summary>`, optional body, trailing `Co-Authored-By:` line. Never commit `node_modules/`, `dist/`, `.clasp*.json` (only `.clasp.*.example.json`), or credentials. Add release tags (`vX.Y.Z`) only when publishing a release: Phase 6 builds the mechanism (T6-1) and tests it, and Phase 8 publishes `v1.0.0` (T8-1).
- **PRs**: Use `.github/pull_request_template.md` (non-draft). Line 1 must be `Closes #<N>` (list each closed Issue). Required Japanese sections: `なぜこの変更が必要か`, `使う人から見て変わること`, `何を変えたか` (include spec interpretations you decided, their basis, and rejected options), `テストは十分か` (include `check:trace -- <N> --markdown` and `verify` status). Validate PR body via `npm run check:issue` before creating/updating.
- **Flow**: Push branch -> create PR -> run `npm run review:pr -- <PR>` -> fix & re-run -> verify CI green -> merge (`gh pr merge <PR> --merge --match-head-commit <sha>`) -> confirm Issue auto-closed -> sync the main workspace, then clean up worktrees (below). Who merges is in `docs/to-be/rules/roles.md` §1. If GitHub refuses the merge, tell the developer instead of bypassing protection. Issues without PRs (decision/manual tasks) close via Issue comment by Main.
- **Worktree Cleanup**: Remove every merged worktree so that only worktrees in progress remain. The merger does this right after the merge; the Coordinator or Judge also checks `git worktree list` at each stopping point. Run `git fetch origin main` first so the checks see the merge, then run `git worktree remove <path>` (without `--force`, keeping the branch) only after confirming all of these, and ask the developer if any check fails:
  1. The branch's PR is merged (`gh pr list --state merged --head <branch>`). Being contained in `main` is not enough, because a new worktree without commits also passes that test.
  2. There are zero uncommitted changes, and the branch has no commits missing from `origin/main`.
  3. `git status --short --ignored` has no non-rebuildable untracked/ignored files (like `.clasp*.json`, `.env`, spike outputs) besides `node_modules/`, `dist/`, `coverage/`.
  4. No other session is still working there. A worker that has reported completion is no longer working.
- **Main Workspace Sync**: Keep the main workspace (`git worktree list` line 1) at the latest `origin/main`. Run `git -C <main-repo-root> pull --ff-only origin main` before starting a Judge worker there, after every PR merge, and at each stopping point. Run it only when that workspace is on `main` with an empty `git status --porcelain`; otherwise leave it untouched and tell the developer. All other edits and branch switching there stay forbidden.

## 3. Implementer Assignment & Sub-Workflows
Who implements what is in `docs/to-be/rules/roles.md` §2.
- **Claude as Implementer**: Claude Main designs and delegates to `.claude/agents/` (`scout` Haiku for broad search, `spec-writer` Sonnet for specs/schemas/mocks, `implementer` Sonnet for code/tests) using `docs/to-be/rules/dispatch-template.md`. Main resolves reported `論点` per `CLAUDE.md` and writes decisions back to `design.md` or `spec/`. Before creating the PR, Main compares each agent report with the diff and test results and decides whether to accept it. Main edits files directly only for changes that alter neither behavior nor rule meaning, and for `design.md`, which subagents never edit.
- **Gemini as Implementer (when appointed)**: Never edit files or switch branches in the main workspace. Work in an external worktree under `~/.gemini/antigravity/worktrees/OUCA/` created from `origin/main` (reuse PR worktree on rework), install deps with `npm ci`, self-check with `.agents/skills/ouca-review/SKILL.md`, post self-check summary on PR comment, and append `Co-Authored-By: Gemini <noreply@google.com>` to commits. If `review:pr` stops because the PR changes the command itself, report the PR # to the developer.
