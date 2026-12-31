# OUCA

コーヒー豆注文アプリの再構築。管理はスプレッドシートと GAS のまま、お客さん向けの画面は Cloudflare Pages に置いて作り直し、拡張性を持たせる。画面のデザインは、開発者の依頼でデザイナーが Figma で作り、採否は開発者が決める。

- 現行サイト: オーナーの GAS のデプロイ（URL は書かない）

## フォルダ

```
OUCA/
  docs/
    as-is/    【現行】作り直す前のサイトの解析。新しい設計の根拠として残す。更新しない
    to-be/    【新設計】作り直した後の姿。実装はここに従う
      spec/   実装できる粒度の仕様（データモデル、スプレッドシート構成、検証規則など）
  src/        コード。shared/（画面とサーバー共通）、client/（Vite + Preact の画面）、server/（GAS）
  test/       ビルド結果（dist/）、入口の一覧、型と定義、文書の確認（check-docs）のテスト
  scripts/    ビルド、テスト用スクリプトへの送信、文書の確認（check-docs）
  mock/       手元で画面を確認するためのダミーのデータ（catalog.json）
  spikes/     技術検証（フェーズ1）のコードと設計
  _work/      Claude の作業用（解析の証拠、レビューの記録）。読まなくてよい
  .claude/agents/   実行役（Sonnet）、レビュー役（Sonnet と Opus）、調査役（Haiku）のエージェント定義
  .agents/skills/   Gemini（Antigravity）用のスキル（レビュー手順など）
  .github/    CI、Issue と PR のテンプレート
  CLAUDE.md   毎回の作業で必須の決まりと、詳細（docs/to-be/rules/）を読む時期
  GEMINI.md   Gemini（Antigravity）で開発作業をするときの決まり（CLAUDE.md を正本とする）
```

実装を進めると `assets/` が増え、ビルドすると `dist/` ができる（`docs/to-be/design.md` §4.5）。

## コマンド

`npm run dev`、`npm test`、`npm run build`、`npm run push:test` など。内容は `docs/to-be/delivery-flow.md` §6.1。`npm run typecheck` で型、`npm run format:check` で書式を確認する。`push:test` を使う前に、`.clasp.test.example.json` を `.clasp.test.json` にコピーし、テスト用スクリプトの ID を書く。

## 文書

文書ごとの役割と、どれが何の正本かは `docs/to-be/rules/workflow.md` §1 にある。作業は `docs/to-be/work-plan.md` と GitHub の Issue から始める。

## 出典

`docs/to-be/rules/engineering.md` §1 の4つの原則は、andrej-karpathy-skills（MIT）の4つの原則を、このプロジェクトの言葉に直したものである。
