# 文書の一覧と正本の決まり

この文書は `CLAUDE.md` の一部である。

## ドキュメント一覧

- `docs/to-be/design.md`: 設計の正本。変えるのは実装者（「役割とモデル」）で、Claude の実行役は変えない
- `CLAUDE.md`: 常に適用する作業の決まりと、詳細を読む時期
- `docs/to-be/rules/`: 特定の作業のときだけ読む決まり
- `docs/to-be/glossary.md`: 用語集。用語の定義の正本。各文書と実行役はこの定義に従う
- `docs/to-be/delivery-flow.md`: 受け渡し、更新、テスト環境の流れ
- `docs/to-be/admin-requirements.md`: 管理画面（Web ページ）の要件定義。決まった内容は design.md に書き戻す
- `docs/to-be/work-plan.md`: ワークプラン（フェーズ、タスクと担当と Issue の対応、依頼文の型、開発者とオーナーに決めてもらうこと）。タスクの中身と状態は GitHub の Issue で管理する
- `docs/to-be/spec/`: 実装できる粒度の仕様
- `docs/to-be/spikes.md`: 技術検証の結果。「検証済み」の根拠の元
- `docs/to-be/sources.md`: 公式資料の根拠一覧（URL、節、取得日、原文の一文）。「資料にある」の根拠の元
- `GEMINI.md`: Gemini（Antigravity）が実装者のときの、Gemini だけの手順。役割と、自分で決めるか開発者に聞くかの区別は、 `CLAUDE.md` に従う。作業の決まりを変えたら `GEMINI.md` も合わせる
- `docs/as-is/` と `_work/`: 作り直す前のサイトの解析、解析の証拠とレビューの記録。読むだけで更新しない

### 何をどこに書くか（正本の対応表）

ここにある種類の内容は、正本にだけ書き、ほかには転記せずにリンクで指す。

| 種類 | 正本 |
|---|---|
| 決まり（作業のやり方） | `CLAUDE.md` と `docs/to-be/rules/` |
| 現在地（フェーズの目的、決定済み事項へのリンク、次の一手） | 親の Issue |
| タスクの内容（目的、要件、受け入れ基準、前提条件一覧、参照範囲） | 子の Issue の本文 |
| 経緯（検討の過程、途中の報告） | Issue のコメント |
| 仕様（データモデル、スプレッドシート構成、API、検証規則） | `docs/to-be/spec/` |
| 設計 | 設計書（`docs/to-be/design.md`）の節 |
| お客さんの画面のデザイン | Figma（開発者が確定したもの。確定の記録は、デザインを実装するタスクの Issue の「前提条件一覧」） |
| 順序（タスクの依存の向き） | `docs/to-be/work-plan.md` |
