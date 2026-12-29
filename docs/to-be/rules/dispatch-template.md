# Standard Dispatch & Report Template

Use this structure when delegating tasks (Claude Main -> `.claude/agents/`, or Gemini Coordinator -> Orca Claude worker). Reference rule files by path/`§`; never copy rule prose.

## Dispatch Prompt Schema
1. **Task & Goal**: Task ID, Issue #, business goal, and owner/customer UX impact (if any).
2. **Files to Read**: Exact paths and `§` sections (Issue body, `docs/to-be/design.md` `§...`, `docs/to-be/spec/*.md`, existing code). Never paste file bodies.
3. **Deliverables & Assumed Premises**: Target files/changes plus any `補完した前提` resolved by Main/Coordinator. (For Coordinator -> Implementer, never prescribe implementation steps.)
4. **Constraints**: Design rules, read-only/off-limits paths (`docs/as-is/`, `_work/`), workspace constraints (worktree path, `npm ci`).
5. **Acceptance Criteria & Verification**:
   - Checkable criteria from the Issue.
   - Exact Gherkin scenario names to embed in test names (`シナリオ: ...`).
   - Per-step verification commands (for >=3 steps).
   - Final gate: `npm run verify -- --issue <N>` (plus `npm run test:spikes` if applicable).
6. **Report Format**: Require the concise structured report defined below (or in `.claude/agents/*.md`).
7. **Stop Gates & Review Tier**: State whether to stop at premise stage or test stage (+ reason), and predicted review tier (`reviewer` or `reviewer-lite`).

## Expected Worker / Execution Report
- Changed/created files list
- Pass/fail per acceptance criterion
- TDD proof: test list (`npm run check:trace -- <N>`) and failing output summary before implementation
- `npm run verify -- --issue <N>` 1-line summary per step
- Assumed premises, open `論点`, and `TODO(論点)` locations (if any)
- Required developer Google-account steps (if any)
