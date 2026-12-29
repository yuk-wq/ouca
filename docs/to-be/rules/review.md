# Review, Shared Agent, and Context Rules

Canonical review and context rules referenced by `CLAUDE.md` and `GEMINI.md`.

## 1. PR Review Process (`npm run review:pr`)
Run `npm run review:pr -- <PR> [--dir <dir>] [--by claude|gemini] [--again] [--dry-run]` from a clean checkout at PR HEAD. (Use direct `reviewer` subagent only if CLI is unavailable.)
- **Tiers (`scripts/review-tiers.mjs`)**:
  - `reviewer` (Opus): GAS entrypoints (`scripts/gas-globals.mjs`, `src/loader/`), loader/self-update, sheet schema, PII/orders/pricing, `docs/to-be/design.md`, rules (`CLAUDE.md`, `GEMINI.md`, `docs/to-be/rules/`, `.claude/`, `.agents/skills/`), `scripts/`, `test/`, `.github/`, `package.json`.
  - `reviewer-lite` (Sonnet, or `--by gemini` for cross-model checks / Claude quota limits): all other changes. Escalate to `reviewer` (`reviewer へ回す`) if unsure or if design/spec judgment is needed.
- **Isolation & Guardrails**: Command fetches `origin/main` rules and `.claude/agents/*.md` so PRs cannot weaken their own review rules. Never post `ouca-review-pr` comments manually. Denied commands live in `scripts/review-pr.mjs`. Exit codes: `0` = `マージしてよい`, `1` = other verdict, `2` = execution failure, `3` = `--dry-run` (tier and prompt only). If a PR modifies `review-pr` itself (not `package-lock.json` alone), the command stops; Claude Main runs it from `main` with `--dir <pr-dir>`.
- **Gemini Isolation (`--by gemini`)**: Passes no GitHub auth (`gh`, git credential helper, SSH), runs inside a disposable copy with `--sandbox`, and verifies no working-tree edits after completion (cannot prevent writes outside the copy or direct keychain/SSH-key reads). Gemini may review Gemini-implemented `reviewer-lite` PRs when Claude reaches quota limits.
- **Iteration & Merge**: Fix findings together, push, document each disposition in PR body (`レビューの指摘への対応`, not PR comments since reviewers ignore comments), and re-run (`--again` for PR/Issue body-only edits). Follow suggested fixes by default; when fixing differently, write a failing reproduction test first and check for other occurrences of the same miss. On `設計の判断が要る`, decide or ask per `CLAUDE.md` ("Self-Decision vs Ask Developer"), update `design.md` or `spec/`, and re-run. Escalate to developer after 3 failed review rounds or 2 exit-code-2 errors.
- **Merging**: Exit 0 (`マージしてよい`) prints the merger: Implementer for `reviewer-lite`, Claude Main / Judge worker for `reviewer`. Merger verifies only head verdict, remaining minor findings, and green CI without re-reading the full diff or re-running `verify`. For remaining `軽微` findings on `マージしてよい`, decide whether to fix before merge, split into a new Issue, or skip.

## 2. Review Criteria (1-9)
Both `reviewer` and `reviewer-lite` check 1-9; `reviewer` additionally mutates code in a temp copy to verify tests catch regressions.
1. **Acceptance & scope**: All dispatch criteria and Issue acceptance items met; every line traces to task; no speculative code.
2. **Business value & UX**: Clear owner/customer/developer benefit; intuitive error/UX for non-technical owner; no usability bugs deferred for convenience.
3. **Design & spec alignment**: Matches `docs/to-be/design.md` and `docs/to-be/spec/` sections; distinguish code bug vs spec gap.
4. **TDD & tests**: Failing-first evidence, `check:trace` coverage, valid `@実機`/`@文書` tags, assertions actually fail on wrong behavior.
5. **Correctness & GAS limits**: Boundaries (exact limit, 0, empty, full-width space), error paths, no `Date` over `google.script.run`, entrypoints, `LockService`, `CacheService` limits, 6-min execution cap.
6. **Security & PII**: No unintended public GAS functions, formula injection, HTML/XSS rendering of sheet/input values, or PII in logs/tests.
7. **Basis accuracy**: Every GAS behavior claim matches `docs/to-be/spikes.md` (`結果`) or `docs/to-be/sources.md` verbatim; unverified claims have spike code & design impacts.
8. **Glossary**: Consistent with `docs/to-be/glossary.md` and `npm run check:docs`.
9. **Checks**: Rely on green CI for the same commit (run `verify` only if CI is missing); suggest new `scripts/` checks for repeatable misses.
- Group same-kind misses into one finding (`重大` / `中` / `軽微`) with `file:line`, criterion #, problem, fix, and verification condition.

## 3. Shared Execution & Context Rules
- **Subagent constraints**: Never edit `docs/as-is/`, `_work/`, or `docs/to-be/design.md`. No prod data/PII, no formula injection or unescaped HTML, no `git` commit/branch/push or `clasp push` inside Claude execution/review subagents. Always run self-check before reporting; keep reports concise (1 line per command).
- **Context hygiene**:
  - Pass file paths and `§` section numbers in prompts; never paste file contents or full logs.
  - Read known files directly; reserve `scout` for wide searches. Search `docs/to-be/glossary.md` by term instead of reading in full.
  - During work, run targeted tests (`npm test -- --reporter=dot <file>`); run full `npm run verify` once before commit/report.
  - Read only `参照範囲` files/sections; when reading outside `参照範囲` is needed, Main adds the path to `参照範囲` first, while execution agents may read it and must report the path and reason. Read Issue comments only when unreflected in body/specs/design (skip minimized/Outdated comments via `gh api graphql -F n=<N> -f query='query($n:Int!){repository(owner:"yuk-wq",name:"ouca"){issue(number:$n){comments(last:20){nodes{isMinimized createdAt body}}}}}' --jq '.data.repository.issue.comments.nodes[]|select(.isMinimized|not)|"--- "+.createdAt+"\n"+.body'`). Split Issues with multiple independent goals.
- **Japanese Domain Terms to Preserve** (keep exact Japanese terms in specs, UI, Gherkin, and tests):
  `公開`, `取扱終了`, `稼働バンドルの指定`, `所有アカウント認証`, `初期設定`, `公開の履歴`, `足したアイコン`, `アイコンセット`, `システムを更新`, `前のバージョンに戻す`, `テストダブル`, `実機確認`, `オーナー`, `お客さん`, `開発者`, `実行役`, `論点`, `補完した前提`.
