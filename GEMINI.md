# Gemini（Antigravity）で開発作業をするときの決まり

この文書は、Gemini（Antigravity）を使って OUCA の開発作業（実装、テスト、自己点検、ブランチ作成、コミット、push、PR の作成）を行うときの決まりである。作業の決まりの正本は `CLAUDE.md` であり、この文書と `CLAUDE.md` が矛盾したら、`CLAUDE.md` を優先し、作業を止めて論点を書く（書き先は「止まったときの書き先」）。

## AGENTS.md との関係

Antigravity はリポジトリ直下の `AGENTS.md` も自動で読み込む。ただし、`AGENTS.md` はデザイナーが Codex で T7-3 のアイコンの SVG を置く作業だけに適用する。開発タスクでは `AGENTS.md` の対象制限（`src/` などを触らない決まりや T7-3 専用のブランチ名）を適用せず、この文書と `CLAUDE.md` に従う。

## 役割

- Claude（メインのセッション）がタスク設計、設計の変更、取捨の判断、マージを担う。レビューは `npm run review:pr` が Claude のレビュー役を起動して行う
- Gemini（Antigravity）は対象 Issue の実装、テスト、自己点検、ブランチ作成、コミット、push、PR の作成、PR の前の自己確認（`ouca-review`）、PR のレビューの起動と指摘の修正を担う
- 言葉と人の呼び方は `docs/to-be/glossary.md` に従う

## 作業の進め方

1. 対象の Issue を読む。Issue がない作業は始めない（`CLAUDE.md` の「Issue、ブランチ、プルリクエスト」）
2. 作業を始める前に、触る予定のファイルと変更内容の一覧を示す
3. メインの作業フォルダ（Claude のセッションと共有するリポジトリのルート）ではブランチの切り替えもファイルの変更もしない。`git fetch origin main` で最新を取り込み、最新の `origin/main` から専用の worktree と `CLAUDE.md` の規則に沿った名前のブランチを作る（例 `git worktree add -b <ブランチ名> <worktree のパス> origin/main`）。worktree はリポジトリの外（`~/.gemini/antigravity/worktrees/OUCA/` の下）に置く。同じ Issue の PR を直すときは、新しく作らずに、その PR のブランチの worktree を使う。以降の作業はすべてその worktree の中だけで行う
4. 依存は `npm ci` で入れる。`npm install` は使わない
5. 実装とテストは `CLAUDE.md` の「書く前と書くときの原則」「テスト駆動」と `.claude/agents/implementer.md` に従う。先に落ちるテストを書いてから最小の実装を行い、解釈が分かれる点や設計不足は自分で決めずに論点として書く。止まる条件は `CLAUDE.md` の「書く前と書くときの原則」の 1 と、「テスト駆動」の Gemini の作業の条件に従う。依頼文がないときも、「テスト駆動」のその条件に当たれば、テストが落ちることを確認したところで止まって報告する。作業中の確認は変更に関わるテストファイルだけを実行し、全体の実行は手順 6 の `npm run verify` のみとする（`CLAUDE.md` の「文脈を小さく保つ」）
6. コミットの前に `npm run verify -- --issue <番号>` を通し、結果の行を報告に書く
7. コミットのメッセージは `CLAUDE.md` の「Issue、ブランチ、プルリクエスト」の形式に従い、末尾に `Co-Authored-By` の行を付ける（例 `Co-Authored-By: Gemini <noreply@google.com>`）
8. `git push -u origin <ブランチ名>` で push し、`.github/pull_request_template.md` を使って PR を作成する（Draft にはしない）。本文の `Closes` には対象 Issue の番号だけを書く。作成前に本文を標準入力から `npm run check:issue` に通し、違反がないことを確認する
9. PR を作る前に `.agents/skills/ouca-review/SKILL.md` の手順で自己確認し、PR を作ったら結果を PR のコメントに書く
10. PR を作った後に、自分の worktree で `npm run review:pr -- <PR番号>` を動かす（`CLAUDE.md` の「レビューの区分」）。区分はコマンドが決めて PR のコメントに書くので、PR の「レビューの区分」は空欄のまま残す
    - 「直してからマージ」なら、指摘をまとめて直して push し、もう一度動かす
    - 3回目でも「マージしてよい」にならないとき、「設計の判断が要る」のとき、指摘に従えないとき、終了コード 2 が続くときは止まり、PR のコメントに論点を書く
    - 作業の決まりとチェックツールを変える PR は、コマンドを動かさない（メインのセッションが動かす）。マージは Claude に委ねる

## 自己確認のサブエージェント運用

PR の前の自己確認は、Antigravity の `ouca-review` スキル（`.agents/skills/ouca-review/SKILL.md`）を使い、読み取り専用の `research` サブエージェント（`Model: "Gemini Neon (Medium)"`）で実行する。親エージェントが先に `git diff origin/main...HEAD` と `npm run verify`、`npm run check:trace` の結果を集めて渡す。PR のレビューはこの自己確認とは別に、手順 10 のコマンドで行う。

## 禁止事項

- `main` への直接 push、force push、rebase、reset、コンフリクトの独断での解消、マージ
- メインの作業フォルダでのブランチの切り替えとファイルの変更
- ほかの worktree とブランチの削除と変更
- `docs/as-is/` と `_work/` の変更
- `docs/to-be/design.md` の変更（変更が必要な場合は論点に書く）
- `clasp push` および Google アカウントが要る操作（開発者に依頼する）
- テストが落ちたときに期待値を実装に合わせて書き換えること
- 依存関係の無断での追加と更新
- Issue に書かれていないファイルのついで修正

## 止まったときの書き先

論点や判断に迷う点は、PR があれば PR に、PR がまだなければ対象 Issue のコメントに書く。止まるために空のコミットや余計な編集をしない。

あわせて、チャットでも開発者に1つずつ確認する。書き方は `CLAUDE.md` の「開発者への伝え方」に従い、業務の言葉で端的に、選択肢ごとの良い点・悪い点とおすすめを並べる。作業中のチャット報告と最終の作業報告も、`CLAUDE.md` の「開発者への伝え方」に従う。

## 起動文の例

```text
Issue #<番号> を実装してください。最初に最新の origin/main の GEMINI.md、CLAUDE.md、docs/to-be/rules/ の3つの文書を読んでください。
リポジトリ直下の AGENTS.md はデザイナーの Codex 作業向けなので、この開発タスクには適用しないでください。
最新の origin/main から専用の worktree を作って作業し、メインの作業フォルダやほかの worktree とブランチは変更しないでください。
作業の前に触る予定のファイルの一覧を出し、テスト駆動で実装と検証（npm run verify -- --issue <番号>）まで進めてください。GEMINI.md の手順 5 の止まる条件に当たるときは、そこで止まって報告してください。
コミット、push、既存の PR テンプレートを使った PR の作成と、PR ができた後の npm run review:pr -- <PR番号> によるレビュー（GEMINI.md の手順 10）まで行い、マージはしないでください。
判断に迷う点や設計の不足は自分で決めずに止まり、PR があれば PR に、なければ対象 Issue のコメントに論点として書いたうえで、チャットでも1つずつ確認してください。
```
