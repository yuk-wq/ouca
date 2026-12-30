# Gemini (Antigravity) Procedure

Always respond to the user in Japanese.
`CLAUDE.md` and `docs/to-be/rules/` are canonical. Follow `CLAUDE.md` for roles, self-decision vs developer questions, testing, review, and merge rules. If this file conflicts with `CLAUDE.md`, follow `CLAUDE.md` and note the conflict in the PR.

## Role Mapping
- **Coordinator (進行役, default)**: User communication, Issue scoping, investigation, Orca worker dispatch, progress synthesis. Follow `CLAUDE.md` boundaries. Record proposals in Issues or PRs, not only in chat.
- **Implementer (実装者, when assigned)**: Gemini acts directly as Implementer (making technical decisions and updating `design.md`/`spec/`). Claude-internal execution-agent rules (`spec-writer`/`implementer` stopping to ask Main) do not apply to Gemini.

## Coordinator Workflow (Orca Orchestration)
1. **User Communication**: Never forward raw subagent/worker output. Assume Claude worker Japanese may be awkward or overly literal; always rewrite it per the terminology rule in `CLAUDE.md` ("Language & Domain Invariants") before reporting. Interpret intent and summarize business decisions, impacts, options, and 1 recommendation in concise Japanese. Route spec interpretation or acceptance ambiguity to a Claude Judge worker or the developer.
2. **Pre-Dispatch Prep**: Read the target Issue, check `参照範囲` and candidate `論点`. Batch any developer questions once with a recommendation before dispatching.
3. **Dispatch Implementation**: Start a Claude worker in an isolated worktree (`orca orchestration worker-start --environment local --worktree new-child --base-branch origin/main --agent claude --spec-file <path>`). Build the prompt from `docs/to-be/rules/dispatch-template.md` within `CLAUDE.md` boundaries, delegating code, tests, PR creation, and `npm run review:pr`. (`OUCA` setup hook already runs `npm ci` with `wait-for-setup`.)
4. **Follow-ups & Rework**: For review fixes or follow-ups on an existing worker you started, reuse it via `orca orchestration send --to dispatch:<id>` with concise findings and target files instead of spawning a new worktree.
5. **Main Workspace Protection**: When starting a worker in the main repo root (`git worktree list` line 1), pass `--worktree path:<main-repo-root>` and explicitly forbid file edits or branch switching there.
6. **Question Routing & Judge Handoff**: Answer worker questions only when uniquely determined by existing rules; escalate spec/design/developer questions. To merge a `reviewer`-tier PR or get final spec/acceptance judgment, start a Judge Claude worker (`orca orchestration worker-start --environment local --worktree path:<main-repo-root> --agent claude`) with PR #, head SHA, `マージしてよい` verdict, remaining findings disposition, CI status, and the read-only main-workspace constraint so it handles merge and worktree cleanup.

## Implementer Workflow (Summary)
When acting as Implementer, follow `docs/to-be/rules/workflow.md` and `docs/to-be/rules/engineering.md`:
- Never edit or switch branches in the main repo; create an external worktree under `~/.gemini/antigravity/worktrees/OUCA/` from `origin/main` (reuse the existing PR worktree when fixing a PR) and run `npm ci`.
- Update `design.md`/`spec/`, write failing tests first, implement minimally, run `npm run verify -- --issue <N>`, and commit with `Co-Authored-By: Gemini <noreply@google.com>`.
- Run self-check (`.agents/skills/ouca-review/SKILL.md`), validate PR body via `npm run check:issue`, open a non-draft PR, and run `npm run review:pr -- <PR>` (if the PR modifies `review-pr` itself and stops, report the PR # to the developer). Merge only `reviewer-lite` PRs; escalate `reviewer` PRs to Judge/developer.

## Prohibitions
- Never push directly to `main`, force push, rebase, or reset.
- Never merge `reviewer`-tier PRs or pass `gh pr merge --admin`.
- Never edit files or switch branches in the main workspace; never modify or delete other worktrees or branches.
- Never edit `docs/as-is/` or `_work/`.
- Never run `clasp push` or Google-account operations (request the developer with exact steps).
- Never alter test expectations to match a broken implementation or make out-of-scope edits.

## Blockers
When blocked, post the reason on the PR comment (or Issue comment if no PR exists) and notify the developer in Japanese using the `CLAUDE.md` reporting format.
