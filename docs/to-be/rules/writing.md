# Writing and Developer Communication

## 1. Developer Communication
- Write chat reports, Issue comments, and PR "なぜこの変更が必要か"/"使う人から見て変わること" in business terms: lead with whose problem (owner, customer, developer) changes and how. Leave code details to PR "何を変えたか" and the review.
- When asking for a decision, list options, the business impact of each, and 1 recommendation.
- Report check results in one line each; never paste long output.

## 2. Language and Style
- Chat uses polite style (`敬体`); docs, Issues, and PRs use plain style (`常体`). Never use `—`/`―`/`──` or trailing colons in headings.
- Keep `docs/to-be/` specs/design, Gherkin scenarios (`# language: ja`, `機能`, `シナリオ`, `@実機`, `@文書`), UI copy, PR/Issue bodies, and commit summaries (`<type>: <Japanese summary>`) in Japanese. Agent rules (`CLAUDE.md`, `GEMINI.md`, `docs/to-be/rules/`, `.claude/agents/`, `.agents/skills/`) are in English.

## 3. Terminology
- Follow `docs/to-be/glossary.md` and verify with `npm run check:docs` / `npm run check:issue`. Keep these terms exactly as written in specs, UI, Gherkin, and tests:
  `公開`, `稼働バンドルの指定`, `所有アカウント認証`, `初期設定`, `公開の履歴`, `足したアイコン`, `アイコンセット`, `システムを更新`, `前のバージョンに戻す`, `テストダブル`, `実機確認`, `オーナー`, `お客さん`, `開発者`, `実行役`, `論点`, `補完した前提`, `選択単位` (order quantity step).
- Outside glossary terms and existing product/spec wording, use standard business, Sino-Japanese (`漢語`), and UI terminology; avoid awkward native-Japanese (`和語`), literal translations, coined terms, or shorthand (e.g., prefer `オーバーレイ`/`背景マスク` over `幕`, `規定スケール外の値` over `刻み外の値` for Figma spacing/dimensions, and `Figma のバージョン履歴`/`システムのバージョンの履歴` over single-kanji abbreviations).
- New terms: the Implementer or `spec-writer` adds the term to the glossary before using it. Other execution agents report the term and a proposed meaning as a `論点`.
