# OUCA Project Rules

Coffee bean ordering app (GAS + Google Sheets backend/admin, Vite + Preact on Cloudflare Pages for customer UI).
Always respond to the user in Japanese.

## Sources of Truth
- Design: `docs/to-be/design.md` | Specs: `docs/to-be/spec/` | Glossary: `docs/to-be/glossary.md`
- Plan & Dependencies: `docs/to-be/work-plan.md` | Task state: GitHub Issues (`yuk-wq/ouca`)
- Read-only (never edit): `docs/as-is/`, `_work/`

## Repository Map & Core Commands
- `src/shared/` pure domain logic | `src/client/` Preact UI (`domain/` pure) | `src/server/` GAS handlers | `src/loader/` GAS entrypoints & module loader
- `test/` verification tests | `scripts/` build, docs, review CLIs | `spikes/` tech spikes | `mock/` dummy data
- Targeted test: `npm test -- --reporter=dot <test-file>`
- Full gate (run before commit/report): `npm run verify -- --issue <N>`
- Spikes check (when editing `spikes/`, `src/loader/`, `src/shared/lock.ts`, or `docs/to-be/spec/validation.md`): `npm run test:spikes`
- PR review: `npm run review:pr -- <PR>` | Docs/Issue/PR lint: `npm run check:docs`, `npm run check:issue`

## Roles & Authority
- **Decider (開発者 / Developer)**: Customer/owner UX & wording, costs, external services/deps, immutable contracts (GAS entrypoints, loader protocol, `oauthScopes`, template), role-table adoption, role-experiment adoption, Judge proposals, changing prior developer decisions.
- **Judge (判定役 / Claude Main or Judge Worker)**: Spec interpretation, Issue order/priority, rule-change proposals, acceptance judgment, merging `reviewer`-tier PRs, recording decisions, adopting Coordinator proposals. Never prescribe implementation steps to implementers.
- **Coordinator (進行役 / Gemini)**: User communication, Issue breakdown/scope proposals, investigation, dispatch prompts, progress synthesis, question routing. Never finalize specs, priority, or acceptance criteria.
- **Implementer (実装者 / Claude or Gemini)**: Technical decisions (including Issue 論点), updating `design.md`/`spec/`, TDD implementation, PR creation, fixing findings, merging `reviewer-lite` PRs.
- **Reviewer**: Independent merge judgment via `npm run review:pr` without implementation history (`reviewer-lite` Sonnet / `reviewer` Opus, or `--by gemini` for `reviewer-lite`).
- **Auditor (Muse)**: On-demand investigation/proposals only.

## Self-Decision vs Ask Developer
- Decide autonomously unless an item affects: (1) undocumented customer/owner behavior or wording, (2) paid/external services or dependencies, (3) immutable contracts (GAS entrypoints, loader/module protocol, `oauthScopes`, template), or (4) an existing developer decision.
- Record decisions in `design.md` or `spec/`, and explain chosen/rejected options in the PR.
- Ask developer questions in one batch with a concrete recommendation; proceed on independent work while waiting.
- Dispatch prompts must omit implementation instructions; pass only Issue #, unrecorded developer decisions, and workspace constraints (`worktree`, `npm ci`).

## Mandatory Rules
- **Context hygiene**: Read only parent Issue (`次の一手`, `決定済み事項`), child Issue body, unreflected decision comments, and listed `参照範囲` (`design.md` by `§` only). Pass paths/sections, never paste file bodies or long logs. Start a new session per Issue.
- **Basis & UX**: Prioritize `業務要件/目的` > `docs/to-be/spec/` > `GAS動作` (`検証済み` in `docs/to-be/spikes.md` / `資料 <ID>` in `docs/to-be/sources.md` / `未確認`; never cite memory). Customer UI follows confirmed Figma designs over specs; ask developer before deleting/replacing existing Figma parts or adding illustrations. Owner is non-technical: prioritize usability over implementation convenience.
- **Principles & TDD**: List assumed premises (`補完した前提`); Claude execution agents stop on ambiguity affecting UX, pricing, sheet schema, or GAS entrypoints (`docs/to-be/rules/engineering.md` §1). Keep changes simple and strictly within scope; validate all external inputs; write failing tests first; leave zero `TODO(論点)` or placeholders at merge.
- **Developer Communication**: Write chat reports, Issue comments, and PR "なぜこの変更が必要か"/"使う人から見て変わること" in business terms: lead with whose problem (owner, customer, developer) changes and how; list options, business impacts, and 1 recommendation when asking for decisions.
- **Safety**: Never touch production sheets or PII (dummy data/mocks only). Run `clasp push` only to the developer test script; never create production deploy commands. Delegate Google-account actions (`clasp login`, script approval/execution, sheet creation) to the developer with exact steps.
- **Language & Domain Invariants**:
  - Always respond to the user in Japanese (polite style `敬体` in chat; plain style `常体` in docs/Issues/PRs, no `—`/`―`/`──` or trailing colons in headings).
  - Keep `docs/to-be/` specs/design, Gherkin scenarios (`# language: ja`, `機能`, `シナリオ`, `@実機`, `@文書`), UI copy, PR/Issue bodies, and commit summaries (`<type>: <Japanese summary>`) in Japanese.
  - Preserve glossary terms (`docs/to-be/glossary.md`: e.g., `公開`, `稼働バンドルの指定`, `所有アカウント認証`, `オーナー`, `お客さん`, `開発者`) and verify with `npm run check:docs` / `npm run check:issue`.
  - Outside glossary terms and existing product/spec wording (such as order-quantity `刻み`), use standard business, Sino-Japanese (`漢語`), and UI terminology; avoid awkward native-Japanese (`和語`), literal translations, coined terms, or shorthand (e.g., prefer `オーバーレイ`/`背景マスク` over `幕`, `規定スケール外の値` over `刻み外の値` for Figma spacing/dimensions, and `Figma のバージョン履歴`/`システムのバージョンの履歴` over single-kanji abbreviations).
  - Chat reports: keep progress brief; final report must cover (1) what was done, (2) user/business outcome, (3) open blockers, (4) recommended next action.

## Detailed Rules (Read Only When Relevant)
- `docs/to-be/rules/workflow.md`: Issue/branch/PR/merge/worktree lifecycle, canonical doc map, Claude/Gemini implementer sub-workflows, `.claude/agents/`.
- `docs/to-be/rules/engineering.md`: 4 coding principles, TDD rules, layer test strategy, Gherkin trace tags, GAS basis citation rules, `verify` checks.
- `docs/to-be/rules/review.md`: `npm run review:pr` tiers/rules, review criteria 1-9, context-saving rules.
- `docs/to-be/rules/dispatch-template.md`: Standard Coordinator/Main -> Worker dispatch & report schema.
