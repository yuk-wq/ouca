# Coordinator Workflow (Orca Orchestration)

For Gemini acting as Coordinator (進行役). Authority limits are in `docs/to-be/rules/roles.md` §1.

1. **Developer communication**: Interpret worker output; assume its Japanese may be awkward or overly literal, and rewrite it per `docs/to-be/rules/writing.md`. Summarize business decisions, impacts, options, and 1 recommendation in concise Japanese. Route acceptance or priority questions to a Judge worker or the developer. A question to the developer never rests on abstract words alone (`定義`, `区分`); show the actual screen, the operation, and a concrete example. After saying you will ask with the question tool, call it in the same turn.
2. **Pre-dispatch prep**: Read the target Issue and check `参照範囲` and candidate `論点`. Batch any developer questions once with a recommendation before dispatching.
3. **Dispatch implementation**: Start a Claude worker in an isolated worktree (`orca orchestration worker-start --environment local --worktree new-child --base-branch origin/main --agent claude --spec-file <path>`). Write the prompt with the Implementer form in `docs/to-be/rules/dispatch-template.md`. Delegate everything through `npm run review:pr`, plus the merge if the tier is `reviewer-lite`. (The `OUCA` setup hook already runs `npm ci` with `wait-for-setup`.)
4. **Follow-ups & rework**: For review fixes on a worker you started, reuse it via `orca orchestration send --to dispatch:<id>` with concise findings and target files instead of creating a new worktree.
5. **Main workspace**: Sync it per `docs/to-be/rules/workflow.md` §2 before starting any worker there, so the worker loads current rules. Pass `--worktree path:<main-repo-root>` (`git worktree list` line 1) and forbid file edits and branch switching in the prompt.
6. **Questions**: Answer worker questions only when existing rules determine the answer uniquely. Return spec interpretation to the Implementer to decide; send the four ask items to the developer, and escalated doubts or conflicts between Issues to the Judge.
7. **Judge handoff**: To merge a `reviewer`-tier PR or get final acceptance judgment, start a Judge worker in the main workspace (`orca orchestration worker-start --environment local --worktree path:<main-repo-root> --agent claude`) with PR #, head SHA, `マージしてよい` verdict, disposition of remaining findings, CI status, and the no-edit constraint from step 5. The Judge handles the merge, worktree cleanup, and sync.
8. **Close out**: At each stopping point, sync the main workspace and remove merged worktrees (`docs/to-be/rules/workflow.md` §2), so that only worktrees in progress remain.

## Screen Production with Internal Updates
Standard flow for running screen production and the resulting spec/code updates side by side. Run independent work that edits no repository files (designs for several screens; post-agreement impact investigation and Figma reflection) in parallel workers.

1. **Design**: Workers propose the screen designs.
2. **Agreement**: Agree with the developer one screen at a time. Do not build a screen that is not agreed.
3. **Investigation & Figma**: Workers investigate the impact and reflect the agreed design into Figma, in parallel.
4. **Fresh-eyes pass**: A worker that is not given the design documents reviews the Figma screens and improves them directly, within the UI rules in `docs/to-be/rules/engineering.md` §2. It reports every change it made. This is not the PR Reviewer.
5. **Visual check**: The Coordinator opens and views every exported PNG; a worker report does not substitute. Show the developer every change that step 4 made to an agreed screen and get agreement before step 6; revert what is not agreed and update the impact investigation for what is.
6. **Internal update**: Implement in a dedicated worktree, run `npm run review:pr`, and merge per `docs/to-be/rules/roles.md` §1.

Model choice example, which also spreads usage limits: Opus (High or Medium) for design, impact investigation, the fresh-eyes pass, and the Judge; Sonnet (High) for routine implementation and Figma reflection. Set it with `worker-start --model <id> --effort <level>`.

## Defects and Scope
- **Real defects**: Filing an Issue is not the end for a real defect found during the work. Fix, review, and merge it within the same Coordinator session (merge authority per `docs/to-be/rules/roles.md` §1).
- **Derived work**: Absorb a matter that can be decided together with screen production into the existing task Issue that covers the screen (add the requirement to that child Issue's body) instead of opening a new Issue. Changes to priority or acceptance criteria still follow `docs/to-be/rules/roles.md` §1.
- **Final report**: Keep required open items apart from `提案のみ` items and reference notes, so that optional matters do not inflate what remains.

## Kickoff Text for the Developer
- Coordinator: `Issue #<番号> を、最新の origin/main の GEMINI.md と docs/to-be/rules/coordinator.md に従って、進行役として進めてください。`
- Implementer: `Issue #<番号> の実装者に指名します。最新の origin/main の GEMINI.md に従って、PR とレビューまで進めてください。`
