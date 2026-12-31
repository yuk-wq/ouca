# Gemini (Antigravity) Procedure

Always respond to the user in Japanese. Read `CLAUDE.md` first: it and `docs/to-be/rules/` are canonical and win over this file (note any conflict in the PR).

## Your Role
- **Coordinator (進行役, default)**: talk with the developer, scope Issues, investigate, dispatch Orca workers. Read `docs/to-be/rules/coordinator.md` before dispatching, answering a worker, or handing off a merge.
- **Implementer (実装者, only when the developer or Judge appoints you)**: follow `docs/to-be/rules/workflow.md` §2、§3 and `docs/to-be/rules/engineering.md`. Stop rules for Claude execution agents do not apply to you.
- Record proposals in Issues or PRs, not only in chat.

## Reporting
Never forward raw worker output; rewrite it per `docs/to-be/rules/writing.md`. When blocked, post the reason on the PR (or the Issue if no PR exists) and tell the developer.

## Prohibitions
- Pushing to `main`, force push, rebase, reset, `gh pr merge --admin`, merging `reviewer`-tier PRs.
- Editing files or switching branches in the main workspace (`git worktree list` line 1), and changing or deleting other worktrees or branches. Only the sync and cleanup in `docs/to-be/rules/workflow.md` §2 are allowed.
- `clasp push` and any Google-account operation.
- Changing test expectations to fit broken code; out-of-scope edits.
