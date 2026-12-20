# T1-7 Cloudflare Pages の画面から GAS の API を呼ぶ検証の設計

Issue #88。メインのセッションが書く、検証コードの設計。実行役はこれに従って作る。開発者の操作の手順は `README.md` に書く。作り方は T1-4（`spikes/T1-4-webapp/DESIGN.md`）と同じ考え方にする。

## 1. 考え方

- 検証の目的は、#87 で決めた構成（お客さんの画面を Cloudflare Pages に置き、GAS を `doPost` の JSON API にする。設計書 §1、§3.3、§3.4、§4.1、§4.2）が成り立つかを、ローダーと API の実装（T4-0、T4-3、T4-4）と画面の土台（T5-1）の前に決めること。シナリオごとに、出得る結果と設計への影響を先に決める（§2）
- 検証の画面は、本番と同じ流れにする
  - アプリの入口のページ（`/`）が、`doPost` の `version` を呼んで稼働中のバージョンを受け取り、そのバージョンのパス（`/v1/`、`/v2/`）の JS を同じページの中に読み込む
  - 読み込まれた JS（以下、調べる画面）が、`doPost` を `fetch` で呼んで結果を集める
- `fetch` は設計書 §3.3 の形にする。POST で、本文は JSON の文字列、`Content-Type` は `text/plain`、独自のヘッダーは付けない。比べるために、`Content-Type` を `application/json` にした通信を1つだけ混ぜる
- 調べる画面は、開くと自分で検証し、結果を画面に出し、`doPost` の `report` でサーバーに送る
  - `report` は `mode: 'no-cors'` で送る。応答を読めないブラウザでも、送った結果はサーバーに届く
  - 入口のページも、`version` の結果と、JS を読み込めたかを `report` で送る
- サーバーは、受けたすべての通信と、画面から届いた結果を「T1-7 検証ログ」タブに行として書く
  - `doPost` が動いた回数は、通信ごとに画面が作る ID（以下、rid）で、サーバーの行を数えて決める
- 判定は純粋関数で計算し、`doPost` の `summary` が JSON で返す。メインのセッションが curl で呼んで読むので、開発者がまとめを作って渡す操作は要らない
- 端末の種類は、`navigator.userAgent` から純粋関数で決める。開発者が選ぶ欄は置かない
- バージョンごとのパスの検証（P5 のうちデプロイに関わるもの）は、GitHub Actions のワークフローがデプロイの後に自動で行い、結果をジョブの要約に書く
- 純粋関数は3か所に分ける
  - 画面側（`page/*.ts`）は Vitest でそのまま確認する
  - サーバー側（`gas/T17Logic.js`）は `node:vm` で読み込んで確認する
  - ワークフロー側（`deploy-check.mjs`）は Vitest から import して確認する
- GAS を呼ぶ部分はテストダブルを置いて確認する
- レビューの区分は reviewer にする。シークレットを使ってデプロイするワークフローを足すので、実行役はテストを書いて落ちることを確認したところで一度止まる（`.claude/agents/implementer.md`）

## 2. 判定の表

端末の種類は、`ios-safari`（iPhone の Safari）、`ios-chrome`（iPhone の Chrome）、`ios-line`（iPhone の LINE の中のブラウザ）、`pc-chrome`（PC の Chrome）、`other` の5つ。P1、P1-ctl、P3、P3-throw、P4、P5-entry、P6 は端末の種類ごとに判定し、設計への影響は `ios-safari` と `ios-chrome` の結果で決める。`pc-chrome` は参考として並べ、`ios-line` と `other` は行があれば並べる。

まとめは、最新のビルドの ID と同じ ID の、画面の行だけを使う。サーバーの行は rid で画面の行に結び付ける。ビルドの ID は、ワークフローがコミットの短い ID を画面に埋める。まとめの先頭に、使ったビルドの ID と、外した画面の行の数を出す。どの判定にも当てはまらないときは「確認していない」とし、足りない事実を出す。

| シナリオ                                              | 判定                  | 判定の根拠（ログの事実）                                                                                                                                         | 設計への影響                                                                                                                                                                                                                                                                                                                          |
| ----------------------------------------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1 応答を読める                                       | 読める                | `ping` の通信がすべて `ok`（`fetch` が成功し、応答を JSON として読め、送った文字列と同じ文字列が返った）                                                         | #87 の構成のまま。設計書 §3.3 の、T1-7 で確認するとした記述を、確認した結果に置き換える                                                                                                                                                                                                                                               |
|                                                       | 読めない              | `ping` の通信がすべて `network-error` か `not-json` か `http-error`                                                                                              | iPhone の Safari か Chrome で読めない場合は、#87 の構成を見直す。今の HtmlService の構成（アプリの画面を GAS の `doGet` で出す）に戻す方向で、メインのセッションが #87 に判断を書き、開発者に確認する。Cloudflare の機能（Pages Functions）で中継する案は、注文の内容が Cloudflare を通るので採らない（設計書 §1、受け渡しの文書 §7） |
|                                                       | 回によって違う        | `ping` の通信に `ok` とそれ以外が混ざる                                                                                                                          | 失敗した通信の status と応答の種類を見て、メインのセッションが決める。送り直しで済むなら、画面の API 層が送り直す（T5-1）。済まなければ「読めない」と同じに扱う                                                                                                                                                                       |
|                                                       | 文字が変わる          | `ping` の通信に `echo-mismatch` がある                                                                                                                           | 本文の文字コードの扱いを、メインのセッションが決め直す                                                                                                                                                                                                                                                                                |
| P1-ctl application/json で送る                        | 拒否される            | `ping-json` の通信が `network-error`                                                                                                                             | 設計書 §3.3 の決まり（`text/plain`、独自のヘッダーなし）の裏付けとして記録する                                                                                                                                                                                                                                                        |
|                                                       | 読める                | `ping-json` の通信が `ok`                                                                                                                                        | 決まりは変えない（`text/plain` のまま）。結果だけを記録する                                                                                                                                                                                                                                                                           |
| P2 doPost が1回だけ動く                               | 1回だけ               | 画面が `ok`、`echo-mismatch`、`not-json`、`http-error` と記録したすべての rid で、サーバーの `received` の行が1つ                                                | 設計書 §3.2 のまま                                                                                                                                                                                                                                                                                                                    |
|                                                       | 2回以上               | どれかの rid で、`received` の行が2つ以上                                                                                                                        | `placeOrder` の本文に送信ごとの ID を持たせ、サーバーが同じ ID の注文を1回だけ受け付ける。設計書 §3.2 に書き、T4-4 の仕様に入れる                                                                                                                                                                                                     |
|                                                       | サーバーに行がない    | 画面が `ok` と記録した rid に、`received` の行がない                                                                                                             | ログの書き方を見直し、検証をやり直す                                                                                                                                                                                                                                                                                                  |
| P2-err 応答を読めなかった通信                         | doPost は動いた       | 画面が `network-error` と記録した rid（`ping-json` と `throw` を除く。`throw` は意図して例外を出すので数えない）に、`received` の行がある                        | 応答を読めなくても注文が入り得る。お客さんが送り直すと二重になるので、「2回以上」と同じ対応をする                                                                                                                                                                                                                                     |
|                                                       | doPost は動かなかった | 同じ rid に、`received` の行がない                                                                                                                               | 送り直しても二重にならない。設計書 §3.2 のまま                                                                                                                                                                                                                                                                                        |
|                                                       | 該当なし              | `network-error` の通信がない（`ping-json` と `throw` を除く）                                                                                                    | なし                                                                                                                                                                                                                                                                                                                                  |
| P3 例外を捕まえて JSON で返す                         | JSON で読める         | `caught` の通信が `ok`（応答の `ok` が false で、`error` がある）                                                                                                | 設計書 §3.3 のまま（ローダーが例外を捕まえて JSON で返す）                                                                                                                                                                                                                                                                            |
|                                                       | 読めない              | `caught` の通信が `ok` でない                                                                                                                                    | P1 の「読めない」と同じに扱う                                                                                                                                                                                                                                                                                                         |
| P3-throw 例外を捕まえないときに返るもの               | HTML が返る           | `throw` の通信が `not-json` か `http-error`（応答は読めたが JSON でない）。status、`Content-Type`、本文の先頭300字を記録する                                     | ローダーがすべての例外を捕まえる決まり（§3.3）を残す。画面の API 層は、JSON として読めない応答を「通信の失敗」と同じに扱う（T5-1）                                                                                                                                                                                                    |
|                                                       | 読めない              | `throw` の通信が `network-error`                                                                                                                                 | ローダーがすべての例外を捕まえる決まり（§3.3）を残す。画面の API 層は、`fetch` の失敗を「通信の失敗」として扱う（T5-1）                                                                                                                                                                                                               |
|                                                       | JSON が返る           | `throw` の通信が `ok`                                                                                                                                            | 決まりは変えない。GAS が返した JSON の形を記録する                                                                                                                                                                                                                                                                                    |
| P4 端末の保存が開き直した後も残る                     | 残った                | `storage.save` で保存した値が、その後の開き直し（`storage.load` の詳細が `reopen`）ですべて見つかった                                                            | 設計書 §4、§4.2、§5.1 の「残る見込み（T1-7 で確認する）」を、確認した結果に置き換える。前回のメニューを先に出す作りのまま。Safari の、サイトを7日を超えて使わないときの削除は確認していないと記録する                                                                                                                                 |
|                                                       | 消えた                | 保存の後の開き直しで、値がすべて見つからなかった                                                                                                                 | その端末では、前回のメニューを先に出す処理、お気に入り、前回の名前、端末ID が働かない。「残れば使う」扱いのまま、先に出す処理を作るかを、T5-1 の前にメインのセッションが決める                                                                                                                                                        |
|                                                       | 混ざった              | 保存の後の開き直しで、見つかった回と見つからなかった回がある                                                                                                     | 「消えた」と同じに扱う                                                                                                                                                                                                                                                                                                                |
|                                                       | 書けなかった          | `storage.save` か `storage.load` が `unavailable`                                                                                                                | 「消えた」と同じに扱う。例外の名前を記録する                                                                                                                                                                                                                                                                                          |
| P5 2つのバージョンのパスを開ける                      | 両方開ける            | 両方を入れたデプロイで、`/v1/` と `/v2/` の `index.html` と `probe.js` がすべて `present`。かつ、PC の Chrome で `/v1/` と `/v2/` を開いた画面の `ua` の行が来た | 設計書 §3.4、§4.4 のまま                                                                                                                                                                                                                                                                                                              |
|                                                       | 開けない              | 上のどれかが成り立たない                                                                                                                                         | メインのセッションが、ワークフローの出力を見て理由を調べ、決める                                                                                                                                                                                                                                                                      |
| P5-snap デプロイごとの中身                            | 前の中身は残らない    | `v2` だけのデプロイの URL で、`/v1/probe.js` が `present` でない                                                                                                 | 設計書 §4.4 の「リリースのたびに、すべてのバージョンの画面をまとめて出す」のまま                                                                                                                                                                                                                                                      |
|                                                       | 前の中身が残る        | `v2` だけのデプロイの URL で、`/v1/probe.js` が `present`                                                                                                        | まとめて出す決まりは変えない（前回のデプロイの中身に頼らない）。結果だけを記録する                                                                                                                                                                                                                                                    |
| P5-missing ないバージョンのパス                       | 404 が返る            | `/v9/probe.js` の status が 404                                                                                                                                  | 入口のページは、JS の読み込みの失敗で、バージョンが見つからないと判断する（設計書 §1 の案内。T5-1）                                                                                                                                                                                                                                   |
|                                                       | 入口のページが返る    | `/v9/probe.js` の status が 200 で、`Content-Type` が `text/html`                                                                                                | 入口のページは、JS の読み込みの失敗で判断する。ないパスに入口のページが返ることを、T5-1 の仕様に書く                                                                                                                                                                                                                                  |
|                                                       | ほかの応答            | 上のどちらでもない（status と `Content-Type` を記録する）                                                                                                        | メインのセッションが、T5-1 の前に判断する                                                                                                                                                                                                                                                                                             |
| P5-entry 入口のページがバージョンの JS を読み込む     | 読み込める            | `?v=` を付けずに開いた回の `entry.load` がすべて `ok`                                                                                                            | 設計書 §4.1 の流れのまま                                                                                                                                                                                                                                                                                                              |
|                                                       | 読み込めない          | `?v=` を付けずに開いた回に、`entry.load` が `ok` でない回がある                                                                                                  | 入口のページからバージョンのパスへページを移る形に変えるかを、メインのセッションが決める。設計書 §3.4 の取り決めに関わる                                                                                                                                                                                                              |
| P5-entry-missing ないバージョンを読み込もうとしたとき | 失敗を見分けられる    | `?v=v9` を付けて開いた回の `entry.load` が `error`（`pc-chrome` で確認する）                                                                                     | 入口のページは、JS の読み込みの失敗で案内を出す（設計書 §1。T5-1）                                                                                                                                                                                                                                                                    |
|                                                       | 見分けられない        | `?v=v9` を付けて開いた回の `entry.load` が `error` にならない                                                                                                    | 入口のページが JS を読み込む前に、パスがあるかを確認する方法を T5-1 で決める                                                                                                                                                                                                                                                          |
| P6 応答時間                                           | 1回目が3秒以内        | 1回目の通信（入口のページの `version`）の時間の最大が 3000 ミリ秒以下                                                                                            | 前回のメニューを先に出す処理の要否と、スプラッシュの最低表示時間を、T5-1 で決める                                                                                                                                                                                                                                                     |
|                                                       | 1回目が3秒を超える    | 1回目の通信の時間の最大が 3000 ミリ秒を超える                                                                                                                    | 前回のメニューを先に出す処理を、T5-1 で必須にする                                                                                                                                                                                                                                                                                     |

P6 のまとめには、判定のほかに、端末の種類ごとの1回目の通信の時間（最大と中央値）、2回目以降の通信の時間（中央値と最大）、サーバーの処理時間（`serverMs`）の中央値を出す。`docs/to-be/spikes.md` には、この数値を記録する。

P5、P5-snap、P5-missing の判定は、ワークフローの `deploy-check.mjs` が出す（§4.3）。ただし、P5 の「PC の Chrome で開いた画面の行」は、メインのセッションが `summary` で確認する。

## 3. ログとまとめの形

### 3.1 ログ（「T1-7 検証ログ」タブ）

列は、日時、送り元、端末、ビルド、rid、操作、事実、値、詳細の9つ。列全体を書式なしテキストにしてから書く（数式にならない）。

- 送り元は `server` か `page`
- 端末、ビルド、rid、操作、事実は、それぞれ64字まで。端末、操作、事実は、決めた一覧の値だけを受け付ける。ビルドは英数字だけ、rid は英数字と `-` の16字以上
- 値は200字まで、詳細は1000字まで。メールアドレスを伏せ、URL はホスト名だけにする（T1-3 の伏せ方と同じ考え方）。詳細の JSON は、伏せた後も JSON として読める形を保つ
- 1回の `report` で送れる事実は50件まで。超えたら拒否する
- 行を書くときは、書く範囲を書式なしテキストにしてから書き、`SpreadsheetApp.flush()` の後にロックを放す
- `doPost` は誰でも呼べるので、決めた一覧にない行と、長すぎる値は、行を書かずに拒否する（切って書くのでなく、拒否する）

| 送り元   | 事実           | 操作                                                            | 値                                                                        | 詳細                                                                                                                                                                                                                                                                                          |
| -------- | -------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server` | `received`     | 受けた操作                                                      | 空                                                                        | 本文の `Content-Type`（`e.postData.type`）                                                                                                                                                                                                                                                    |
| `page`   | `ua`           | 空                                                              | 端末の種類                                                                | `navigator.userAgent`（200字まで）                                                                                                                                                                                                                                                            |
| `page`   | `call`         | 通信の操作（`version`、`ping`、`ping-json`、`caught`、`throw`） | `ok`、`echo-mismatch`、`not-json`、`http-error`、`network-error` のどれか | JSON。`n`（ページを開いてからの通信の順番。入口のページの `version` が1）、`ms`、`status`、`type`（`response.type`）、`redirected`、`host`（最後の URL のホスト名）、`contentType`、`serverMs`、`bodyHead`（JSON として読めないときの本文の先頭300字）、`error`（`fetch` の例外の名前と文言） |
| `page`   | `storage.save` | 空                                                              | `saved:<保存した値>` か `unavailable:<例外の名前>`                        | 空                                                                                                                                                                                                                                                                                            |
| `page`   | `storage.load` | 空                                                              | `found:<読めた値>`、`none`、`unavailable:<例外の名前>` のどれか           | `reload`、`reopen`、`unknown` のどれか（T1-4 と同じく sessionStorage で見分ける）                                                                                                                                                                                                             |
| `page`   | `entry.load`   | 空                                                              | `ok` か `error`                                                           | 読み込んだパス（`/v1/probe.js` など）と、`?v=` を付けたか                                                                                                                                                                                                                                     |

`call` の値の決め方（画面の純粋関数）

- `fetch` が例外になった: `network-error`
- status が 200 番台でない: `http-error`
- 本文を JSON として読めない: `not-json`
- `ping` と `ping-json` で、返った文字列が送った文字列と違う: `echo-mismatch`
- それ以外: `ok`

送る文字列は、日本語、絵文字、`</script>`、改行、U+2028 を含める。

### 3.2 doPost の操作

本文は `{"op": "...", "rid": "...", ...}` の JSON の文字列。操作の一覧は `version`、`ping`、`ping-json`、`caught`、`throw`、`report`、`summary` の7つで、一覧の自分の鍵だけを受け付ける（`Object.hasOwn` で確認する。`__proto__`、`constructor` は拒否する）。応答は `ContentService` の JSON にする。

| 操作                | すること                                                                      | 応答                                                                                             |
| ------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `version`           | `received` の行を書く                                                         | `{ok: true, version, serverMs}`。`version` はスクリプトのプロパティ `T17_VERSION`、なければ `v1` |
| `ping`、`ping-json` | `received` の行を書く                                                         | `{ok: true, echo, serverMs}`。`echo` は受けた `text`                                             |
| `caught`            | `received` の行を書き、例外を出して自分で捕まえる                             | `{ok: false, error, serverMs}`                                                                   |
| `throw`             | `received` の行を書き、例外を出す（捕まえない）                               | GAS が返すもの                                                                                   |
| `report`            | 受けた事実を検証して、行を書く。1つでも拒否するものがあれば、どの行も書かない | `{ok: true, written}` か `{ok: false, error}`                                                    |
| `summary`           | 行を書かない。ログを読んで判定する                                            | `{ok: true, summary}`                                                                            |

- `rid` は、`report` と `summary` 以外で必須
- JSON として読めない本文、知らない操作、決まりに合わない `rid` は、行を書かずに `{ok: false, error: 'bad-request'}` を返す
- 準備（§4.1 のメニュー）をしていないときは、`{ok: false, error: 'not-setup'}` を返す（例外にしない）
- 行を書くときは `LockService` のスクリプトのロックを取る

### 3.3 まとめ（`summary` の応答）

`{build, droppedPageRows, results: [{scenario, browser, verdict, basis, impact}], timings: [{browser, first: {max, median}, later: {median, max}, serverMsMedian}], failedCalls: [{browser, op, n, value, detail}]}`。`failedCalls` は、値が `ok` でない `call` の行の詳細（status、type、redirected、host、contentType、error、bodyHead）と、`throw` の通信の行のすべて。メインのセッションは、シートを見ずに、P1 の「回によって違う」と P3-throw を判断できる。`verdict` と `impact` は §2 の表の文と同じ。`basis` は判定に使った行の数と、足りない事実。端末の種類に関わらないシナリオ（P2、P2-err、P5-entry-missing）の `browser` は空にする。

## 4. ファイルの構成と関数

| ファイル                                | 中身                                                                                                                 |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `gas/T17Logic.js`                       | サーバーの純粋関数（本文の検証、事実の検証と伏せ方、判定、まとめ）                                                   |
| `gas/T17Api.js`                         | `doPost`、ログに書く処理、準備                                                                                       |
| `gas/T17Menu.js`                        | `onOpen` と、メニューの項目を足す関数                                                                                |
| `gas/appsscript.json`                   | webapp の設定（`USER_DEPLOYING`、`ANYONE_ANONYMOUS`）と、要る権限の範囲（スプレッドシートとメニューだけ）            |
| `page/entry.ts`                         | アプリの入口のページの JS。`version` を呼び、バージョンの JS を読み込む                                              |
| `page/probe.ts`                         | 画面の純粋関数（端末の種類、`call` の値、ホスト名、開き方の見分け、保存の読み書き、rid、事実の行、バージョンのパス） |
| `page/main.ts`                          | 調べる画面の DOM と通信。`probe.ts` の関数を使う                                                                     |
| `page/tsconfig.json`                    | 画面の型の検査の設定                                                                                                 |
| `build-pages.mjs`                       | 画面のファイルを作る。§4.2                                                                                           |
| `deploy-check.mjs`                      | デプロイの後の検証の純粋関数。§4.3                                                                                   |
| `check-deploy.mjs`                      | デプロイの URL を取得して `deploy-check.mjs` で判定し、ジョブの要約に書く                                            |
| `.github/workflows/spike-t17-pages.yml` | 画面を作り、Cloudflare Pages に出し、`check-deploy.mjs` を動かす。§4.3                                               |

### 4.1 サーバー

一番外側の名前は、`doPost`、`onOpen` と、`t17` で始まり末尾が `_` の関数と、`T17_` で始まる定数だけにする（T1-6 とまとめて送るため。§6）。

| 関数                                | すること                                                                                                                         |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `t17ParseRequest_(contents)`        | 本文を検証し、`{ok: true, req}` か `{ok: false}` を返す                                                                          |
| `t17CheckFacts_(facts, receivedAt)` | `report` の事実を検証し、書く行の配列か、拒否の理由を返す。伏せ方もここで行う                                                    |
| `t17Mask_(text)`                    | メールアドレスを伏せ、URL をホスト名だけにする                                                                                   |
| `t17Summarize_(rows)`               | §2 の判定と §3.3 のまとめ                                                                                                        |
| `t17Setup_()`                       | メニューの「準備」。スプレッドシートの ID をスクリプトのプロパティに保存し、ログのタブと見出しを作り、列を書式なしテキストにする |
| `t17AddMenuItems_(menu)`            | メニューに「準備」を足す。`onOpen` はメニュー「T1-7 検証」を作ってこれを呼ぶ                                                     |

Web アプリの中では `getActiveSpreadsheet()` が null になる（T1-4）ので、`doPost` はプロパティに保存した ID でスプレッドシートを開く。

### 4.2 画面のファイル（`build-pages.mjs`）

- 使い方は `node spikes/T1-7-pages-api/build-pages.mjs --out <フォルダ> --versions v1,v2`。環境変数 `T17_API_URL`（テスト用のデプロイの `/exec` の URL）と `T17_BUILD`（ビルドの ID）を読む
- `T17_API_URL` は `https://script.google.com/macros/s/<ID>/exec` の形だけを受け付ける（純粋関数 `checkApiUrl` で確認する）。合わなければ止まる。URL はログに出さない
- 先に `tsc -p page --noEmit` で型を検査する
- 出力
  - `<フォルダ>/index.html`: 入口のページ。`entry.js` を読み込む
  - `<フォルダ>/entry.js`: `page/entry.ts` を esbuild でまとめたもの
  - `<フォルダ>/<バージョン>/index.html`: そのバージョンのパスを直接開いたときのページ。`./probe.js` を読み込む
  - `<フォルダ>/<バージョン>/probe.js`: `page/main.ts` を esbuild でまとめたもの。バージョン、ビルドの ID、API の URL を埋める
- 入口のページは、`version` の応答か、URL の `?v=` で決めたバージョンから、`/<バージョン>/probe.js` を `type="module"` の script として足す。バージョンは `v` と数字（1〜99）だけを受け付ける（純粋関数 `versionScriptPath`）。合わなければ読み込まず、`entry.load` を `error` で送る
- 調べる画面は、開くと次の順で動き、結果を画面に出す
  1. `ua` と `storage.load` の事実を作る
  2. `ping` を5回、`caught`、`throw`、`ping-json` を1回ずつ、順に送る（並べて送らない）
  3. 入口のページの結果（`window` に置いたもの）があれば、それも含めて、`report` で送る
  4. 「保存する」のボタンを出す。押すと `storage.save` を作って `report` で送り、「タブを閉じ、アプリを終了してから、同じ URL を開き直してください」と出す
- 画面には、事実の行の一覧と、`report` を送ったかを出す。開発者が見て分かるよう、`ping` の結果は「読めた」「読めない」の大きな文字でも出す

### 4.3 ワークフロー

- 名前は `spike-t17-pages.yml`。動くのは、`spike/88-T1-7-pages-api` のブランチへの push（`spikes/T1-7-pages-api/` かこのワークフローが変わったとき）と、手動の実行
- リポジトリの変数 `T17_API_URL` が空のときは、ジョブを動かさない
- `permissions` は `contents: read` だけ。同じワークフローが重ならないよう `concurrency` を置く
- シークレット（`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`）は、`cloudflare/wrangler-action` の `with` にだけ渡す。アクションはコミットの ID で固定し、タグをコメントに書く
- 手順
  1. `npm ci`
  2. `build-pages.mjs` で3つのフォルダを作る。`v1` だけ（A）、`v2` だけ（B）、`v1` と `v2`（C）
  3. A、B、C の順に `pages deploy <フォルダ> --project-name=ouca-coffee --branch=spike-t17` で出す。プレビューのデプロイになり、本番の URL（`https://ouca-coffee.pages.dev/`）の仮のページは変わらない
  4. `check-deploy.mjs` が、各デプロイの URL（アクションの出力）について、次のパスを取得し、判定してジョブの要約に書く
     - A と C: `/`、`/entry.js`、`/v1/`、`/v1/probe.js`
     - C: `/v2/`、`/v2/probe.js`、`/v9/probe.js`
     - B: `/v1/probe.js`（P5-snap）
- `deploy-check.mjs` の純粋関数
  - `judgePath({status, contentType, body}, expect)`: `present`（status 200、決めた `Content-Type`、中身にそのバージョンの文字がある）、`missing-404`、`fallback-html`（JS のパスに status 200 の `text/html`）、`other` のどれか
  - `judgeDeployments(results)`: P5、P5-snap、P5-missing の判定と、設計への影響（§2 の表の文と同じ）
- 判定が「開けない」などでも、ワークフローは失敗にしない。取得そのものが失敗したときだけ失敗にする
- 最後の C のデプロイが、プレビューのブランチの URL（`https://spike-t17.ouca-coffee.pages.dev/`）になる。開発者はこの URL を開く

## 5. テストの一覧

置き場所は `spikes/T1-7-pages-api/test/`。Vitest と `tsconfig.tooling.json` の `include` に入る場所に置く。

### 5.1 サーバーの純粋関数（`logic.test.ts`）

- `t17ParseRequest_`: 7つの操作を受け付ける。JSON でない本文、配列、知らない操作、`__proto__`、`constructor`、`rid` がない（`report`、`summary` 以外）、短い `rid`、記号を含む `rid` を拒否する
- `t17CheckFacts_`: 一覧にない事実、端末、操作を拒否する。長すぎる値を拒否する（切らない）。1つでも拒否すれば、どの行も返さない。メールアドレスを伏せ、URL をホスト名だけにする
- `t17Summarize_`: §2 の判定ごとに少なくとも1件。最新のビルドの行だけを使い、外した行の数を出す。行がないときは「確認していない」と足りない事実を出す。`reload` の `storage.load` は P4 に数えない
- 境目の値: 1回目の通信の最大が 3000 ミリ秒ちょうどは「1回目が3秒以内」
- 判定の表との一致: `T17Logic.js` と `deploy-check.mjs` の判定の名前と設計への影響の文が、この DESIGN.md §2 の表と同じ（T1-4 の `design-table.ts` と同じ読み方）

### 5.2 画面の純粋関数（`probe.test.ts`）

- 端末の種類: iPhone の Safari、iPhone の Chrome（`CriOS`）、iPhone の LINE（`Line/`）、PC の Chrome、PC の Edge（`other`）、iPad の Safari（`other`）の `userAgent` の見本
- `call` の値: `fetch` の例外、status 500、HTML の本文（`bodyHead` は300字まで）、JSON、返った文字列の違い。`caught` と `throw` は返った文字列を比べない
- ホスト名: パスと引数を含まない
- 開き方の見分け: T1-4 の `detectVisitKind` と同じ場合分け
- 保存: 例外を出す偽の `localStorage` でも、`unavailable` を返して止まらない。`window.localStorage` を読むだけで例外になる場合も同じ
- rid: 16字以上の英数字と `-`。続けて作っても同じにならない
- `versionScriptPath`: `v1`、`v99` を受け付ける。`v0`、`v100`、`../v1`、`v1/../x`、`https://example.com/x.js`、空を拒否する
- つながり: 画面の純粋関数で作った事実の行を、`t17Summarize_` に渡し、判定まで確認する（P1、P1-ctl、P2、P2-err、P3、P3-throw、P4、P5-entry、P5-entry-missing、P6）。事実の名前や値の形を片方だけで変えると落ちる

### 5.3 GAS を呼ぶ部分（`handlers.test.ts`）

- `doPost`: 各操作の応答が `ContentService` の JSON。`ping` は `received` の行を1つ書く。`throw` は `received` の行を書いてから例外を出す。`caught` は `{ok: false}` を返す。`report` は検証した行を書き、拒否したときは何も書かない。`summary` は行を書かない
- 拒否する本文では、行を書かずに `bad-request` を返す。準備の前は `not-setup` を返し、例外にしない
- 行を書くときにロックを取り、書いた後に放す
- `t17Setup_`: ID を保存し、ログのタブと見出しを作り、列を書式なしテキストにする。2回押しても見出しが増えない

### 5.4 つながり（`wiring.test.ts`）

- README の「入口の一覧」の表（`doPost`、`onOpen`、`t17Setup_`）が、末尾 `_` でない一番外側の関数とメニューの項目の関数を合わせたものと同じ。ほかの一番外側の名前は、`t17` で始まり末尾が `_` の関数か、`T17_` で始まる定数
- `gas/` のファイル名が `T17` で始まる（`appsscript.json` を除く）
- メニューの `addItem` の関数名が、一番外側の関数として存在する
- 画面とサーバーで、操作の一覧、事実の一覧、端末の種類の一覧、`call` の値の一覧が同じ
- `appsscript.json` の webapp の設定が `USER_DEPLOYING`、`ANYONE_ANONYMOUS`。権限の範囲は、スプレッドシートとメニュー（`script.container.ui`）の中だけで、スプレッドシートを含む
- 画面の通信の形（設計書 §3.3）: `fetch` は POST で、本文の `Content-Type` は `text/plain`（`ping-json` だけ `application/json`）、独自のヘッダーを付けない。`report` は `mode: 'no-cors'` で送る。`entry.ts` は `versionScriptPath` で決めたパスだけを読み込む

### 5.5 ワークフローと画面のファイル（`deploy.test.ts`）

- `checkApiUrl`: `https://script.google.com/macros/s/<ID>/exec` を受け付ける。`http:`、ほかのホスト、`/dev`、引数つき、空を拒否する
- `judgePath`: `present`、`missing-404`、`fallback-html`、`other`（`Content-Type` の違い、バージョンの文字がない）
- `judgeDeployments`: P5、P5-snap、P5-missing の判定ごとに少なくとも1件
- `build-pages.mjs` をダミーの URL で一時フォルダに動かし、§4.2 のファイルがそろい、`/v1/index.html` が `./probe.js` を読み込み、`/v1/probe.js` に `v1` とダミーの URL が入っている。`T17_API_URL` が形に合わないと止まる

## 6. T1-6 とまとめる

T1-6（管理画面の開き方と Google ドライブの許可の技術検証、#58）のスマホでの確認と同じ回にまとめる（Issue #88 の受け入れ基準）。T1-6 の検証コードはまだない。テスト用スクリプトに送るときは中身が丸ごと置き換わるので、同じ回に確認するには、T1-6 と T1-7 の GAS のコードを一緒に送る必要がある。

- T1-7 の側でそろえること
  - ファイル名を `T17` で始め、一番外側の名前を `doPost`、`onOpen` と `t17` で始まるものだけにする（§4.1）
  - `onOpen` は `T17Menu.js` にだけ置き、メニューの項目は `t17AddMenuItems_(menu)` で足す。T1-6 の `onOpen` から、この関数を呼べる
  - スマホでの手順は README の1つの節にまとめ、T1-6 の手順書から参照できる形にする
- 一緒に送る方法（`npm run push:spike` で2つのフォルダを送るか、T1-6 の検証コードに T1-7 のファイルを入れるか）は、T1-6 の設計で決める

## 7. 開発者の操作

README の手順は、次の2つの節に分ける。

- PC の操作（1回）
  1. `npm run push:spike -- T1-7-pages-api`
  2. スプレッドシートを開き直し、メニュー「T1-7 検証」の「準備」を押して承認する
  3. Web アプリのデプロイを作るか、既存のデプロイを新しいバージョンにして、`/exec` の URL を控える
  4. `gh variable set T17_API_URL --repo yuk-wq/ouca` を動かし、問われたら URL を貼る（URL をチャットに貼らない）
  5. メインのセッションに「済んだ」と伝える。メインのセッションがワークフローを動かし、PC の Chrome での確認（P5 の `/v1/`、`/v2/`、P5-entry-missing の `?v=v9`）を行う
- スマホの操作（T1-6 と同じ回）
  1. iPhone の Safari で `https://spike-t17.ouca-coffee.pages.dev/` を開き、画面に「完了」が出るまで待つ
  2. 「保存する」を押す
  3. タブを閉じ、Safari をアプリの一覧から上に払って終了する
  4. 同じ URL を開き直し、「完了」が出るまで待つ
  5. iPhone の Chrome で 1〜4 を行う

## 8. 進め方

1. テストの土台と設定を作る
2. §5 のテストを書き、落ちることを確認して止まる（テストの段階の報告）
3. メインのセッションがテストを読んで直した後に、実装、ワークフロー、README を作る
4. `node --check`（`gas/*.js`）、`npm test`、`npm run build`、`npm run format:check`、`npm run typecheck`、`npm run check:docs` を通す
