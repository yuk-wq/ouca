# 文脈を小さく保つ決まり

この文書は `CLAUDE.md` の一部である。

## 文脈を小さく保つ

- 依頼文では、読むものをパスと節の番号で渡し、本文を貼らない
- 場所のわかっているファイルは直接読む。場所を探す広い検索だけを scout に任せ、その結果で読む範囲を絞る
- 用語集は、使う語を検索して確認する。全文を毎回読まない。書き方と用語の確認は `npm run check:docs` に任せる
- テストは短い出力で動かす。作業中は変更に関係するテストだけを実行し（`npm test -- --reporter=dot <対象のテストファイル>`）、全件の実行はコミットと報告の前の `npm run verify` の1回に絞る。技術検証（`spikes/`）のテストは `npm test` と `npm run verify` に含めない。`spikes/` か、`spikes/` のテストが読むファイル（`src/loader/`、`src/shared/lock.ts`、`docs/to-be/spec/validation.md`）を変えたときは、報告とコミットの前に `npm run test:spikes` も動かす
- メインのセッションも、開発者への報告と PR の本文に長いログを貼らない。結果は1行ずつにし、詳しい出力は CI とレビューに任せる
- メインのセッションは Issue ごとに分ける。Issue が閉じたら、次の Issue は新しいセッションで始める
- Issue に着手するときの読む範囲
  - 親の Issue の「次の一手」と「決定済み事項」、子の Issue の本文だけを読む。子の Issue の本文だけで着手できるように、依存する決定は「前提条件一覧」、読む場所は「参照範囲」に書く
  - Issue のコメントは、まだ本文か設計書に反映していない、決定を明記したものだけを読む。経緯のコメントと非表示にしたコメントは読まない。非表示を除いて読むコマンドは `gh api graphql -F n=<番号> -f query='query($n:Int!){repository(owner:"yuk-wq",name:"ouca"){issue(number:$n){comments(last:20){nodes{isMinimized createdAt body}}}}}' --jq '.data.repository.issue.comments.nodes[]|select(.isMinimized|not)|"--- "+.createdAt+"\n"+.body'`
  - 参照先は、子の Issue の「参照範囲」が指定した箇所だけを読む。範囲の外を読む必要が出たら、メインのセッションは読む前に「参照範囲」に足す。実行役は読んでよいが、読んだ場所と理由を報告に書く
  - 設計書は、ファイル全体でなく節の単位で読む
  - 1つの Issue に関心が2つ以上あるときは、Issue を分ける
