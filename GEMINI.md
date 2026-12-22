# Gemini（Antigravity）が実装者のときの手順

この文書は、Gemini（Antigravity）が OUCA の Issue を実装者として進めるときの、Gemini だけの手順である。作業の決まりの正本は `CLAUDE.md` と `docs/to-be/rules/` で、役割、自分で決めることと開発者に聞くことの境目、テスト、レビュー、マージの決まりは、Claude が実装者のときと同じものに従う。この文書と正本が矛盾したら正本に従い、矛盾を PR に書いて進める。

## AGENTS.md との関係

Antigravity はリポジトリ直下の `AGENTS.md` も自動で読み込む。ただし、`AGENTS.md` はデザイナーが Codex で T7-3 のアイコンの SVG を置く作業だけに適用する。開発タスクでは `AGENTS.md` の対象制限（`src/` などを触らない決まりや T7-3 専用のブランチ名）を適用しない。

## 正本の読み替え

`CLAUDE.md` と `docs/to-be/rules/` は、次のように読む。

- 「実装者」は Gemini を指す。技術的な論点の判断も、`docs/to-be/design.md` と仕様の変更も、Gemini が行う
- 「実行役」（`spec-writer`、`implementer`）に当てはまる「自分で決めずに論点に書く」「止まる」の決まりは、Claude の中の分担なので、Gemini には当てはめない

## 作業の進め方

1. 対象の Issue を読む。Issue がない作業は始めない（`CLAUDE.md` の「Issue、ブランチ、プルリクエスト」）
2. 開発者に聞く点（`CLAUDE.md` の「実装者が自分で決めることと、開発者に聞くこと」）があれば、すべて洗い出して1回にまとめて聞く。なければ、確認を待たずに進める
3. メインの作業フォルダ（Claude のセッションと共有するリポジトリのルート）ではブランチの切り替えもファイルの変更もしない。`git fetch origin main` で最新を取り込み、最新の `origin/main` から専用の worktree と `CLAUDE.md` の規則に沿った名前のブランチを作る（例 `git worktree add -b <ブランチ名> <worktree のパス> origin/main`）。worktree はリポジトリの外（`~/.gemini/antigravity/worktrees/OUCA/` の下）に置く。同じ Issue の PR を直すときは、新しく作らずに、その PR のブランチの worktree を使う
4. 依存は `npm ci` で入れる。`npm install` は使わない
5. 決めた内容を設計書か仕様に書き、落ちるテストを書いてから、最小の実装を行う（`CLAUDE.md` の「書く前と書くときの原則」「テスト駆動」）
6. コミットの前に `npm run verify -- --issue <番号>` を通す
7. コミットのメッセージの末尾に `Co-Authored-By` の行を付ける（例 `Co-Authored-By: Gemini <noreply@google.com>`）
8. `.agents/skills/ouca-review/SKILL.md` の手順で自己確認し、見つけた誤りを直す
9. push して、`.github/pull_request_template.md` を使って PR を作成する（Draft にはしない）。作成前に本文を標準入力から `npm run check:issue` に通す。自己確認の結果は PR のコメントに書く
10. 自分の worktree で `npm run review:pr -- <PR番号>` を動かす（`CLAUDE.md` の「レビューの区分」）。コマンド自身を変える PR だと出て止まったら、PR の番号を開発者に伝えて終わる。数分から20分ほどかかるので、終わるまで待つ。指摘の直し方と止まる条件も同じ節に従う
11. 「マージしてよい」になったら、コマンドが出す「マージする人」に従う
    - 実装者なら、`CLAUDE.md` の「Issue、ブランチ、プルリクエスト」の手順でマージし、自分の worktree を片付け、開発者に報告して終わる
    - Claude のメインのセッションなら、マージせずに、PR の番号を開発者に伝えて終わる

## 禁止事項

- `main` への直接 push、force push、rebase、reset
- 区分 reviewer の PR のマージと、`gh pr merge` の `--admin`（保護ルールの迂回）。マージが拒否されたら、開発者に知らせる
- メインの作業フォルダでのブランチの切り替えとファイルの変更
- ほかの worktree とブランチの削除と変更
- `docs/as-is/` と `_work/` の変更
- `clasp push` および Google アカウントが要る操作（開発者に依頼する）
- テストが落ちたときに期待値を実装に合わせて書き換えること
- Issue に書かれていないファイルのついで修正

## 止まったときの書き先

止まるときは、PR があれば PR に、PR がまだなければ対象 Issue のコメントに理由を書き、チャットでも開発者に伝える。書き方は `CLAUDE.md` の「開発者への伝え方」に従う。最終の作業報告も同じにする。

## 起動文の例

```text
Issue #<番号> を、GEMINI.md の「作業の進め方」に従って最後まで進めてください。
最初に、最新の origin/main の GEMINI.md、CLAUDE.md、docs/to-be/rules/ の文書（claude-implementer.md を除く）を読んでください。AGENTS.md はこのタスクには適用しません。
技術的な論点は自分で決めて、理由を PR に書いてください。私に聞く点は、おすすめを付けて最初に1回でまとめて聞いてください。
```
