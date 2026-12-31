# Standard Dispatch & Report Template

Pick the form by recipient. Reference rule files by path/`§`; never copy rule prose.

## To an Implementer (Judge or Coordinator -> Claude worker or appointed Gemini)
Write only these 3 items. Never prescribe files to change, implementation steps, or stop gates.
1. **Issue #**
2. **Developer decisions not yet recorded** in the Issue, design, or specs
3. **Workspace constraints** (whether the Coordinator started this worker, which decides who merges per `docs/to-be/rules/roles.md` §1; worktree path, `npm ci`, main workspace off-limits)

## To an Execution Agent (Claude Main -> `.claude/agents/`)
Write all 7 items.
1. **Task & Goal**: Task ID, Issue #, business goal, and owner/customer UX impact (if any).
2. **Files to Read**: Exact paths and `§` sections (Issue body, `docs/to-be/design.md` `§...`, `docs/to-be/spec/*.md`, existing code). Never paste file bodies. Execution agents cannot call `scout`, so locate the files first.
3. **Deliverables & Assumed Premises**: Target files/changes plus any `補完した前提` resolved by Main.
4. **Constraints**: Design rules, read-only/off-limits paths (`docs/as-is/`, `_work/`), workspace constraints.
5. **Acceptance Criteria & Verification**:
   - Checkable criteria from the Issue.
   - Exact Gherkin scenario names to embed in test names (`シナリオ: ...`).
   - Per-step verification commands (for >=3 steps).
   - Final gate: `npm run verify -- --issue <N>` (plus `npm run test:spikes` if applicable).
6. **Report Format**: The report below (or the one in `.claude/agents/*.md`).
7. **Stop Gates & Review Tier**: State whether to stop at premise stage or test stage (+ reason), and predicted review tier (`reviewer` or `reviewer-lite`). When using both gates, dispatch in the order premises, tests, implementation; drop the premise gate and state the settled premises in later prompts.

## Expected Report
- Changed/created files list
- Pass/fail per acceptance criterion
- TDD proof: test list (`npm run check:trace -- <N>`) and failing output summary before implementation
- `npm run verify -- --issue <N>` 1-line summary per step
- Assumed premises, open `論点`, and `TODO(論点)` locations (if any)
- Required developer Google-account steps (if any)
- Implementer workers also report PR #, head SHA, review verdict, disposition of remaining findings, and CI status
