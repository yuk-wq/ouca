# T4-0 保存の検証とローダーの確認の手順

Issue #70。設計は `DESIGN.md`、ローダーの仕様は `docs/to-be/spec/loader.md` §3、§10.3。ローダーはテンプレートの後に直せないので、テンプレートの前に、テスト用のスプレッドシートとテスト用スクリプトで確認する。

- 使うのは、開発者のテスト用スプレッドシートとテスト用スクリプトだけ。本番のスプレッドシートと個人情報は使わない
- 「保存の検証」の前に、テスト用スクリプトの中身が丸ごとこの検証のものに置き換わる。「ローダーの確認」で、ローダーに戻す
- 結果は、メールアドレス、URL の `/exec` の前の ID、例外の文を除いて、Issue #70 のコメントに貼る（ログとまとめにはもともと入らない）
- 前提: これまでの検証と同じテスト用スプレッドシートとテスト用スクリプトを使う。`.clasp.test.json` にそのスクリプトの ID があり、clasp にログイン済み（`npx clasp login`）。Node は 18 以上（`check:post` が使う）

## 1. 保存の検証（V1〜V3）

### 準備

1. `npm run build` を実行する
2. `node spikes/T4-0-storage/build.mjs` を実行する。`built: spikes/T4-0-storage/gas/Code.js` と出れば成功
3. `npm run push:spike -- T4-0-storage` を実行する
4. テスト用スプレッドシートを開き直す。メニュー「T4-0 検証」が出る（出ないときは、数秒待ってもう一度開き直す）
5. Apps Script の「トリガー」に前の検証のトリガーが残っていたら、右端の「⋮」から「トリガーを削除」で消す

### メニューを押す順

上から順に、1つずつ押す。各項目は「終わりました」のメッセージが画面の右下に出るまで待つ。最初に押すときは、承認の画面が出る。自分のアカウントで「許可」を押す。

1. 「1a. 保存と読み直し（見込み、A 列）」を押す。タブ `_T4-0検証1` の A 列にバンドルが書かれる。続けて「1b. 保存と読み直し（見込み、B 列）」を押す。B 列に書かれる
2. 「2a. 保存と読み直し（大きい、C 列）」を押す。タブ `_T4-0検証2` の A 列に書かれる（ログでは C 列）
3. 「2b. 保存と読み直し（大きい、D 列）」を押す。`_T4-0検証2` の B 列に書かれる（ログでは D 列）
4. 「3. キャッシュ」を押す
5. 「4a. 読む時間（見込み）」を押す。キャッシュから5回、シートから5回測る
6. 「4b. 読む時間（大きい）」を押す
7. 「5. まとめを作る」を押す。タブ「T4-0 まとめ」ができる

- 各項目は 6 分以内に終わる作りにしてある。「操作の途中で止まった」場合は、タブ「T4-0 ログ」に項目 `stopped` の行が残る。その行の対象の名前を控える
- 押し直してよい。同じ事実が複数あるときは、後に書いたものを使う
- 項目の途中で例外が出たときは、メッセージに例外の種類が出る。ログに項目 `operationError` の行が残る。種類を控える

### 控えるもの

1. タブ「T4-0 まとめ」の全部の行（確認、判定、根拠、足りない事実、設計への影響）をコピーして、Issue #70 のコメントに貼る
   - 判定が `unsettled`（未確定）の行があれば、「足りない事実」の名前の項目を押し直す
2. タブ「T4-0 ログ」のうち、次の項目の行を貼る（本文は入っていない）
   - `writeError`、`rows`、`maxCellChars`、`matchedCells`、`firstMismatchRow`、`firstMismatchLengthDiff`、`firstMismatchType`、`cachePutError`、`readError`、`evalError`、`stopped`、`operationError`
3. 「4a」と「4b」の時間を、まとめの根拠から控える（V3 の `maxMs`、V3b の `maxMs.cacheLarge` と `maxMs.sheetLarge`）。ローダーの確認の V4 で使う

判定ごとの設計への影響は、`DESIGN.md` §5 の判定の表のとおり。メインのセッションが仕様に反映する。

## 2. ローダーの確認（V4〜V7）

`docs/to-be/spec/loader.md` §10.3 の V4〜V7。ローダーそのものを送って確認する。

### 準備

1. `npm run push:test` を実行する。テスト用スクリプトがローダーに戻る（検証のコードは消える）
2. スプレッドシートを開き直す。メニュー「OUCA」が出る
3. Apps Script の「デプロイ」から「新しいデプロイ」を選ぶ。種類は「ウェブアプリ」、実行ユーザーは「自分」、アクセスできるユーザーは「全員」にしてデプロイする。承認の画面が出たら許可する。`/exec` で終わる URL を控える（チャットや Issue に貼らない）
4. Apps Script の「プロジェクトの設定」の「スクリプト プロパティ」を開き、`OUCA_L_` で始まるプロパティがあれば削除する。ほかの名前のプロパティは残してよい（V4 と V5 の「前」の確認は、初期設定の前の状態で行うため）

新しいバージョンを出すとき（以降、`push:test` で送り直すたびに行う）は、「デプロイ」の「デプロイを管理」で、このデプロイの鉛筆を押し、バージョンを「新バージョン」にして「デプロイ」を押す。URL は変わらない。

### V4 と V7 の前の部分（初期設定の前）

以下の URL は、控えた URL に置き換える。出力は URL の ID を伏せて1行に出る。

1. `npm run check:post -- <URL> 20 --scene=before-setup` を実行する。出力の `median=` の値を控える（付けないもの）。`pass=true` で終わる。終了コードは 0
2. `npm run push:test -- --pad-index-kb=1000` を実行し、新しいバージョンを出す
3. 1 と同じコマンドを実行し、`median=` の値を控える（1000 のもの）
4. `npm run push:test -- --pad-index-kb=3000` を実行し、新しいバージョンを出す。送れなければ、エラーの名前を控えて Issue に書く（その場合、4 以降は行わない）
5. 1 と同じコマンドを実行し、`median=` の値を控える（3000 のもの）
6. 出力の3行と、`max=` の値を Issue #70 のコメントに貼る
7. V4 の判定を出す。`npm run check:post -- --judge-size=<付けないものの median>,<3000 のものの median>,<保存の検証の V3 の maxMs>` を実行する。`verdict=keep` なら今の方式のまま、`verdict=over` なら超えている。出力を貼る
8. `npm run push:test` を実行し、新しいバージョンを出す（付けないローダーに戻す）

### V5 メニューの動き（プロパティの前と後）

1. スプレッドシートを開き直し、メニュー「OUCA」に項目が「初期設定」だけであることを確かめる
2. 「初期設定」を押す。承認の画面が出たら許可して、もう一度押す。「操作を完了できませんでした。…」で始まるダイアログが出ることを確かめる（T4-0 では、中身がまだないため）
3. Apps Script の「プロジェクトの設定」の「スクリプト プロパティ」で、次の2つを追加する
   - `OUCA_L_SPREADSHEET_ID`: このテスト用スプレッドシートの ID（URL の `/d/` と `/edit` の間）
   - `OUCA_L_ACTIVE_BUNDLE`: `{"slot":"A","id":"none","prev":null}`
4. スプレッドシートを開き直し、メニュー「OUCA」に「メニューを公開」「システムを更新」「前のバージョンに戻す」「調査用に書き出す」、区切り、「初期設定」が出ることを確かめる
5. 「メニューを公開」を押し、「操作を完了できませんでした。…」のダイアログが出ることを確かめる
6. 見たとおりを Issue に書く

### V7 doPost の応答（初期のコードで動く）

1. V5 の 3 でプロパティを置いた状態で、`npm run check:post -- <URL> 10 --scene=initial-code` を実行する。新しいバージョンは要らない（プロパティはすぐ効く）
2. 出力の1行を Issue に貼る。`pass=true` なら期待どおり（`getCatalog` が `FAILED`、JSON でない本文が `BAD_REQUEST`、一覧にない操作が `UNKNOWN_OP`、どれも同じ `systemVersion`）。`pass=false` なら、出力の「問題:」の行も貼る

### V6 adminCall と adminUpload

所有アカウントでログインしたブラウザ（Chrome）で行う。

1. 控えた URL を開く。「このページは、まだ準備ができていません。…」の文か、ページが出る
2. 開発者ツール（F12）の「Console」を開く。左上の実行する場所の選択（初期値は「top」）を開き、`userHtmlFrame` を選ぶ。見当たらなければ、`googleusercontent.com` を含む項目を1つずつ選ぶ。選んだ場所で `typeof google !== 'undefined' && typeof google.script.run` を実行し、`'object'` が出る場所を使う。どの場所でも出なければ、そのことを Issue に書いて止める
3. 次を貼って実行する。`version` に、返った `systemVersion` を控える

```js
google.script.run.withSuccessHandler(console.log).withFailureHandler(console.error).adminCall(JSON.stringify({ op: 'getSystemVersion', args: {} }))
```

4. 返った文字列に `"ok":true` と `systemVersion`、`usingInitialCode` が入ることを確かめる。結果を貼る（メールアドレスが入っていれば伏せる）
5. 次を実行する。`<返った版>` は、3 で返った `systemVersion` に置き換える。`ok` が false で `UNKNOWN_OP` が返れば期待どおり

```js
const f = document.createElement('form');
for (const [k, v] of Object.entries({ op: 'noSuchOp', systemVersion: '<返った版>' })) {
  const i = document.createElement('input');
  i.type = 'hidden'; i.name = k; i.value = v; f.appendChild(i);
}
document.body.appendChild(f);
google.script.run.withSuccessHandler(console.log).withFailureHandler(console.error).adminUpload(f);
```

6. ログインしていないブラウザ（Chrome のシークレットウィンドウ）で同じ URL を開き、2 と同じ手順で 3 と 5 を実行する。5 の `<返った版>` には、所有アカウントの 3 で返った版をそのまま使う。どちらも `NOT_OWNER` が返れば期待どおり。返った文字列を貼る
7. 期待と違うものがあれば、そのとおり Issue に書く。メインのセッションが `docs/to-be/spec/loader.md` §7.4、§7.5 を直す

## 3. 片付け

1. スプレッドシートの、タブ `_T4-0検証1`、`_T4-0検証2`、`T4-0 ログ`、`T4-0 まとめ` を削除する
2. Apps Script の「デプロイ」の「デプロイを管理」で、この確認のデプロイをアーカイブする
3. スクリプトのプロパティ `OUCA_L_SPREADSHEET_ID` と `OUCA_L_ACTIVE_BUNDLE` は、`id` が `none` の確認用の値なので、確認が済んだら削除する（テンプレートの前は、初期設定の前の状態に戻す）
4. `spikes/T4-0-storage/gas/` はビルドの出力なので、残してよい（コミットされない）
