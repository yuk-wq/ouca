Closes #29

## なぜこの変更が必要か

お客さんが送った注文を、サーバーで検証して金額を計算し、二重にならず、同時に送られても壊れずに DB タブと注文明細タブに記録するため。オーナーは通知メールで受付番号つきの注文を知り、LINE で確認できる。

## 使う人から見て変わること

- お客さん
  - 注文すると、受付番号と、送料を含めた合計が返る
  - 注文できないときは理由が返る（受付停止、売り切れ、メニューの更新、混み合い、ページの開き直し）
  - 通信のやり直しで同じ注文を2回送っても、注文は1件だけ記録される
- オーナー
  - 注文は DB タブに1行、明細は注文明細タブに記録される
  - 豆名、価格、選んだ候補は、注文した時点の値のまま残る
  - 公開中の設定に通知先メールがあれば、注文ごとに文字だけのメールが届く
  - メールが送れなかったとき（1日の上限を含む）も、注文は受け付けられる。送れなかった理由は `_記録` タブに残る
  - 名前に `=` などを入れられても、シートで数式として動かない
  - DB タブの途中の行を消しても、受付番号は重ならない。注文を取り消すときは、行を消さずに状態を「キャンセル」にする（設計書 §2.11）

## 何を変えたか

- `src/server/order/`
  - `placeOrder` を足した
  - 受付番号、DB タブと注文明細の行、通知メールの組み立てを、純粋関数に分けた
- `src/server/module.ts`
  - `api` が `placeOrder` を振り分ける
- `src/server/catalog/get-catalog.ts`
  - ロックを取らずに公開済みのメニューを読む `readCatalogWithoutLock` を足した
  - 注文のロックの中でロックを入れ子にしないため
- 設計書 §3.2、§3.3
  - 通知メールの1日の上限が尽きた後も注文を受け付けることを書いた
  - 受付番号の連番の決め方（その日の最大に1を足す。100件目から桁を増やす）を書いた
  - ワークプランの「番号のない決めること」から、決めた行を消した
- `docs/to-be/spec/loader.md` §11
  - テストダブルの `MailApp`、`createTextFinder`、`LockService` の行を足した
- `test/fakes/`
  - `MailApp` と `TextFinder` のテストダブルを足した
  - ロックの結果を呼ぶ順に切り替える設定を足した
- 書き込みの順
  - DB タブを先、注文明細を後にした
  - 途中で止まっても、オーナーは注文を見落とさない。再送には前回の結果を返す
- まだ一度も公開していないときは `CLOSED` を返す
- `requestId` を UUID の形に限り、DB タブに先頭の `'` なしで書く（レビューの提案。設計書 §3.2、validation.md §4.2）
- 書き込みの途中で止まった注文は DB タブに残り、通知メールは送られないことを設計書 §3.2 に書いた
- 決めた値（ロックの待ち時間 10 秒と 3 秒、結果のキャッシュの鍵、公開前の `CLOSED`）を loader.md §3.6、§9、validation.md §4.3 に書いた
- 失敗の記録の短いロックが取れなければ、記録は捨てる。注文は成功のまま

## テストは十分か

- 追加・変更したテスト
  - `src/server/order/place-order.test.ts`、`order-no.test.ts`、`rows.test.ts`、`notify.test.ts`
  - `src/loader/place-order-routes.test.ts`。doPost と予備の経路が同じ本文を受けることを確認する
  - `src/server/module.test.ts`
  - `test/fakes/book.test.ts`。テストダブルの振る舞いを確認する
  - 既存の2件を、実装後の振る舞いに合わせて書き換えた。`placeOrder` が例外になっていた件で、場所は `get-catalog.test.ts` と `web-routes.test.ts`
- テストを先に書き、実装の前に、新しく書いた振る舞いのテストが落ちることを確認した
  - 落ちたのは 155 件で、どれも実装がないことが原因だった
- Issue の要件のシナリオとテストの対応
  - シナリオ「正しい注文が記録され、受付番号と金額が返る」: `src/loader/place-order-routes.test.ts` の「シナリオ: 正しい注文が記録され、受付番号と金額が返る」、`src/server/order/place-order.test.ts` の「シナリオ: 正しい注文が記録され、受付番号と金額が返る」、`src/server/order/rows.test.ts` の「シナリオ: 正しい注文が記録され、受付番号と金額が返る」、`src/server/order/rows.test.ts` の「シナリオ: 正しい注文が記録され、受付番号と金額が返る（明細の文字列）」
  - シナリオ「豆の価格が豆ごとに決まっているときはそれを使う」: `src/server/order/place-order.test.ts` の「シナリオ: 豆の価格が豆ごとに決まっているときはそれを使う」、`src/server/order/rows.test.ts` の「シナリオ: 豆の価格が豆ごとに決まっているときはそれを使う」
  - シナリオ「手渡しなら送料がかからない」: `src/server/order/place-order.test.ts` の「シナリオ: 手渡しなら送料がかからない」、`src/server/order/rows.test.ts` の「シナリオ: 手渡しなら送料がかからない」
  - シナリオ「受付番号は日本時間の日付とその日の連番になる」: `src/server/order/order-no.test.ts` の「シナリオ: 受付番号は日本時間の日付とその日の連番になる」、`src/server/order/place-order.test.ts` の「シナリオ: 受付番号は日本時間の日付とその日の連番になる」
  - シナリオ「同じ日の2件目の注文は連番が進む」: `src/server/order/order-no.test.ts` の「シナリオ: 同じ日の2件目の注文は連番が進む」、`src/server/order/place-order.test.ts` の「シナリオ: 同じ日の2件目の注文は連番が進む」
  - シナリオ「同じ requestId の再送は新しく記録せず、前回の結果を返す」: `src/server/order/place-order.test.ts` の「シナリオ: 同じ requestId の再送は新しく記録せず、前回の結果を返す」
  - シナリオ「キャッシュが消えていても requestId の重複を見つける」: `src/server/order/place-order.test.ts` の「シナリオ: キャッシュが消えていても requestId の重複を見つける」
  - シナリオ「ロックが取れないときは BUSY を返す」: `src/server/order/place-order.test.ts` の「シナリオ: ロックが取れないときは BUSY を返す」
  - シナリオ「公開中のメニューの受付中がオフなら CLOSED を返す」: `src/server/order/place-order.test.ts` の「シナリオ: 公開中のメニューの受付中がオフなら CLOSED を返す」
  - シナリオ「設定タブの下書きの受付中は、CLOSED の判定に使わない」: `src/server/order/place-order.test.ts` の「シナリオ: 設定タブの下書きの受付中は、CLOSED の判定に使わない」
  - シナリオ「売り切れの豆を含むと SOLD_OUT を返す」: `src/server/order/place-order.test.ts` の「シナリオ: 売り切れの豆を含むと SOLD_OUT を返す」
  - シナリオ「公開されていない豆の ID を含むと誤りになる」: `src/server/order/place-order.test.ts` の「シナリオ: 公開されていない豆の ID を含むと誤りになる」
  - シナリオ「無効な受け取り方法は誤りになる」: `src/server/order/place-order.test.ts` の「シナリオ: 無効な受け取り方法は誤りになる」
  - シナリオ「名前の長さの境界」: `src/server/order/place-order.test.ts` の「シナリオアウトライン: 名前の長さの境界」
  - シナリオ「備考の長さの境界」: `src/server/order/place-order.test.ts` の「シナリオアウトライン: 備考の長さの境界」
  - シナリオ「量と種類数の境界」: `src/server/order/place-order.test.ts` の「シナリオアウトライン: 量と種類数の境界」
  - シナリオ「名前と備考の制御文字は取り除かれる」: `src/server/order/place-order.test.ts` の「シナリオ: 名前と備考の制御文字は取り除かれる」
  - シナリオ「数式になる入力は先頭に `'` を付けて書かれる」: `src/server/order/place-order.test.ts` の「シナリオアウトライン: 数式になる入力は先頭に `'` を付けて書かれる」
  - シナリオ「お気に入りは公開中の豆の ID だけが残る」: `src/server/order/place-order.test.ts` の「シナリオ: お気に入りは公開中の豆の ID だけが残る」、`src/server/order/rows.test.ts` の「シナリオ: お気に入りは公開中の豆の ID だけが残る」
  - シナリオ「お気に入りがないとき、お気に入りの豆の ID の列は空になる」: `src/server/order/place-order.test.ts` の「シナリオ: お気に入りがないとき、お気に入りの豆の ID の列は空になる」、`src/server/order/rows.test.ts` の「シナリオ: お気に入りがないとき、お気に入りの豆の ID の列は空になる」
  - シナリオ「お気に入りの件数の境界」: `src/server/order/place-order.test.ts` の「シナリオアウトライン: お気に入りの件数の境界」
  - シナリオ「端末ID が UUID の形でなければ空にして記録する」: `src/server/order/place-order.test.ts` の「シナリオ: 端末ID が UUID の形でなければ空にして記録する」
  - シナリオ「メニューのバージョンが違えば、変更の中身を見ずに CHANGED を返す」: `src/server/order/place-order.test.ts` の「シナリオ: メニューのバージョンが違えば、変更の中身を見ずに CHANGED を返す」
  - シナリオ「画面のシステムのバージョンが違えば OUTDATED を返す」: `src/server/order/place-order.test.ts` の「シナリオ: 画面のシステムのバージョンが違えば OUTDATED を返す」
  - シナリオ「前回の結果があれば、システムのバージョンが違っても前回の結果を返す」: `src/server/order/place-order.test.ts` の「シナリオ: 前回の結果があれば、システムのバージョンが違っても前回の結果を返す」
  - シナリオ「通知先メールがあれば、ロックを外した後に注文の通知を送る」: `src/server/order/notify.test.ts` の「シナリオ: 通知先メールがあれば、ロックを外した後に注文の通知を送る（本文と件名）」、`src/server/order/notify.test.ts` の「シナリオ: 通知先メールがあれば、ロックを外した後に注文の通知を送る（備考）」、`src/server/order/place-order.test.ts` の「シナリオ: 通知先メールがあれば、ロックを外した後に注文の通知を送る」
  - シナリオ「通知先メールは、設定タブの下書きでなく公開中の設定から読む」: `src/server/order/place-order.test.ts` の「シナリオ: 通知先メールは、設定タブの下書きでなく公開中の設定から読む」
  - シナリオ「通知先メールが空なら送らない」: `src/server/order/place-order.test.ts` の「シナリオ: 通知先メールが空なら送らない」
  - シナリオ「メールの送信に失敗しても注文は成功として扱い、失敗が `_記録` タブに記録される」: `src/server/order/notify.test.ts` の「シナリオ: メールの送信に失敗しても注文は成功として扱い、失敗が `_記録` タブに記録される（理由の文）」、`src/server/order/place-order.test.ts` の「シナリオ: メールの送信に失敗しても注文は成功として扱い、失敗が `_記録` タブに記録される」
  - シナリオ「失敗の記録の追記は、短いロックの中で行う」: `src/server/order/place-order.test.ts` の「シナリオ: 失敗の記録の追記は、短いロックの中で行う」
  - シナリオ「`_記録` タブがなければ、記録のときに作られる」: `src/server/order/place-order.test.ts` の「シナリオ: `_記録` タブがなければ、記録のときに作られる」
  - シナリオ「選んだ候補と料金が注文明細に残り、金額に入る」: `src/server/order/place-order.test.ts` の「シナリオ: 選んだ候補と料金が注文明細に残り、金額に入る」、`src/server/order/rows.test.ts` の「シナリオ: 選んだ候補と料金が注文明細に残り、金額に入る」、`src/server/order/rows.test.ts` の「シナリオ: 選んだ候補と料金が注文明細に残り、金額に入る（明細の文字列）」
  - シナリオ「DB タブの明細の文字列の括弧の中は「・」で区切る」: `src/server/order/place-order.test.ts` の「シナリオ: DB タブの明細の文字列の括弧の中は「・」で区切る」、`src/server/order/rows.test.ts` の「シナリオ: DB タブの明細の文字列の括弧の中は「・」で区切る」
  - シナリオ「通知メールの本文の明細に、選んだ候補が入る」: `src/server/order/notify.test.ts` の「シナリオ: 通知メールの本文の明細に、選んだ候補が入る」、`src/server/order/place-order.test.ts` の「シナリオ: 通知メールの本文の明細に、選んだ候補が入る」
  - シナリオ「豆代が送料無料になる豆代以上なら送料は 0円になる」: `src/server/order/notify.test.ts` の「シナリオ: 豆代が送料無料になる豆代以上なら送料は 0円になる（本文）」、`src/server/order/place-order.test.ts` の「シナリオ: 豆代が送料無料になる豆代以上なら送料は 0円になる」、`src/server/order/rows.test.ts` の「シナリオ: 豆代が送料無料になる豆代以上なら送料は 0円になる」
  - シナリオ「有効でない候補を選んだ注文は記録しない」: `src/server/order/place-order.test.ts` の「シナリオ: 有効でない候補を選んだ注文は記録しない」
- 実行した結果
  - [x] `npm run verify -- --issue 29`（型、書式、テスト、ビルド、文書、TODO、シナリオの対応）
  - [x] PR の CI（GitHub Actions）が通っている
- 手で確認したこと
  - なし
- 確認していないことと、その理由
  - 次の5つは GAS の上でしか確認できないので、U-2（#71）で開発者がテスト用スプレッドシートで確認する。#71 の受け入れ基準に書いた
  - TextFinder が、非表示のリクエストID の列を探せるか
  - 2つの端末から続けて送ったとき、受付番号が重ならないか
  - 通知メールが届くか。1日の上限の例外の文が、理由の判定に合うか
  - 先頭に `'` を付けた値が、数式にならず文字として残るか
  - 受付日時と `_記録` の日時の `+09:00` 付きの文字が、日付に変わらずに残るか
  - 書式を文字にした受付番号の列で、`261121-01` が日付や数に変わらないか

## レビュー

- レビューの区分: reviewer（注文、金額、個人情報の扱いと、設計書を変えるため）
- [x] レビュー役が「マージしてよい」と判断した

🤖 Generated with [Claude Code](https://claude.com/claude-code)
