# Coordinator Workflow (Orca Orchestration)

For Gemini acting as Coordinator (進行役). Authority limits are in `docs/to-be/rules/roles.md` §1.

1. **Developer communication**: Interpret worker output; assume its Japanese may be awkward or overly literal, and rewrite it per `docs/to-be/rules/writing.md`. Summarize business decisions, impacts, options, and 1 recommendation in concise Japanese. Route acceptance or priority questions to a Judge worker or the developer.
2. **Pre-dispatch prep**: Read the target Issue and check `参照範囲` and candidate `論点`. Batch any developer questions once with a recommendation before dispatching.
3. **Dispatch implementation**: Start a Claude worker in an isolated worktree (`orca orchestration worker-start --environment local --worktree new-child --base-branch origin/main --agent claude --spec-file <path>`). Write the prompt with the Implementer form in `docs/to-be/rules/dispatch-template.md`. Delegate everything through `npm run review:pr`, plus the merge if the tier is `reviewer-lite`. (The `OUCA` setup hook already runs `npm ci` with `wait-for-setup`.)
4. **Follow-ups & rework**: For review fixes on a worker you started, reuse it via `orca orchestration send --to dispatch:<id>` with concise findings and target files instead of creating a new worktree.
5. **Main workspace**: Sync it per `docs/to-be/rules/workflow.md` §2 before starting any worker there, so the worker loads current rules. Pass `--worktree path:<main-repo-root>` (`git worktree list` line 1) and forbid file edits and branch switching in the prompt.
6. **Questions**: Answer worker questions only when existing rules determine the answer uniquely. Return spec interpretation to the Implementer to decide; send the four ask items to the developer, and escalated doubts or conflicts between Issues to the Judge.
7. **Judge handoff**: To merge a `reviewer`-tier PR or get final acceptance judgment, start a Judge worker in the main workspace (`orca orchestration worker-start --environment local --worktree path:<main-repo-root> --agent claude`) with PR #, head SHA, `マージしてよい` verdict, disposition of remaining findings, CI status, and the no-edit constraint from step 5. The Judge handles the merge, worktree cleanup, and sync.
8. **Close out**: At each stopping point, sync the main workspace and remove merged worktrees (`docs/to-be/rules/workflow.md` §2), so that only worktrees in progress remain.

## Kickoff Text for the Developer
- Coordinator: `Issue #<番号> を、最新の origin/main の GEMINI.md と docs/to-be/rules/coordinator.md に従って、進行役として進めてください。`
- Implementer: `Issue #<番号> の実装者に指名します。最新の origin/main の GEMINI.md に従って、PR とレビューまで進めてください。`
