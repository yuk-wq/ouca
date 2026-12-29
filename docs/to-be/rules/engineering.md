# Engineering Principles, Basis, TDD, and Checks

Canonical technical standards referenced by `CLAUDE.md` and `GEMINI.md`.

## 1. Four Coding Principles
Applies to Main, execution agents, and reviewers. (Skip assumption lists and step gates only when Main marks a trivial fix with zero behavior/rule change and non-`reviewer` tier.)
1. **Think before writing**: State assumed premises (`補完した前提`). Report ambiguity, simpler alternatives, or goal mismatches before coding. Execution agents must stop before editing (or immediately upon noticing) if ambiguity affects customer/owner UX, pricing, sheet schema, or GAS entrypoints; otherwise record `TODO(論点)` and continue.
2. **Simplicity first**: Do not add unrequested features, config, single-use abstractions, or impossible-state handlers. Always validate external inputs (`doPost` body, `google.script.run` args, sheet cells, Cache/Properties) unless prior validation or types already guarantee validity. Never sacrifice owner/customer usability for code simplicity.
3. **Scope discipline**: Every changed line must trace to the task/Issue. Do not reformat or refactor unrelated code. Delete unused symbols/files/scripts you made obsolete (`tsc` catches unexported symbols; check unused exports and `scripts/*.mjs` manually). Prefix unused params with `_` only for external signatures like GAS triggers.
4. **Verifiable goals**: Rewrite goals like "fix/add" as testable outcomes. For >=3 steps, define the check command/test per step and pass it before advancing. Preserve existing tests when refactoring.

## 2. Basis & UX Rules
- **Order of truth**: (1) Business requirement & `docs/to-be/admin-requirements.md`, (2) `docs/to-be/spec/`, (3) GAS behavior split into `検証済み` (`docs/to-be/spikes.md` item `結果` only, never `設計への影響`), `資料にある` (`docs/to-be/sources.md` ID; verify quoted text exists; check live pages with `npm run check:sources`), or `未確認`. Never rely on memory after conversation compaction.
- **GAS test doubles**: Document behaviors guaranteed identical to real GAS vs potential differences in `spec/` with `資料 <ID>`. Design logic to avoid depending on fragile GAS quirks whenever possible.
- **Customer UI & Usability**: Confirmed Figma designs (linked + dated in task `前提条件一覧`) override specs; unrecorded designs are draft. Never delete/replace existing Figma parts or add illustrations without asking the developer. Address owner/customer usability issues in the current Issue unless deferred for business reasons with a target Issue link. Leave zero `TODO(論点)` or placeholders at merge.

## 3. Test-Driven Development (TDD)
- Sequence: write failing test -> confirm failure -> write minimal passing implementation -> refactor while green. Never rewrite test expectations to fit broken code; raise a `論点` if the test contradicts design.
- **Schema/definition tests**: Test behavior and cross-file invariants (types, mocks, sheet definitions), not copied constant tables or comments (exceptions: scenario literal thresholds or critical UX defaults tested in 1 place).
- **Test hygiene**: Target 300-400 lines max per file; use boundary & representative inputs only; centralize exact UI/error message assertions in the message-formatting layer.
- **By layer**:
  - `src/shared/` & `src/client/domain/`: pure functions only, tested in Vitest.
  - `src/server/`: thin GAS API wrappers; keep logic pure on row arrays; stub GAS globals via `vi.stubGlobal`.
  - `src/client/`: test component behavior (not visual styling); put `// @vitest-environment happy-dom` on line 2 (line 1 is `// #<Issue>`).
  - `spikes/`: pure judgment/masking logic uses TDD; document outcome table in `spikes/<name>/DESIGN.md` before coding.
- **GAS-only scenarios**: Record verification steps in PR and add an acceptance checklist item referencing the source Issue (e.g., `T4-4（#29）から送られた確認`) to the target manual-verification Issue (`U-2（#71）`..`U-5（#74）`).

## 4. Automated Checks & Gherkin Traceability
Run `npm run verify -- --issue <N>` before committing or reporting (`typecheck`, `format:check`, `vitest`, `build`, `check:docs`, `check:todo`, `check:trace`).
- **Traceability (`npm run check:trace -- <N> [--markdown]`)**:
  - Test files bind to a default Issue via `// #<N>` on line 1 (only 1 ID; `/* ... */` is ignored). Switch Issue per block with `// #<N>` directly above `describe`/`it`/`test` (no blank/comment lines between; inner ID wins).
  - Test names must include `シナリオ: <name>` (or `シナリオアウトライン: <name>`).
  - Tag Issue scenarios `@実機` (GAS-only) or `@文書` (process/doc-only) on the line above `シナリオ:` only when unit tests cannot cover them.
- **Other checks**: `npm run check:docs` (docs/refs/glossary/dups), `npm run check:issue -- <N> [--comments]` (or stdin for PR bodies), `npm run check:todo`, `npm run check:sources`. Add or improve automated checks in `scripts/` whenever reviews catch repeatable mistakes.
