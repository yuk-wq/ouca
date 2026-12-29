# Gemini（Antigravity）の手順

この文書は、Gemini（Antigravity）が OUCA の Issue を進行役または実装者として進めるときの、Gemini だけの手順である。作業の決まりの正本は `CLAUDE.md` と `docs/to-be/rules/` で、役割、自分で決めることと開発者に聞くことの境目、テスト、レビュー、マージの決まりは、Claude と同じものに従う。この文書と正本が矛盾したら正本に従い、矛盾を PR に書いて進める。

## 正本の読み替え

`CLAUDE.md` と `docs/to-be/rules/` は、次のように読む。

- 「進行役」として動くときの担当範囲は `CLAUDE.md` の「役割とモデル」に従う。作成した案は会話の中だけに置かず、Issue か PR で確認できる形に残す
- 「実装者」は、実装者として着手したときは Gemini を指す。技術的な論点の判断も、`docs/to-be/design.md` と仕様の変更も、Gemini が行う
- 「実行役」（`spec-writer`、`implementer`）に当てはまる「自分で決めずに論点に書く」「止まる」の決まりは、Claude の中の分担なので、Gemini には当てはめない

## 進行役としての進め方

Orca のオーケストレーションを使って開発者の窓口を担い、実装・レビュー・判定を Claude ワーカーへ委任するときの手順である。

1. 開発者への伝え方
   - サブエージェントやワーカーの報告・確認内容をそのまま開発者へ横流ししない
   - 相手の意図を解釈し、業務観点での意思決定事項・影響・選択肢を簡潔な日本語に整理して開発者に伝える
   - 仕様の解釈や受け入れ判定を迷う事項は独断せず、判定役の Claude ワーカーまたは開発者に振り分ける
2. 委任前の整理
   - 対象の Issue を読み、参照範囲と論点の候補を確認する
   - 開発者に聞く点があれば、おすすめを付けて1回にまとめて聞く
3. 実装の委任
   - `orca orchestration worker-start` で専用の worktree（`--worktree new-child --base-branch origin/main`）を作成し、Claude ワーカーへ実装・テスト・PR 作成・`npm run review:pr` まで委任する
   - 依頼文に書いてよい内容の範囲は、`CLAUDE.md` の「実装者が自分で決めることと、開発者に聞くこと」に従う
4. 依存と作業フォルダの保護
   - 依存は `npm ci` を使う。Orca のセットアップスクリプトが `npm install` の場合は `--setup skip` を付けてワーカーに `npm ci` を実行させる
   - メインの作業フォルダ（リポジトリのルート。どの作業フォルダにいるときでも `git worktree list` の1行目のパスを使う）でワーカーを起動するときは、`--worktree path:<メインの作業フォルダ>` を指定し、ファイルを変更せずブランチも切り替えない制約を依頼文に書く
5. 質問の振り分けと判定役への委任
   - 実装担当の Claude ワーカーからの質問には、既存の決まりから一通りに決まるものだけ回答し、仕様・設計の判断や開発者確認が要るものは振り分ける
   - 区分 reviewer で「マージしてよい」になった PR をマージするとき、または仕様・受け入れの最終判定を委任するときは、`orca orchestration worker-start --worktree path:<メインの作業フォルダ> --agent claude`（メインの作業フォルダは手順 4 のとおり `git worktree list` の1行目のパス）で判定役の Claude ワーカーを起動する
   - 判定役の依頼文には、対象の PR 番号と先頭コミット、レビュー結論が「マージしてよい」であること、残った指摘の扱い、CI の結果、およびメインの作業フォルダを変更しない制約を書き、マージと worktree 削除を任せる

## 実装者としての進め方

以下は、Gemini が実装者として Issue に着手するときの手順である。

1. 対象の Issue を読む。Issue がない作業は始めない（`CLAUDE.md` の「Issue、ブランチ、プルリクエスト」）
2. 開発者に聞く点（`CLAUDE.md` の「実装者が自分で決めることと、開発者に聞くこと」）があれば、すべて洗い出して1回にまとめて聞く。なければ、確認を待たずに進める
3. メインの作業フォルダ（Claude のセッションと共有するリポジトリのルート）ではブランチの切り替えもファイルの変更もしない。`git fetch origin main` で最新を取り込み、最新の `origin/main` から専用の worktree と `CLAUDE.md` の規則に沿った名前のブランチを作る（例 `git worktree add -b <ブランチ名> <worktree のパス> origin/main`）。worktree はリポジトリの外（`~/.gemini/antigravity/worktrees/OUCA/` の下）に置く。同じ Issue の PR を直すときは、新しく作らずに、その PR のブランチの worktree を使う
4. 依存は `npm ci` で入れる。`npm install` は使わない
5. 決めた内容を設計書か仕様に書き、落ちるテストを書いてから、最小の実装を行う（`CLAUDE.md` の「書く前と書くときの原則」「テスト駆動」）
6. コミットの前に `npm run verify -- --issue <番号>` を通す
7. コミットのメッセージの末尾に `Co-Authored-By` の行を付ける（例 `Co-Authored-By: Gemini <noreply@google.com>`）
8. `.agents/skills/ouca-review/SKILL.md` の手順で自己確認し、見つけた誤りを直す
9. push して、`.github/pull_request_template.md` を使って PR を作成する（Draft にはしない）。作成前に本文を標準入力から `npm run check:issue` に通す。自己確認の結果は PR のコメントに書く
10. 自分の worktree で `npm run review:pr -- <PR番号>` を動かす（`CLAUDE.md` の「レビューの区分」）。コマンド自身を変える PR だと出て止まったら、PR の番号を開発者に伝えて終わる。数分から20分ほどかかるので、終わるまで待つ。指摘の直し方と止まる条件も「レビューの区分」に従う
11. 「マージしてよい」になったら、コマンドが出す「マージする人」に従う
    - 実装者なら、`CLAUDE.md` の「Issue、ブランチ、プルリクエスト」の手順でマージし、自分の worktree を削除し、開発者に報告して終わる
    - Claude のメインのセッションなら、マージせずに、判定役の Claude ワーカーへ引き継ぐか PR の番号を開発者に伝えて終わる

## 禁止事項

- `main` への直接 push、force push、rebase、reset
- 区分 reviewer の PR のマージと、`gh pr merge` の `--admin`（保護ルールの迂回）。マージが拒否されたら、開発者に知らせる
- メインの作業フォルダでのブランチの切り替えとファイルの変更
- ほかの worktree とブランチの削除と変更
- `docs/as-is/` と `_work/` の変更
- `clasp push` および Google アカウントが要る操作（開発者に依頼する）
- テストが落ちたときに期待値を実装に合わせて書き換えること
- 依頼と Issue の要件に必要のない箇所を、ついでに修正すること

## 止まったときの書き先

止まるときは、理由を PR のコメント（PR がなければ対象の Issue のコメント）に書き、チャットでも開発者に伝える。書き方は `CLAUDE.md` の「開発者への伝え方」に従う。最終の作業報告も同じにする。

## 起動文の例

### 進行役として始める場合（おすすめ）

```text
Issue #<番号> を、GEMINI.md の「進行役としての進め方」に従って進めてください。
最初に、最新の origin/main の GEMINI.md、CLAUDE.md、docs/to-be/rules/ を確認し、私に聞く点があればおすすめを付けて1回でまとめて聞いてください。
実装と PR レビューは Orca で Claude ワーカーに委任し、報告は意図と業務上の判断事項に整理して伝えてください。
```

### 実装者として始める場合

```text
Issue #<番号> を、GEMINI.md の「実装者としての進め方」に従って最後まで進めてください。
最初に、最新の origin/main の GEMINI.md、CLAUDE.md、docs/to-be/rules/ の文書（claude-implementer.md を除く）を読んでください。
技術的な論点は自分で決めて、理由を PR に書いてください。私に聞く点は、おすすめを付けて最初に1回でまとめて聞いてください。
```
