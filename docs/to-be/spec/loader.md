# 【新設計】ローダーとモジュールの取り決めの仕様

> 【新設計】作り直した後の姿についての文書。T4-0（ローダーとモジュールの骨組み、入口の一覧）。テンプレートの後に変えられない、ローダーとモジュールの間の取り決め（ビルドの出力、`_コード` タブの保存形式、スクリプトのプロパティ、入口ごとの処理、モジュールに渡すもの、失敗の返し方）を決める。設計の正本は `docs/to-be/design.md`（§1、§2.13、§2.14、§3.3、§3.4）、受け渡しの流れは `docs/to-be/delivery-flow.md`（§5.2、§5.3、§6.2）。管理画面の操作の引数と返り値は `docs/to-be/spec/admin-api.md`、画面の文言は `docs/to-be/spec/validation.md` §5。

## 用語

説明の元は `docs/to-be/glossary.md`。

| 用語 | 意味 |
|---|---|
| ローダー | スプレッドシートに紐づくスクリプト。外から呼べる関数（入口）、`_コード` タブからの読み込み、「システムを更新」と「前のバージョンに戻す」の処理を持つ。テンプレートのコピーの後は変えない。「システムを更新」でも直せない |
| モジュール | バンドルのうち、サーバーで動く処理の部分。ローダーが `_コード` タブから文字列として読み込み、動かせる関数に変えて（評価して）呼ぶ |
| バンドル | システムのコード（モジュールと、GAS から出す画面の HTML）を1つにまとめたファイル。GitHub のリリースに置き、「システムを更新」で `_コード` タブに取り込む |
| 保存場所（A、B） | `_コード` タブの中で、バンドルを1つずつ入れる2か所。片方に今のシステムのバージョンが入る。もう片方には、1つ前のシステムのバージョンがあればそれが入る（「前のバージョンに戻す」の戻す先）。「システムを更新」は使っていない方に新しいシステムのバージョンを書く |
| 稼働バンドルの指定 | 保存場所 A と B のうち、どちらのバンドルを動かすかの指定。スクリプトのプロパティに置く。スクリプトのプロパティはテンプレートのコピーに引き継がれないので、同じ内容を `_コード` タブのセルにも書く。2か所が違うときは、スクリプトのプロパティの方に従う。ふだんの読み込みはスクリプトのプロパティだけを見て、セルは初期設定だけが使う。「システムを更新」と「前のバージョンに戻す」はこの指定を書き換えて切り替える |
| 保存場所の見出し | 保存場所の1行目に置く、保存したバンドルの ID、システムのバージョン、ファイルごとの字数などの JSON。ローダーは、この ID と稼働バンドルの指定の ID を照らして、保存場所が書き換わっていないかを見分ける |
| 稼働中のバンドル | 1回の実行で実際に動かすバンドル。稼働バンドルの指定が指す保存場所のバンドル。読めないときは、入口は失敗にする |
| 初期設定の前 | 稼働バンドルの指定がスクリプトのプロパティにないか、読めない状態。テンプレートのコピーの直後と、空のスプレッドシートで初期設定を押す前。メニュー OUCA は「初期設定」だけを出す |
| ローダーの処理 | `adminCall` が、モジュールを読み込む前に振り分ける4つの操作（今のシステムのバージョン、システムを更新の確認と実行、前のバージョンに戻す）。モジュールが壊れていても動く |
| モジュールの操作 | `adminCall` が、モジュールを読み込んで呼ぶ操作。ローダーの処理以外のすべて。画面のバージョンの確認を行う |
| 例外の発生箇所 | 入口が失敗したとき、ログの1行と `detail` に書く、例外が起きた処理の名前（`docs/to-be/spec/loader.md` §8.1 の表）。「システムを更新」が止まった工程（`OUCA_L_STOPPED_AT`、画面の `stoppedAt`）とは別のもの |
| ローダーの固定文言 | ローダー内に持ち、画面やダイアログにそのまま表示する文言（`docs/to-be/spec/loader.md` §8.2）。テンプレート作成後は変更できない |

## 1. 定義の場所

| 内容 | 場所 |
|---|---|
| ローダー（入口、所有アカウント認証、読み込み、振り分け、ローダーの固定文言）。テンプレートの後に変えない | `src/loader/`。入口の関数は `src/loader/main.ts` の export |
| モジュール（バンドルの `Code`）。「システムを更新」で変えられる | `src/server/`。入口は `src/server/module.ts` の export |
| ローダーとモジュールの取り決めの型（モジュールに渡すもの `ModuleContext`、モジュールの形 `OucaModule`） | `src/loader/contract.ts`。モジュールは `import type` だけで参照し、ローダーのコードを取り込まない |
| アプリの API（`doPost` と予備の経路）の本文と応答の型、操作の名前の一覧 | `src/shared/app-api.ts`（画面も使う） |
| 管理画面の API の型と拒否する理由 | `src/shared/admin-api.ts`（`docs/to-be/spec/admin-api.md`） |
| ロックの補助の関数 | `src/shared/lock.ts`。ロックのオブジェクトを引数で受け取り、GAS のグローバルを使わない。ローダーとモジュールの両方が使う |
| 入口の一覧 | `scripts/gas-globals.mjs`（§7） |

- ローダーは `src/server/` を取り込まない。モジュールは `src/loader/` を取り込まない（型だけの参照を除く）。どちらも `src/shared/` は取り込んでよい。ビルドの結果（esbuild の metafile）でテストする
- モジュールのコードの中の決まり
  - スプレッドシートは、ローダーが渡したもの（`ctx.spreadsheet`）だけを使い、`SpreadsheetApp.getActive()` と `openById` を呼ばない
  - スクリプトのプロパティとキャッシュの鍵は `OUCA_M` で始める。`OUCA_L` で始まる鍵（ローダーのもの）を読み書きしない
  - `globalThis` に書き込まない
  - メニュー OUCA から呼ばれた処理では `ScriptApp.getService().getUrl()` を使わない（メニューから呼ぶと、アーカイブ済みの古いデプロイの URL を返した。`docs/to-be/spikes.md` の T1-6 の G1）。`doGet` の中では使ってよい（開いたデプロイの URL を返した。`docs/to-be/spikes.md` の T1-6 の G1。T1-3 の S17 でも、開いたデプロイごとに違う値を返した）

## 2. ビルドの出力

`npm run build` は次を出す。`dist/` の中身はコミットしない。

| 出力 | 中身 | 行き先 |
|---|---|---|
| `dist/gas/Code.js` | ローダー。esbuild の IIFE で1つの名前 `OUCA_` にまとめ、入口の一覧から一番外側の関数を足す（今と同じ形） | `npm run push:test` でテスト用スクリプトへ。テンプレートのスクリプト |
| `dist/gas/appsscript.json` | マニフェスト（権限の範囲と高度なサービスは §14.9） | 同上 |
| `dist/bundle/ouca-bundle.json` | バンドル（`docs/to-be/delivery-flow.md` §6.2 の形）。`notes` は空の文字列 | リリースのファイルの元（T6-1、#36。これに変更点を入れて作る）と、テスト用スクリプトで手元のバンドルを動かすときの元（T4-1、#26）。ローダーには埋めない |
| `dist/client/index.html` | 画面（Vite の出力） | バンドルの `index` の元 |

- バンドルの `files` は、今は `Code`（`SERVER_JS`）と `index`（`HTML`）の2つ。`admin`（管理画面の HTML）は T5-4（#62）が足す
- モジュール（`Code`）の形
  - esbuild で `src/server/module.ts` を IIFE にし、先頭に `'use strict';`、末尾に `return <IIFE の名前>;` を付けた、関数の本体の文字列にする
  - ローダーは `new Function(source)()` で評価し、返ったオブジェクトをモジュールとして使う（`docs/to-be/spikes.md` の読み込み方式 1。`new Function` で評価して動かせた）
  - 関数の本体として評価するので、IIFE の名前は関数の中の変数になり、一番外側の名前は増えない。strict なので、宣言していない変数への代入は例外になる
- ローダーにバンドルを埋めない。最初のバンドルはテンプレートの `_コード` タブに置く（§12。置く手順は T6-2、#37、取得して保存する処理は T4-1、#26）。esbuild の `define` で `OUCA_` の中に JSON を入れない
- `npm run push:test -- --with-bundle` は、手元のバンドルを動かす道具を足したフォルダ `dist/gas-test/` を送る（§14.8）
- `npm run push:test` は、`.clasp.test.json` から `scriptId` だけを読み、`rootDir` を `dist/gas` にした一時の設定で `clasp push` する（`scripts/push-spike.mjs` と同じ作り）。開発者の `.clasp.test.json` は変えなくてよい
  - `npm run push:test -- --pad-loader-kb=<数>` は、`dist/gas/Code.js` の末尾に、指定した KB の JavaScript のコメントを足したものを、別のフォルダ `dist/gas-padded/` に作り、そこを送る（`dist/gas/` は変えない）。ローダーのファイルの大きさの上限と、大きさによる時間の差を本物の GAS で検証するためだけに使う（§10.3 の V4）
- ビルドの後のテスト（`test/`）が、出力の置き場、一番外側の名前、モジュールの形、取り込みの境目と、ローダーにバンドルの `Code` の本文が入っていないことと、`dist/bundle/ouca-bundle.json` から作った見出しが §3.2 の決まり（ファイルの名前と種類、`Code` があること、見出しが 30,000 字以下）を満たすことを確認する

## 3. `_コード` タブの保存形式

ローダーが読み、書く。書くのは次の3つだけで、モジュールは書かない。

- 初期設定のうちローダーに置く部分（T4-1。読める保存場所がないとき、最新のリリースを取得して保存場所 A に保存する。§14.5）
- ローダーの処理（T4-7。更新と戻し）
- テスト用スクリプトにだけ送る道具（T4-1。ローダーの外のファイル）

`_コード` タブがなければ、書く処理が、書く前に作る（設計書 §2.14）。作ったタブは、`docs/to-be/spec/sheets.md` の `_コード` の行のとおりに隠し、タブ全体を保護し、色（青）を付ける。

### 3.1 置き場

| 場所 | 中身 |
|---|---|
| A 列 | 保存場所 A |
| B 列 | 保存場所 B |
| C1 | 稼働バンドルの指定の写し（§3.4） |

- 各列の1行目が保存場所の見出し、2行目から下が本文の断片
- 本文はファイルの順（見出しの `files` の順）に並べる。ファイル k の断片は、2行目から前のファイルの `cells` を足した行の後に、`cells` 行続く
- 1つのファイルだけを読める。アプリの経路で管理画面の HTML を読まない（設計書 §1、`docs/to-be/admin-requirements.md` §8.1）

### 3.2 保存場所の見出し

```json
{
  "id": "6f1c0c2e-…",
  "app": "ouca",
  "version": "1.3.0",
  "schemaVersion": 1,
  "notes": "絞り込みの見た目を変更しました",
  "files": [
    { "name": "Code", "type": "SERVER_JS", "length": 182340, "cells": 5 },
    { "name": "index", "type": "HTML", "length": 4210, "cells": 1 }
  ]
}
```

| 欄 | 決まり |
|---|---|
| `id` | 保存のたびに、書く処理が `Utilities.getUuid()` で作る。稼働バンドルの指定の `id` と照らし、保存場所の中身が書き換わっていないかを見分ける |
| `app` | `ouca` |
| `version` | バンドルのシステムのバージョン（v を付けない。例 `1.3.0`）。空でない文字列 |
| `schemaVersion` | バンドルの形式のバージョン。整数 |
| `notes` | 変更点の文。文字列 |
| `files` | ファイルの一覧。`name` は英数字、`_`、`-` の1〜40字で、重ならない。`type` は `SERVER_JS` か `HTML`。`length` は本文の字数（UTF-16 の単位）、`cells` は断片の数。どちらも0以上の整数。`Code`（`SERVER_JS`）を必ず含む |

- 見出しの JSON は 30,000 字（UTF-16 の単位）以下にする。キャッシュの1つの値に入れるため（§3.6）。超えるバンドルは保存しない（§14.5 の書き込みが確認する）

### 3.3 断片

- 本文を 45,000 字（UTF-16 の単位）ずつに分ける。サロゲートペアの途中では切らない（その場合は1字少なく切る）
- 見出し、断片、C1 の写しのすべてのセルの値の先頭に `|` を付ける。読むときは先頭の `|` を除く
  - 理由: `setValue` と `setValues` は、`=` で始まる値を数式として扱う（資料 range-setvalue-formula、資料 range-setvalues-formula）。`|` は数式、数、日付、真偽の値の始まりにならない
- 書く処理は、書く前に範囲の書式を書式なしテキスト（`@`）にし、書いた後に読み直して、書いた値と一致することを確認する（`docs/to-be/delivery-flow.md` §5.2 の工程2）。一致しなければ稼働バンドルの指定を切り替えない
- 1つのセルの字数は、`|` を含めて 45,001 字以下になる。資料 drive-sheets-cell-chars（Excel から変換すると 5万字を超えるセルは消える）と、`src/server/sheets/schema.ts` の `CELL_LIMITS` の 5万字に収まる。Sheets のセルの字数の上限は資料にないので、本番の大きさで読み直せることは検証済み（T4-0 の V1）。読み直しの確認があるので、収まらなかったときも、壊れた保存場所に切り替わらない

### 3.4 稼働バンドルの指定

```json
{ "slot": "A", "id": "6f1c0c2e-…", "prev": { "slot": "B", "id": "0b9e…" } }
```

- 置き場はスクリプトのプロパティ `OUCA_L_ACTIVE_BUNDLE` と、`_コード` タブの C1（先頭に `|`）。中身は同じにする
- `slot` は `A` か `B`、`id` は指す保存場所の見出しの `id`（空でない文字列）、`prev` は戻す先（`slot` と違う保存場所と、その `id`）か `null`
- 読めるのは、JSON として読め、上の形に合うときだけ。合わなければ、ないものとして扱う
- ふだんの読み込みはスクリプトのプロパティだけを見る。プロパティにないか読めなければ初期設定の前とする。C1 を読むのは初期設定だけ（スクリプトのプロパティはテンプレートのコピーに引き継がれないので、コピーの後の初期設定で C1 から作り直す。`docs/to-be/spikes.md` の T1-2）
- 切り替えは、スクリプトのプロパティを先に書き、続けて C1 を書く（`docs/to-be/delivery-flow.md` §5.2 の工程3）
- `prev` の `id` と、戻す先の保存場所の見出しの `id` が違えば、戻す先は書き換わっている（保存の後、切り替えの前に止まった場合など）。この扱いは T4-7（#32）で決める

### 3.5 保存場所とファイルが読めるかの判定

保存場所は、次の2つを満たすときだけ読める。

- 見出しのセルが `|` で始まる文字列で、JSON として読め、§3.2 の決まりに合う
- 見出しの `id` が、稼働バンドルの指定（戻す先を調べるときは `prev`）の `id` と同じ

保存場所のファイルは、見出しの `files` にあり、その断片のセルがすべて `|` で始まる文字列で、つないだ字数が `length` と同じときだけ読める。

### 3.6 キャッシュ

スクリプトのキャッシュ（`CacheService.getScriptCache()`）に置く。

| 鍵 | 値 |
|---|---|
| `OUCA_L.<保存場所>.<id>.h` | 見出しの JSON |
| `OUCA_L.<保存場所>.<id>.<ファイル名>.n` | 断片の数 |
| `OUCA_L.<保存場所>.<id>.<ファイル名>.<番号>` | 本文を 30,000 字（UTF-16 の単位）ずつに分けた断片（0 から数える。サロゲートペアの途中で切らない） |

- 鍵に保存場所と `id` を含むので、切り替えと上書きの後に古い内容を読まない。鍵は 250 字以下（資料 cache-put-limits）。ファイル名が 40 字以下なので、最も長い鍵でも 100 字に収まる
- 1つの値は 30,000 字以下。UTF-8 で1字（UTF-16 の1単位）は3バイト以下なので 90,000 バイト以下になり、資料 cache-put-limits の 100KB に収まる
- 期限は 21,600 秒（資料 cache-expiration-max の最大）。期限は目安で、先に消えることがある（資料 cache-expiration-hint）。1つでも欠けているか、つないだ字数が見出しの `length` と違えば、シートから読み、置き直す
- 置くのに失敗しても（例外）、読んだ内容で処理を続ける
- 1回の実行の中では、読んだ見出しと本文を覚えておき、読み直さない
- 公開した `Catalog` のキャッシュも同じ作りにする（モジュールが「メニューを公開」で置く。T4-2。読む側は T4-3）。鍵は `OUCA_M_CATALOG_HEAD`（見出しの JSON。つないだ字数 `length`、断片の数 `count`、メニューのバージョン `catalogVersion`）と `OUCA_M_CATALOG_<メニューのバージョン>_<番号>`（30,000 字ずつ。0 から数える）。読む側は、見出しの `catalogVersion` から断片の鍵を作り、つないだ字数、JSON として読めること、中の `version` が見出しの `catalogVersion` と同じことを確認して、合わなければシートから読む。置く前に古い見出しの鍵を消し、断片を置いてから、最後に見出しを置く。シートへの書き込みの途中で失敗したときも、見出しを消す。期限は 21,600 秒。置くのに失敗しても公開は成功として扱う
- 注文の結果（`placeOrder`。T4-4）のキャッシュ: 鍵は `OUCA_M_ORDER_<requestId>`（`requestId` は UUID の形。鍵が 250 字を超えるときは置かない）、値は成功した結果の JSON、期限は 21,600 秒。失敗の結果は置かない。置くのに失敗しても注文は成功として扱い、前回の結果は DB タブから探す
- 公開した `Catalog` のキャッシュを読む側（T4-3）の決まり
  - キャッシュになければ、スクリプトのロックを待たずに（`tryLock(0)`）取れたときだけ、ロックの中で `_公開データ` を読んで置き直す。公開はロックの中で `_公開データ` を書いてキャッシュを置くので、古い内容で上書きしない（資料 lock-script。本物の GAS での確認は U-2（#71））
  - ロックが取れないときは、シートから読んで返し、置かない。公開の途中で書きかけの A 列を読んだ場合は、JSON として読めずに失敗（`FAILED`）になり、誤ったメニューは返さない。1回の書き込みの途中の状態が別の実行から見えるかは未確認
  - まだ一度も公開していない（メニューのセルが空）ときは、`api` が `null` を返す

## 4. スクリプトのプロパティ

1回の実行で、`getProperties()` を1回だけ呼んで全部を読む（資料 quotas-properties-rw。個人のアカウントでは読み書きが1日 50,000 回まで）。

| 名前 | 中身 | 書く処理 |
|---|---|---|
| `OUCA_L_SPREADSHEET_ID` | Web アプリの経路で開くスプレッドシートの ID | 初期設定のうちローダーに置く部分（T4-1） |
| `OUCA_L_ACTIVE_BUNDLE` | 稼働バンドルの指定（§3.4） | 初期設定（T4-1）、ローダーの処理（T4-7） |
| `OUCA_L_LAST_UPDATED_AT` | 最後に「システムを更新」で切り替えた日時。形は `YYYY-MM-DDTHH:mm:ss+09:00`（秒まで。`src/shared/types.ts` の `IsoDateTime` の例と同じ） | ローダーの処理（T4-7） |
| `OUCA_L_STOPPED_AT` | 「システムを更新」が止まった工程の名前。止まっていなければ、ない | ローダーの処理（T4-7）。工程の名前は T4-7 で決める |

- `OUCA_L` で始まる鍵はローダーだけが書く。モジュールの鍵は `OUCA_M` で始める
- 値の大きさの上限は1つ 9KB（資料 quotas-properties-value）。どの値も 200 字に収まる

## 5. 稼働中のバンドルを決める

入口がモジュールか本文のファイルを読むとき、またはシステムのバージョンを返すときに、次の順で決める。1回の実行の中では、決めた後に変えない。

1. 稼働バンドルの指定を読む。なければ初期設定の前（入口ごとの扱いは §7）
2. 指す保存場所の見出しを読む（キャッシュ、なければシート）。§3.5 で読めれば、その保存場所が稼働中のバンドル
3. 読めないとき（`_コード` タブがない、見出しが読めない、`id` が違う）は失敗にする。例外の種類は `CodeUnreadable`（ローダーが作る例外の `name`）、止まった所は `bundle`（§8.1）
4. シートを読む処理が例外になったときは、`CodeUnreadable` にせず、ほかの失敗として扱う（§8）

- ローダーはバンドルを持たない（§2）ので、読めないときに切り替える先がない。`CodeUnreadable` は、押し直しても直らない（タブを消した、壊した）ので、入口ごとに、直し方（「システムを更新」）を案内する固定の文を出す（§8.1、§8.2）
- 4 の理由: シートを読む処理の例外は一時的なことがある（Sheets の一時的な失敗など）。押し直しで直り得るので、「システムを更新」に案内しない
- キャッシュを読む処理と、キャッシュを取り出す処理（`CacheService.getScriptCache()`）の例外は、キャッシュにない場合として扱い、シートから読む（§3.6）
- 稼働中のシステムのバージョンは、稼働中のバンドルの `version`。画面のバージョンの確認と、`doPost` の応答の `systemVersion` は、この値を使う
- 稼働中のバンドルに決めた保存場所のファイルが読めない（§3.5）ときも、`CodeUnreadable` の失敗とする。止まった所は、そのファイルを読んだ所（`module.eval` など）のまま。書く処理は書いた後に読み直して確認する（§3.3）ので、見出しが読めて本文が読めないのは、シートを手で壊した場合に限られる。直し方は「システムを更新」（復旧用のページからも押せる）
- モジュールの評価が例外になる、または返った値がオブジェクトでないときは、`CodeUnreadable` ではないほかの失敗とする。読めた保存場所のコードの不具合は、「前のバージョンに戻す」と「システムを更新」で直す（`docs/to-be/delivery-flow.md` §5.3）

## 6. モジュールに渡すものと、モジュールの形

### 6.1 モジュールに渡すもの

ローダーはモジュールの関数の第1引数に、凍結した（`Object.freeze`）`ctx` を渡す。

| 欄 | 中身 |
|---|---|
| `spreadsheet` | ローダーが開いたスプレッドシート。Web アプリの経路は保存した ID で開いたもの、メニュー OUCA と時間主導のトリガーは `getActive()` |
| `systemVersion` | 稼働中のシステムのバージョン |
| `readFile(name)` | 稼働中のバンドルのファイルを文字列で返す。キャッシュから読み、なければシートから読む。見出しの `files` にない名前は `null`。あるのに読めない（§3.5）ときは、`CodeUnreadable` の例外を投げる（入口が §8 の失敗として扱う。シートを読む処理の例外は、そのまま投げ、`CodeUnreadable` にしない） |

- 入口の引数（`doGet` と時間主導のトリガーのイベント `e`）は、第2引数でそのまま渡す
- `ScriptApp.getService().getUrl()` は渡さない（§1 のモジュールの決まり）

### 6.2 モジュールの形

モジュールの評価が返すオブジェクトは、次の欄を持てる。入口が呼ぶ欄が関数（一覧は配列）でなければ、ローダーは失敗として扱う（§8）。

| 欄 | 呼ぶ入口 | 引数 | 返すもの |
|---|---|---|---|
| `doGet` | `doGet` | `(ctx, e)` | `HtmlOutput` |
| `api` | `doPost`、予備の経路の `getCatalog`、`placeOrder` | `(ctx, body)`。`body` は JSON として読んだ本文のオブジェクト（§7.2） | JSON の文字列にできる値（`JSON.stringify` が例外を出さず、`undefined` を返さないもの）。`doPost` の応答の `data` に入る |
| `adminOps` | `adminCall` | | モジュールの操作の名前の配列 |
| `admin` | `adminCall` | `(ctx, request)`。`request` は呼び出しの JSON を読んだオブジェクト（`{ op, systemVersion, args }`） | `{ ok: true, data }` か拒否（`ModuleResponse`。`docs/to-be/spec/admin-api.md` §3） |
| `uploadOps` | `adminUpload` | | ファイルを受け取る操作の名前の配列 |
| `upload` | `adminUpload` | `(ctx, op, form)` | `ModuleResponse` |
| `menu` | `menuPublish_`、`menuExport_` | `(ctx, action)`。`action` は `publish` か `export` | なし（ダイアログはモジュールが出す） |
| `timer` | `onTimer_` | `(ctx, e)` | なし |
| `setup` | `menuSetup_` | `(ctx)` | なし（§14.6） |

- 管理画面の操作の一覧は、モジュールが `adminOps`、`uploadOps` で持つ。操作は「システムを更新」で足せる（設計書 §3.3）。ローダーは `Array.isArray(list) && list.includes(op)` で照らし、表を引かない
- モジュール（`src/server/module.ts`）の今の作り。`doGet` は `page=admin` なら `admin` の HTML、それ以外はアプリの経路（`APP_ENTRY_URL` へのリンクだけのページ）を返す。どちらも題名は `OUCA <システムのバージョンの表示>`（`formatVersionLabel(ctx.systemVersion)`）で、`addMetaTag` で viewport を付ける。`admin` の HTML が読めないときは例外を投げる（ローダーが「ページを表示できない」にする）。`api` は `getCatalog` を返し、`placeOrder` は T4-4 が作るまで例外（`FAILED`）。`index` はバンドルに残るが今は読まない（Cloudflare Pages が使えないときの予備。設計書 §1）。ほかの欄は §13 のタスクが足す。足すまで、モジュールの操作は `UNKNOWN_OP`、「調査用に書き出す」は「操作を完了できなかった」、`onTimer_` はログだけになる
- 初期設定で呼ぶモジュールの関数は `setup`（§14.6）。「列と行の追加」と「メニューの公開のやり直し」で呼ぶモジュールの関数は T4-7（#32）が決め、この表に足す。ローダーに入るので、テンプレートの前に足す

## 7. 入口ごとの処理

入口の一覧（`scripts/gas-globals.mjs`。設計書 §3.3 の6つの種類）

| 入口 | 種類 |
|---|---|
| `doGet`、`doPost` | webapp |
| `getCatalog`、`placeOrder` | api |
| `adminCall`、`adminUpload` | admin |
| `onOpen` | simpleTrigger |
| `menuPublish_`（メニューを公開）、`menuUpdate_`（システムを更新）、`menuRollback_`（前のバージョンに戻す）、`menuExport_`（調査用に書き出す）、`menuSetup_`（初期設定） | ownerMenu |
| `onTimer_`（時間主導トリガーの入口関数） | installedTrigger |

共通の決まり

- どの入口も例外を投げない。入口の中身は1つの `try` で囲み、例外は §8 の形で返す
- 所有アカウント認証は、`Session.getActiveUser().getEmail()` が空でなく、`Session.getEffectiveUser().getEmail()` と同じで、開いたスプレッドシートが null でなく（`getActive()` は、開いているスプレッドシートがなければ null を返す。資料 spreadsheetapp-getactive）、その `getOwner()` が null でなく、その `getEmail()` とも同じとき通る（設計書 §3.3、`docs/to-be/spikes.md` の T1-3 の S10、S11）。比べるのは文字列の完全な一致
- `SpreadsheetApp.getUi()` を呼ぶのは `onOpen` とメニュー OUCA の操作だけにする。Web アプリの経路（`doGet`、`doPost`、予備の経路、`adminCall`、`adminUpload`）と `onTimer_` は、失敗のときも呼ばない（資料 spreadsheetapp-getui: スクリプトが画面に触れられるのは、開いているスプレッドシートの画面だけ。それ以外の場面で呼んだときの動きは資料にないので、呼ばない作りにして頼らない）
- 「シートに触れない」は、`getSheets`、`getSheetByName`、`getRange` などシートの中を読み書きする呼び出しと、モジュールの読み込み、スクリプトのプロパティの書き込みをしないこと。スプレッドシートを開くこと（`getActive`、`openById`）、`getId`、`getOwner`、ダイアログを出すことは含めない

### 7.1 `doGet(e)`

1. 保存した ID で開く。ID がない、`openById` が例外、稼働バンドルの指定がないときは、固定の文「初期設定が済んでいない」（§8.2）のページを返す
2. 稼働中のバンドルを決め、モジュールを評価し、`doGet(ctx, e)` を呼ぶ
3. 返った `HtmlOutput` に `setXFrameOptionsMode(DEFAULT)` を付け直して返す。ほかのサイトの中に表示させない（設計書 §3.3。資料 htmloutput-xframe-default: 設定しなければ DEFAULT）
4. 稼働中のバンドルが読めない失敗（`CodeUnreadable`。§5）は、固定の文「システムを読み込めない」（お店の方に直し方を案内する文。§8.2）のページを返す
5. ほかの失敗（スクリプトのプロパティを読む処理の例外、シートを読む処理の例外、関数がない、例外、`setXFrameOptionsMode` を持たない値）は、固定の文「ページを表示できない」のページを返す

- `page=recovery` のときは、1の前に、シートを開かずにローダーの復旧用のページを返す（振り分けは T4-3（#28）、ページは T4-9（#61））
- 引数 `page` で何を返すか（管理画面、アプリの経路）はモジュールが決める（T4-3）
- 固定の文のページも `setXFrameOptionsMode(DEFAULT)` にし、題名は `OUCA` にする

### 7.2 `doPost(e)`

本文（画面から GAS へ。`Content-Type: text/plain` の JSON の文字列。設計書 §3.3）

```json
{ "op": "getCatalog" }
{ "op": "placeOrder", "order": { "requestId": "…", "systemVersion": "1.3.0", "…": "…" } }
```

- 注文はオブジェクトのまま `order` に入れる（文字列にしない）。モジュールは `body.order` を `parseOrder` で読む（`parseOrder` はオブジェクトも受け取る。`docs/to-be/spec/validation.md` §4.2）
- `op` 以外の欄の形は、モジュールと画面の取り決めで、「システムを更新」で変えられる。ローダーは見ない（設計書 §3.4）

応答（ローダーが作る。`ContentService` の `JSON` の出力）

```json
{ "ok": true, "systemVersion": "1.3.0", "data": { "…": "…" } }
{ "ok": false, "systemVersion": "1.3.0", "code": "UNKNOWN_OP", "detail": "unknown op" }
```

- `ok` はローダーとモジュールが最後まで動いたか。`data` はモジュールの `api` が返した値（注文の結果 `OrderResult` の `ok` と `code` は、この中にある）
- 拒否の `code` は `BAD_REQUEST`、`UNKNOWN_OP`、`NOT_SET_UP`、`FAILED` の4つ（`src/shared/app-api.ts` の `APP_API_REJECTION_CODES`）
- `systemVersion` は稼働中のシステムのバージョン。モジュールの成否にかかわらず入れる。`null` になるのは、`NOT_SET_UP` のときと、稼働中のバンドルを決める前に失敗した（`FAILED`。スクリプトのプロパティを読む処理が例外になった場合など）ときと、稼働中のバンドルの見出しが読めない（`FAILED`、`detail` は `failed: bundle CodeUnreadable`。§5 の 3）ときだけ。画面は `null` のとき、読み込む画面のバージョンを決められないので、読み込みの失敗として扱う（T5-1（#33））
- `detail` は画面に出さない固定の短い英文（§8.1）

順序

1. 保存した ID で開く。ID がない、`openById` が例外、稼働バンドルの指定がないときは `NOT_SET_UP`
2. 稼働中のバンドルを決める（ここでシステムのバージョンが決まる）
3. `e.postData.contents` が文字列で、JSON として読め、オブジェクト（配列と null でない）で、`op` が文字列か。違えば `BAD_REQUEST`
4. `APP_API_OPS.includes(op)`（`getCatalog`、`placeOrder`）か。違えば `UNKNOWN_OP`（管理画面の操作の名前を含む）
5. モジュールを評価し、`api(ctx, body)` を呼ぶ。本文の全体をそのまま渡す
6. 失敗（関数がない、例外、返り値が §6.2 の形でない）は `FAILED`。稼働中のバンドルが読めない（`CodeUnreadable`）ときも `FAILED`（`detail` は §8.1 の形。本文のファイルが読めないときは `systemVersion` を入れる）

### 7.3 予備の経路 `getCatalog(bodyJson)`、`placeOrder(bodyJson)`

- 引数は `doPost` と同じ本文の JSON の文字列、返り値は `doPost` と同じ応答の JSON の文字列。順序も `doPost` と同じ
- `getCatalog` は引数がない（`undefined`）とき、`{"op":"getCatalog"}` を受け取ったとみなす
- 引数が文字列でないときと、本文の `op` が入口の名前と違うときは `BAD_REQUEST`
- 理由: 画面は、どちらの経路でも同じ本文を作り、同じ応答を読める。ローダーの検証と振り分けが1つになる。本文をそのまま渡すので、後から欄を足せる（設計書 §10.3）が、予備の経路にも当てはまる

### 7.4 `adminCall(json)`

1. 所有アカウント認証のうち、active が空でなく effective と同じか。違えば `NOT_OWNER`
2. 保存した ID で開く。ID がない、`openById` が例外なら `NOT_SET_UP`
3. 所有アカウント認証のうち、`getOwner()` が null でなく、そのメールアドレスが active と同じか。違えば `NOT_OWNER`
4. 稼働バンドルの指定がなければ `NOT_SET_UP`
5. 引数が文字列で、JSON として読め、オブジェクトで、`op` が文字列か。違えば `BAD_REQUEST`
6. `LOADER_OPS.includes(op)` なら、`args` がオブジェクトかを見て（違えば `BAD_REQUEST`）、ローダーの処理を呼ぶ。モジュールを読み込まない。画面のバージョンの確認をしない。余分な欄（`systemVersion` など）は無視する
7. モジュールの操作として、`systemVersion` が文字列か、`args` がオブジェクトかを見る。違えば `BAD_REQUEST`
8. 稼働中のバンドルを決め（読めなければ `FAILED`）、`systemVersion` が稼働中のシステムのバージョンと違えば `OUTDATED`（モジュールを評価する前に比べる）
9. モジュールを評価し、`adminOps` に `op` がなければ `UNKNOWN_OP`
10. `admin(ctx, request)` を呼び、返った値（`ok` が真偽の値のオブジェクト）を JSON の文字列にして返す
11. 失敗（§5 の失敗、関数がない、例外、形の違う返り値、JSON の文字列にできない返り値）は `FAILED`

- 1と2を3より先にするのは、知らない人（active が空）に、初期設定が済んでいるかを知らせないため。active と effective が同じ人（デプロイした本人）だけが `NOT_SET_UP` を受け取り得る
- 8を評価の前にするのは、比べる相手を実際に動くバンドルのバージョンにし、古い画面には、新しいモジュールが壊れていても `OUTDATED`（再読み込み）を返すため
- ローダーの処理の `getSystemVersion` の返り値
  - `systemVersion`: 稼働中のシステムのバージョン。稼働中のバンドルの見出しが読めない（`CodeUnreadable`。§5 の 3）ときは、失敗にせず `null`（復旧用のページが、システムが読めないことと、「システムを更新」で直せることを出すため。T4-9）。シートを読む処理が例外になったときは、`null` にせず `FAILED`（一時的なことがあるので）
  - `activeSlot`: 稼働バンドルの指定の `slot`
  - `canRollback`: `prev` があり、その保存場所の見出しが §3.5 で読めるか。見出しを読む処理が例外のときは偽（失敗にしない。戻せるかの表示だけなので、今のバージョンの表示を止めない）
  - `lastUpdatedAt`: `OUCA_L_LAST_UPDATED_AT`（ないか、§4 の形でなければ null）
  - `stoppedAt`: `OUCA_L_STOPPED_AT`（ないか、空の文字列なら null。空の文字列の工程の名前はないため）
- `checkSystemUpdate`、`applySystemUpdate`、`rollbackSystem` の中身は T4-7（#32）が作る。T4-7 の前は例外として扱い、`FAILED` を返す

### 7.5 `adminUpload(form)`

- 1〜4 は `adminCall` と同じ
- 5の代わりに、`form` がオブジェクトで、隠した入力欄 `op` と `systemVersion`（`UPLOAD_FIELDS`）が文字列か。違えば `BAD_REQUEST`（資料 script-run-form-object、資料 script-run-form: form は欄の名前を鍵にしたオブジェクトで届き、file の入力は Blob）
- ローダーの処理はない。7〜11 を、`uploadOps` と `upload(ctx, op, form)` で行う

### 7.6 `onOpen(e)` とメニュー OUCA

- `e.source.getId` が関数で、`e.source.getId()` が `SpreadsheetApp.getActive().getId()` と同じときだけ動く。違うときと、確認の途中の例外では何もしない（設計書 §3.3、`docs/to-be/spikes.md` の T1-3 の S13）。`e.range` は求めない
- メニュー OUCA はローダーが作る。モジュールを読み込まない
  - 理由: 項目が指す関数は入口の一覧で決まり、モジュールは項目を足せない。モジュールが壊れても、メニューが出る
- 項目
  - 初期設定の前（§3.4）: 「初期設定」だけ
  - それ以外: 「メニューを公開」「システムを更新」「前のバージョンに戻す」「調査用に書き出す」、区切り、「初期設定」
  - スクリプトのプロパティを読む処理が例外になったとき: それ以外と同じ全部の項目（押されたときに状態を確認し直す）
- 所有アカウント認証をしない（シンプルトリガーでは active が空になり得る。資料 session-active-user-contexts、設計書 §3.3）
- シンプルトリガーの中でスクリプトのプロパティを読み、項目を変えられる（`docs/to-be/spikes.md` の読み込み方式 1、T1-2）

### 7.7 メニュー OUCA の操作

1. `getActive()` のスプレッドシートで所有アカウント認証（`getActive()` が null なら通らない）。通らなければ、固定の文「この操作は使えない」のダイアログ
2. 「初期設定」のほかは、稼働バンドルの指定がなければ、固定の文「初期設定が済んでいない」のダイアログ
3. 「メニューを公開」「調査用に書き出す」は、モジュールを評価して `menu(ctx, 'publish')`、`menu(ctx, 'export')` を呼ぶ
4. 「システムを更新」「前のバージョンに戻す」は、ローダーの処理（T4-7）。「初期設定」は §14（ローダーに置く部分と、モジュールに置く部分）
5. 稼働中のバンドルが読めない失敗（`CodeUnreadable`。§5）は、固定の文「システムを読み込めなかった」（「システムを更新」を押す案内。§8.2）のダイアログ
6. ほかの失敗は、固定の文「操作を完了できなかった」のダイアログ

- 中身を作るタスクの前（`menu` がないモジュール、T4-7 の前）は、6の扱いになる。「初期設定」の失敗は §14.2 のとおり。
- スクリプトのプロパティを読む処理の例外とシートを読む処理の例外は、6の扱い

### 7.8 `onTimer_(e)`

1. `e` がオブジェクトで、`e.triggerUid` が文字列で、`ScriptApp.getProjectTriggers()` のどれかの `getUniqueId()` と同じか（`docs/to-be/spikes.md` の T1-3 の S12。資料 events-trigger-uid: インストール型のトリガーのイベントの `triggerUid` は、イベントを出したトリガーの ID）
2. `getActive()` のスプレッドシートで所有アカウント認証（`getActive()` が null なら通らない。時間主導のトリガーで `SpreadsheetApp.getActive().getOwner()` を使えた。`docs/to-be/spikes.md` の T1-3 の S10、S14）
3. 稼働バンドルの指定があるか
4. モジュールを評価し、`timer(ctx, e)` を呼ぶ

- 1〜3 で止まったときと失敗は、ログ（`console.error`）に、入口の名前と止まった理由の種類だけを書く（§8.1）。例外を投げない（投げると失敗のまとめのメールが届く。資料 installable-triggers-error-email）

## 8. 失敗の返し方と固定の文

### 8.1 入口ごとの返し方

| 入口 | 返すもの |
|---|---|
| `adminCall`、`adminUpload` | 拒否の JSON の文字列（`docs/to-be/spec/admin-api.md` §4）。例外は、`adminCall` の `getSystemVersion` が稼働中のバンドルの見出しを読めないとき（`CodeUnreadable`）で、拒否にせず `systemVersion` を `null` にした結果を返す（§7.4） |
| `doPost`、予備の経路 | §7.2 の応答の JSON |
| `doGet` | 固定の文のページ。`CodeUnreadable` は専用の文（§8.2） |
| メニュー OUCA の操作 | 固定の文のダイアログ（`SpreadsheetApp.getUi().alert`）。`CodeUnreadable` は専用の文（§8.2） |
| `onOpen` | 何もしない（§7.6） |
| `onTimer_` | ログだけ |

- `detail` とログの文は、画面に出さない固定の短い英文にする。例外の文は入れない（メールアドレスが入り得る。設計書 §3.3）
  - 形は `<理由>` か `<理由>: <止まった所> <例外の種類>`。例 `not owner`、`not set up`、`bad request: op`、`unknown op`、`outdated`、`failed: module.admin TypeError`
  - `<理由>` の文は次だけ。開発者がログを読む手がかりで、テンプレートの後に変えられない
    - 拒否の `detail`: `not owner`、`not set up`、`bad request: json`、`bad request: args`、`bad request: form`、`bad request: body`、`bad request: op`、`unknown op`、`outdated`
    - `onTimer_` の止まったときのログ: `bad event`、`unknown trigger`、`not owner`、`not set up`
    - 失敗: `failed`（止まった所と例外の種類が続く）
  - 例外の種類は、例外が `Error` なら `name`、そうでなければ `typeof` の結果。英字だけの 40 字以下でなければ `Error` にする。種類を調べる処理が例外になったときも `Error` にする（入口が例外を投げないため）
  - 止まった所は次のどれか。入口ごとに違う名前を付けない（ログの行の先頭に入口の名前があるので、入口は区別できる）

    | 止まった所 | 処理 |
    |---|---|
    | `auth` | 呼んだ人の確認。所有アカウント認証と、`onTimer_` のトリガーの確認（§7.8 の 1） |
    | `props` | スクリプトのプロパティを読む |
    | `open` | 開いているスプレッドシートを取り出す（メニュー OUCA と `onTimer_` の `getActive()`）。保存した ID で開く処理の例外は、失敗でなく初期設定の前として扱う（§7.4 の 2） |
    | `bundle` | 稼働中のバンドルを決める（§5）。`_コード` タブがない、見出しが読めない、`id` が違うときは、例外の種類が `CodeUnreadable` |
    | `module.eval` | モジュールを評価する。`Code` を読む、評価して返った値がオブジェクトでない、呼ぶ欄がない、欄が関数でない、`adminOps` か `uploadOps` が配列でないときも、ここ |
    | `module.<欄>` | モジュールの欄を呼ぶ（`module.doGet`、`module.api`、`module.admin`、`module.upload`、`module.menu`、`module.timer`、`module.setup`）。欄の返り値の形が違うときも、ここ（`doGet` が HtmlOutput でない、`api` が JSON にできない、`admin` と `upload` が `ok` を真偽の値で持たない、JSON にできない） |
    | `loader.<処理>` | ローダーの処理。`adminCall` のローダーの操作（`loader.<op>`）と、メニューの「システムを更新」「前のバージョンに戻す」「初期設定」（`loader.update`、`loader.rollback`、`loader.setup`） |
    | `unknown` | 上のどれにも当たらない所。依頼の本文の読み取りなどは例外を投げない作りなので、出たらローダーの不具合 |
- 入口が失敗（`FAILED`、固定の文の「ページを表示できない」「操作を完了できなかった」「システムを読み込めない」「システムを読み込めなかった」。`CodeUnreadable` も含む）を返すとき、`onTimer_` と同じく、`console.error` に1行を書く。形は `<入口の名前>: <detail の形の文>`（例 `menuPublish_: failed: module.menu TypeError`、`doGet: failed: bundle CodeUnreadable`）。`adminCall` の `getSystemVersion` が `systemVersion` を `null` で返すのは失敗でないので、書かない。オーナーから「完了できなかった」と連絡を受けたとき、開発者がスクリプトの実行の記録で調べられるようにするため。拒否（`NOT_OWNER`、`NOT_SET_UP`、`BAD_REQUEST`、`UNKNOWN_OP`、`OUTDATED`、`BUSY`、「この操作は使えない」「初期設定が済んでいない」）では書かない（知らない人の呼び出しで記録が埋まらないため）
- 所有アカウント認証の途中の例外（`Session`、`getOwner` などの呼び出し）は、拒否でなく失敗（止まった所 `auth`）にする。どの入口でも、例外のときは何もせずに止まる。知らない人の呼び出しは例外にならず、active が空になって拒否になる（`docs/to-be/spikes.md` の T1-3 の S11、T1-6 の A2）ので、この扱いで記録が埋まることはない

### 8.2 固定の文

ローダーの中に持つ文（テンプレートの後に変えられない）。文の中の「」も含めて、そのまま出す。画面が code から選ぶ文は `docs/to-be/spec/validation.md` §5 にある。

| 場面 | 文 |
|---|---|
| `doGet` で、初期設定が済んでいない（だれでも見る） | `このページは、まだ準備ができていません。お店の方は、スプレッドシートを開いて「OUCA ▸ 初期設定」を押してください。` |
| `doGet` で、ページを表示できない（例外、モジュールを評価できない。`CodeUnreadable` を除く） | `ページを表示できませんでした。時間をおいて、開き直してください。` |
| メニュー OUCA で、所有アカウント認証が通らない | `この操作は、お店のスプレッドシートを持っている Google アカウントでログインしたときだけ使えます。` |
| メニュー OUCA で、初期設定が済んでいない | `初期設定が済んでいません。「OUCA ▸ 初期設定」を押してから、もう一度操作してください。` |
| メニュー OUCA で、操作を完了できなかった（例外、モジュールを評価できない。`CodeUnreadable` を除く） | `操作を完了できませんでした。もう一度押してください。解決しないときは、開発者に連絡してください。` |
| `doGet` で、システムを読み込めない（`CodeUnreadable`。だれでも見る） | `ページを表示できませんでした。お店の方は、復旧用のページを開くか、スプレッドシートの「OUCA ▸ システムを更新」を押して、システムを更新してください。` |
| メニュー OUCA の「メニューを公開」「調査用に書き出す」で、システムを読み込めなかった（`CodeUnreadable`） | `システムを読み込めませんでした。「OUCA ▸ システムを更新」を押してください。` |
| 初期設定で、タブの一部だけがある（`{足りないタブ}` は「、」でつなぐ） | `初期設定を止めました。次のタブがありません: {足りないタブ}。消したタブを元に戻してから、もう一度押してください。戻せないときは、開発者に連絡してください。` |
| 初期設定の、/exec の URL を貼る欄の題名 | `初期設定が済みました` |
| 初期設定の、/exec の URL を貼る欄の文 | `デプロイを作った後は、そのときに控えた URL（https://script.google.com/macros/s/… で始まり /exec で終わるもの）をここに貼って、OK を押してください。管理画面と復旧用のページを開くリンクを出します。デプロイをまだ作っていないときは、何も貼らずに OK を押してください。` |
| 初期設定で、貼る欄が空（デプロイを作るよう案内する） | `デプロイを作ってください。「拡張機能 ▸ Apps Script」でエディタを開き、「デプロイ ▸ 新しいデプロイ」でウェブアプリのデプロイを作ります。出た URL（/exec で終わるもの）を控えてから、もう一度「OUCA ▸ 初期設定」を押して貼ってください。` |
| 初期設定で、貼った URL の形が違う | `貼った URL の形が違います。デプロイを作ったときに出た、https://script.google.com/macros/s/ で始まり /exec で終わる URL を貼ってください。もう一度「OUCA ▸ 初期設定」を押すと、貼り直せます。` |
| 初期設定の、2つのリンクの画面の題名 | `管理画面と復旧用のページ` |
| 初期設定の、2つのリンクの画面の本文（「管理画面」「復旧用のページ」の2つのリンクの下に出す） | `それぞれ開いて、ブックマークしてください。管理画面は、お店のスプレッドシートを持っている Google アカウントだけでログインしたブラウザで開いてください。` |

- 画面の文言に「所有アカウント」を使わない。メールアドレスを出さない（`docs/to-be/spec/validation.md` §5）

## 9. ロックの補助

- `withLock(lock, timeoutMs, fn)`（`src/shared/lock.ts`）は、`lock.tryLock(timeoutMs)` が偽なら `{ ok: false, code: 'BUSY' }` を返し、真なら `fn()` を呼んで `{ ok: true, value }` を返す。`fn` が例外を出しても、`finally` で `releaseLock()` を呼ぶ。資料 lock-release では、ロックは実行が終わると外れるが、要らなくなったらすぐ外すのがよいとされている。`finally` で外すのは、例外の後に同じ実行で別の処理を続けても、ほかの実行を待たせないため
- ロックの中でスプレッドシートに書く処理は、`fn` の中の `finally` で `SpreadsheetApp.flush()` を呼ぶ（書く途中で例外になったときも、ロックを外す前に呼ぶ。書きかけの変更が、ロックを外した後に別の実行の書く処理と重なって確定しないように）。資料 lock-flush に、スプレッドシートを使うときは、外す前に flush を呼び、待っている変更をロックを持つ間に確定させるとある。`withLock` は GAS のグローバルを使わない（偽物を置かずにテストできるように）ので、flush は呼ぶ側が持つ。書くかどうかを知っているのは呼ぶ側だけでもある。T4-0 の入口は `withLock` を使わない。使う T4-4、T4-7、T4-8 が、flush を呼ぶことと、外す前に呼ぶ順番をテストで確認する（§13）
- ローダーとモジュールは、どちらも `LockService.getScriptLock()` を渡す。同じスクリプトのロックなので、ローダーの処理とモジュールの操作は同時に動かない
- 待つ時間は、使う処理ごとに決める（ローダーの処理は T4-7、モジュールの操作は T4-4、T4-8）
- 注文（`placeOrder`。T4-4）のロックを待つ時間は 10 秒。取れなければ `BUSY` を返すので、お客さんが `BUSY` を受け取るまでの時間になる。通知メールの失敗を `_記録` に書く短いロックは 3 秒待ち、取れなければ書かずに捨てる（注文は成功のまま）

## 10. GAS の動作の根拠

### 10.1 検証済み（`docs/to-be/spikes.md`）

| 動作 | 項目 |
|---|---|
| 保存したコードを `new Function` で評価し、メニュー、onOpen、doGet、google.script.run、時間主導のトリガーから動かせる。onOpen の中でシート、スクリプトのプロパティ、キャッシュを読める | 読み込み方式 1 |
| キャッシュから読むとシートより速い（約 16,000 字で、キャッシュから 0.04〜0.12 秒、シートから 0.27〜0.57 秒。シートは1回だけ 1.8 秒）。本番に近い大きさでも、キャッシュから最大 0.125 秒、シートから最大 0.926 秒だった（検証済み。T4-0 の V3cache、V3sheet） | 読み込み方式 2 |
| スクリプトのプロパティはテンプレートのコピーに引き継がれず、`_コード` タブとその保護は引き継がれる。プロパティがない初期設定の前のコピーでは、ローダーが少しの項目（「初期設定」など）だけのメニュー OUCA を出した | T1-2 の 5、追加の確認 |
| 所有アカウントが、メニュー、画像のボタン、インストール型の編集トリガー、時間主導のトリガーから動かすと、active、effective、`SpreadsheetApp.getActive().getOwner()` のメールアドレスが取れて一致する。知らない人とログインしていない人がデプロイから呼ぶと active が空 | T1-3 の S10、S14、S11 |
| `triggerUid` は `getProjectTriggers()` の `getUniqueId()` と一致する | T1-3 の S12 |
| 値だけのオブジェクトと Blob は、本物のシートのオブジェクトの確認を通らない | T1-3 の S13 |
| 末尾が `_` の関数を、メニュー、時間主導のトリガー、インストール型の編集トリガーから呼べる（google.script.run から呼べないことは 資料 script-run-private） | T1-3 の S02、S03、S09 |
| doGet の中の `getUrl()` は開いたデプロイの URL、メニューからの `getUrl()` はアーカイブ済みの古いデプロイの URL | T1-3 の S17、T1-6 の G1 |
| GitHub のリリースの添付ファイルを `UrlFetchApp` で認証なしに取れる。転送をたどり、本文は JSON として読めた（出した直後の数十秒は古い中身が返った） | 読み込み方式 7 |
| 画面が `fetch` の POST（`Content-Type` は `text/plain`、本文は JSON の文字列、独自のヘッダーなし）で `doPost` を呼ぶと、応答の JSON を iPhone の Safari と Chrome、PC の Chrome で読めた。`doPost` が例外を捕まえて JSON で返すと読めた。捕まえずに投げると、画面は応答を読めなかった | T1-7 の P1、P3、P3-throw |

### 10.2 資料にある（Google の公式の資料）

資料にあるだけでは検証済みにしない（`CLAUDE.md` の「判断の根拠」）。「設計の扱い」の列に、頼らない作りにしたもの（確認するテスト）と、頼るので本物で検証するもの（§10.3 の項目）を書く。

| 動作 | 資料 | 設計の扱い |
|---|---|---|
| キャッシュの鍵は 250 字まで、値は 100KB まで、項目は 1,000 まで。期限は最大 21,600 秒で、目安にすぎない | 資料 cache-put-limits、資料 cache-item-cap、資料 cache-expiration-max、資料 cache-expiration-hint | 上限に頼る（§3.6 の値の字数と期限）。大きい断片まで置けて読めることは検証済み（T4-0 の V2、V2b）。期限より先に消えることには頼らない（欠けたらシートから読む。D6 のテスト） |
| `setValue`、`setValues` は `=` で始まる値を数式として扱う | 資料 range-setvalue-formula、資料 range-setvalues-formula | 数式にならないことに頼る（`\|` の接頭辞と書式なしテキスト）。検証済み（T4-0 の V1、V1b） |
| `getOwner()` は、共有ドライブのファイルでは null | 資料 spreadsheet-getowner | 頼らない。null なら所有アカウント認証が通らない（S4 のテスト） |
| `getActive()` は、開いているスプレッドシートがなければ null を返す | 資料 spreadsheetapp-getactive | 頼らない。null なら所有アカウント認証が通らない（F8 のテスト） |
| `getUi()` で画面に触れられるのは、開いているスプレッドシートの画面で、スクリプトがそのスプレッドシートに紐づくときだけ（それ以外の場面で呼んだときの動きは書かれていない） | 資料 spreadsheetapp-getui | Web アプリの経路と `onTimer_` では呼ばない（F4 のテスト）。onOpen とメニューで画面に触れられることは検証済み（読み込み方式 1）。ローダーのメニューでも検証済み（T4-0 の V5） |
| シンプルトリガーは承認の要るサービスを使えず、動かした人を特定できないことがあり、30 秒まで。`doGet`、`doPost` にはこの制限がない | 資料 simple-triggers-auth、資料 simple-triggers-identity、資料 simple-triggers-time、資料 simple-triggers-web | 頼らない。onOpen は所有アカウント認証をせず、モジュールを読まない（D16、S9 のテスト）。onOpen の中でプロパティを読めることは検証済み（読み込み方式 1、T1-2） |
| Open のイベントは `source` を持つ。時間主導のイベントは `triggerUid` を持つ | 資料 events-open-source、資料 events-trigger-uid | `source` に頼る（§7.6 の確認）。検証済み（T4-0 の V5）。`triggerUid` は検証済み（T1-3 の S12） |
| `doPost` の本文は `e.postData.contents`。応答は `HtmlOutput` か `TextOutput` | 資料 web-output、資料 web-post-contents | 本文の読み方と JSON の応答に頼る。§7.2 の応答の形は検証済み（T4-0 の V7）。`text/plain` の本文と応答を画面が読めることは検証済み（T1-7 の P1） |
| `getActiveUser()` のメールアドレスは、その人の承認なしに動く場面（シンプルトリガー、「自分として実行」の Web アプリなど）では取れず、空になる。開発者本人が動かすときと、開発者と同じ Google Workspace のドメインの人には、この制限がふつう当たらない | 資料 session-active-user、資料 session-active-user-contexts、資料 session-active-user-exception | 空なら認証が通らない（S4 のテスト）。所有アカウントで取れることと、知らない人で空になることは検証済み（T1-3 の S10、S14、S11）。ローダーの `adminCall` でも検証済み（T4-0 の V6） |
| google.script.run は、値、オブジェクト、配列、ただ1つの引数の form を渡せる。form は欄の名前を鍵にしたオブジェクトで届き、file は Blob。末尾 `_` の関数は呼べない | 資料 script-run-params、資料 script-run-form-object、資料 script-run-form、資料 script-run-private | form の欄が文字列で届くことに頼る（§7.5 の検証。D15 のテスト）。検証済み（T4-0 の V6）。末尾 `_` の関数を呼べないことには頼らない（メニューの操作も所有アカウント認証をする。S4 のテスト） |
| `setXFrameOptionsMode` を設定しなければ DEFAULT | 資料 htmloutput-xframe-default | 頼らない。ローダーが DEFAULT を付け直す（D10 のテスト） |
| `tryLock(timeoutInMillis)` は取れなければ偽 | 資料 lock-trylock | T4-0 の入口は、ロックの補助の関数を呼ばない。例外になっても `fn` は呼ばれない（D20 のテスト）。`getCatalog` は、キャッシュを置き直すときのロック（`tryLock(0)`）に頼る（資料 lock-script。§3.6）。ロックで同時に動かないことの検証は、U-2（#71）と T4-7（#32）で行う |
| `getProjectTriggers()` は、このプロジェクトと今のアカウントに紐づく、インストール型のトリガーをすべて返す | 資料 scriptapp-project-triggers | `triggerUid` との一致は検証済み（T1-3 の S12）。一致しなければ止まる（S8 のテスト） |
| インストール型のトリガーの関数が例外を出すと、画面には何も出ず、失敗のまとめのメールが届く | 資料 installable-triggers-error-email、資料 installable-triggers-errors | 頼らない。`onTimer_` は例外を投げずにログを出す（S8、F3 のテスト） |
| スクリプトのプロパティは、値 9KB まで、全体 500KB まで、読み書きは個人のアカウントで1日 50,000 回まで。1回の実行は 6 分まで | 資料 quotas-properties-value、資料 quotas-properties-total、資料 quotas-properties-rw、資料 quotas-runtime | 読むのは1回の実行で1回だけ（D7 のテスト）。値はどれも 1KB に満たない。6 分は V1〜V3 の操作を分けて収める |
| Excel から変換すると、5万字を超えるセルは消える（Sheets のセルの上限そのものは書かれていない） | 資料 drive-sheets-cell-chars | セルの字数（45,001 字）に頼る。検証済み（T4-0 の V1、V1c） |
| `fetch` は `muteHttpExceptions` が真なら、失敗の応答番号でも例外にならず応答を返す。応答の番号は `getResponseCode()` で読む | 資料 urlfetch-mute-http-exceptions、資料 httpresponse-code | 応答の番号が 200 のときだけ使う（§14.5 の例外のテスト）。通信の失敗の例外は、同じ形の例外にする |
| `Utilities.getUuid()` は UUID の文字列を返す | 資料 utilities-getuuid | 保存のたびの見出しの `id` に使う（§3.2）。同じ値を2回返すことには頼らない |
| `ui.prompt` は入力欄のあるダイアログを開き、入れた文字は `getResponseText()` で取れる。閉じるボタンは `Button.CLOSE` を返す。`showModalDialog` は HTML の中身を持つダイアログを開く | 資料 ui-prompt、資料 promptresponse-text、資料 promptresponse-close、資料 ui-showmodaldialog | §14.7 の貼る欄と2つのリンクの画面に頼る。本物で出ることは未確認（§10.3 の V8） |
| `deleteSheet` は指定したタブを消す。保護は警告つきにできる。`getCharts()` はタブのグラフの配列を返し、`getOptions()` は高さ、色、軸などの設定を返す | 資料 spreadsheet-deletesheet、資料 protection-warning-only、資料 sheet-getcharts、資料 embeddedchart-options | 既定の空のタブを消す。`_コード` の保護を警告つきにする。グラフを題名で見分けることは、`getOptions().get('title')` で題名を読めることが資料にないので未確認（§14.6、§14.11） |

### 10.3 本物の GAS での検証

ローダーはテンプレートの後に直せない（設計書 §3.4）。ローダーが頼る動作は、開発者のテスト用スプレッドシートとテスト用スクリプトで検証する。結果は `docs/to-be/spikes.md` の T4-0 にある。

| 項目 | 検証すること | 検証のコードと手順 | 結果ごとの設計への影響 |
|---|---|---|---|
| V1〜V3 | `_コード` の保存形式とキャッシュの置き方が本番の大きさで元どおりに読めるか。読む時間。1つのセルに5万字が入るか（V1c。設計書 §2.13、§2.17） | `spikes/T4-0-storage/`（設計は `DESIGN.md`、手順は `README.md`）。`npm run push:spike -- T4-0-storage` で送り、メニューの項目を順に押す | `spikes/T4-0-storage/DESIGN.md` §5 の判定の表 |
| V4 | ローダーが大きいと、お客さんの通信がどれだけ遅くなるか（ローダーはバンドルを持たない。ローダーの大きさに比例する見込みで、3000KB を付けて測る）。3000KB を付けたローダーを送れて、動くか | スクリプトのプロパティを置く前に、`npm run push:test`、`npm run push:test -- --pad-loader-kb=3000`、もう一度 `npm run push:test` の順に送る。送るたびにデプロイを新しいバージョンにし、`npm run check:post -- <デプロイの URL> 20 --scene=before-setup` で `doPost` を20回呼んで時間を記録する（`NOT_SET_UP` が返る経路なので、モジュールを読まず、ファイルの大きさの分だけを測れる）。付けないものを2回測るのは、通信の揺れを見るため。手順の細部は `spikes/T4-0-storage/README.md` の「ローダーの確認」 | 送れない大きさがあれば、ローダーの大きさの上限を見直す（テンプレートの前）。3000 まで送れたら、次の式で足す時間を出し、判定する。ファイルの大きさの分 = max(0, 3000 の中央値 − 付けないものの2回の中央値の小さいほう) × ローダーの大きさ（KB）÷ 3000。ローダーの大きさは `dist/gas/Code.js` のバイト数 ÷ 1024。足す時間 = ファイルの大きさの分 + V3 のキャッシュから読む時間の最大（125 ms。T4-0 の V3cache）。250 ms 以下なら、そのまま。超えたときは、メニューを毎回新しく取得する（設計書 §4.2）ので、待ちはスプラッシュで見せる。測った数字を添えて、扱い（コードの圧縮、時間主導のトリガーでキャッシュを切らさない、お客さんの経路だけの小さいファイル、目安の見直し）を開発者に選んでもらう |
| V5 | onOpen が本物の `e.source` で動き、プロパティの有無で項目が変わるか。メニューの操作がダイアログを出すか | スプレッドシートを開き直す。プロパティを置く前は「初期設定」だけ、置いた後は全部の項目が出るか。「初期設定」「メニューを公開」を押して「操作を完了できなかった」の文が出るか | 検証済み（T4-0 の V5）。期待どおり |
| V6 | `adminCall` の所有アカウント認証が本物で分かれるか。`adminUpload` の form の欄が文字列で届くか | デプロイの URL を、所有アカウントのブラウザと、ログインしていないブラウザ（シークレットウィンドウ）で開き、開発者ツールで `google.script.run` から `adminCall` の `getSystemVersion` と、`op` と `systemVersion` の欄を持つ form の `adminUpload` を呼ぶ（`systemVersion` には、所有アカウントで `getSystemVersion` が返したバージョンを入れる。違うバージョンだと `OUTDATED` になり、`UNKNOWN_OP` と見分けられない） | 検証済み（T4-0 の V6）。所有アカウントは結果、ログインしていないブラウザは `NOT_OWNER`、form は `UNKNOWN_OP` で、期待どおり |
| V7 | `doPost` が本物で §7.2 の応答の形を返すか | `getCatalog`、JSON でない本文、一覧にない操作の3つを送り、`FAILED`、`BAD_REQUEST`、`UNKNOWN_OP` が `systemVersion` 付きで返るかを判定した。`check:post` にこの場面はない（検証済みなので測り直さない） | 検証済み（T4-0 の V7）。`FAILED`、`BAD_REQUEST`、`UNKNOWN_OP` が `systemVersion` 付きで返り、期待どおり。`_コード` が読めないとき、`getCatalog` は `FAILED`（`systemVersion` は `null`）になる（この表の下の注）。応答の形は §7.2 のとおり |
| V8 | 初期設定の貼る欄が本物で出て、貼った文字が取れ、2つのリンクの画面でリンクが新しいタブで開くか。テンプレートの後に直せないローダーの処理なので、テンプレート（T6-2）の前に確認する（§14.7） | U-2（#71）で、テスト用スプレッドシートの「OUCA ▸ 初期設定」を押し、空、形が違う、合う URL、キャンセル、閉じるボタンを順に試す | 出ない、取れない、開けないときは、貼る欄の作り方を直す（テンプレートの前） |

- V4 は、スクリプトのプロパティを置く前（初期設定の前）に測る。V5 の後半、V6、V7 の前提: スクリプトのプロパティに `OUCA_L_SPREADSHEET_ID`（テスト用スプレッドシートの ID）と `OUCA_L_ACTIVE_BUNDLE`（`{"slot":"A","id":"none","prev":null}`）を、開発者が Apps Script の「プロジェクトの設定」で置く。`_コード` タブがなく稼働中のバンドルが読めないローダーでは、V6 の `adminUpload` は `UNKNOWN_OP` でなく `FAILED`、V7 の `getCatalog` は `FAILED`（`detail` は `failed: bundle CodeUnreadable`、`systemVersion` は `null`）になる（実機では未確認。`docs/to-be/spikes.md` の T4-0 の末尾の項目）
- 250 ms の理由は `spikes/T4-0-storage/DESIGN.md` §5 と同じ（お客さんの1回目の通信を3秒に収める）。目安の 3 秒は T1-7 の判定の表の目安で、オーナーやお客さんの要望として確認した数字ではない。ローダーが足す時間は、ファイルの大きさの分（V4）と、モジュールを読んで評価する分（V3）の和なので、V4 で足して判定する
- 3000KB を付けて測り、ローダーの大きさの分に比例で見積もる。ローダーは 3000KB より十分小さく、差をそのまま測ると通信の揺れに埋もれるため。比例するのは確認した事実ではなく、見込み
- `check:post` の `--judge-size` は、付けないもの1回目の中央値、2回目の中央値、3000 のものの中央値、ローダーの大きさ（KB）、V3 のキャッシュから読む時間の最大（`maxMs`）の5つをコンマで区切って受け取り、上の式で判定する
- ローダーが足す時間は目安（250 ms）に収まる（検証済み。T4-0 の V4）。ローダーがバンドルを持つと、バンドルの大きさの分だけ足す時間が増えるので、持たない（§12）
- T4-1 の、`_コード` に書いて読み直す処理（テスト用スクリプトの道具と初期設定が使うもの）で、本番の大きさのバンドルを書いて読み直せるかは、U-2（#71）で確認する

ローダーは、頼らずに済む動作には頼らない作りにしている。`_コード` は書いた後に読み直して確認してから切り替える。

## 11. テストの偽物と本物の対応

GAS の API は、Vitest の `vi.stubGlobal` で置いた偽物でテストする。偽物は次のとおり本物に合わせる。違い得る点は、テストで頼らない。

| 偽物 | 本物と同じにする点（根拠） | 違い得る点 |
|---|---|---|
| `Session` | active、effective の `getEmail()` が文字列を返す。知らない人では active が空（T1-3 の S11、資料 session-active-user） | 同じドメインの人の扱い。このシステムは個人のアカウントで使うので、テストしない |
| `SpreadsheetApp` | `getOwner()` は null になり得る（資料 spreadsheet-getowner）。`getActive()` は null になり得る（資料 spreadsheetapp-getactive）。`getUi()` の呼び出しを記録する | 開けないときの `openById` の動き。未確認（SpreadsheetApp の openById の説明にも検証の結果にもない。例外と書かれているのは openByUrl だけ）。偽物は既定で例外を投げ、設定で null も返す。ローダーはどちらも開けないとして扱い、そのことをテストで確認する（D13(b)、D10 などの「openById が null」の行）。例外の文の中身（ローダーは使わない）。`getUi()` はどの場面でも使える（本物で Web アプリとトリガーから呼んだときの動きは、資料 spreadsheetapp-getui に書かれていない。ローダーがそこで呼ばないことをテストで確認する。§7）。`ui.alert` の返り値（ローダーは使わない）。開いたスプレッドシートの `via` は、`ctx.spreadsheet` の出どころをテストが見分けるための、偽物だけの印 |
| シートの範囲（`_コード`） | `getValues` は2次元の配列で、空のセルは空の文字列（資料 range-getvalues-2d、資料 range-getvalues-empty）。書いた値をそのまま返す（本物で元どおりに読めることは検証済み（T4-0 の V1）） | 書式なしテキストでの保ち方と、`=` で始まる値を数式にする動き（再現しない。`\|` を付けるので頼らない。§3.3、§10.3）。範囲の大きさの上限（偽物は 1000 行、26 列を超えると例外。本物の行と列の数はタブごとに違う。見出しを読むときは、空のセル（§3.5 で読めない）は `CodeUnreadable`、例外はほかの失敗（止まった所 `bundle`）にする。§5 の 3、4。稼働中のバンドルのファイルの断片を読むときも、空のセルは `CodeUnreadable`、例外はほかの失敗にする。§5、§6.1） |
| `PropertiesService` | `getProperties()` は全部の鍵と文字列の値のオブジェクト（資料 properties-getproperties）。`getProperties` と `getProperty` の呼び出しを数える | 値の大きさと全体の上限（資料 quotas-properties-value、資料 quotas-properties-total。再現しない。どの値も 200 字に収まる。§4） |
| `CacheService` | 値は文字列。`getAll` はない鍵を結果に含めない（資料 cache-getall）。項目が先に消えることがある（テストが消す。資料 cache-expiration-hint） | 100KB の数え方（資料 cache-put-limits。30,000 字に抑えるので、どちらでも収まる）。上限を超えたときの動き（偽物は例外。ローダーは置くのに失敗しても続ける。§3.6）。期限では消えない。1,000 項目の上限（資料 cache-item-cap。ローダーは欠けた項目をシートから読み直すので頼らない） |
| `ScriptApp` | `getProjectTriggers()` の要素が `getUniqueId()` を持つ（資料 scriptapp-project-triggers、資料 trigger-unique-id、T1-3 の S12） | ID の形 |
| `HtmlService`、`ContentService` | `setXFrameOptionsMode`、`setTitle`、`setMimeType` が自分を返す（資料 htmloutput-chaining、資料 textoutput-chaining） | 出力の中身の扱い。`setXFrameOptionsMode` の呼び出しの記録は偽物だけの欄（本物の HtmlOutput には読み取る方法がない） |
| `LockService` | `tryLock` は取れなければ偽を返す（資料 lock-trylock） | 待つ時間（偽物は待たない）。偽物は、呼ぶ順に結果を切り替える設定を持つ（失敗の記録のロックが取れない場合のテスト用）。同じ実行の中で、取った後にもう一度 `tryLock` を呼んだときの動き（未確認。注文の処理は入れ子にしない） |
| `MailApp` | 1日にメールを送る相手の数は、個人のアカウントで100まで（資料 quotas-email-recipients） | `sendEmail(宛先、件名、本文)` の引数の形、送信の失敗が例外になること、例外の文（`Service invoked too many times for one day: email.` など。validation.md §6.2）（いずれも未確認。U-2（#71）で確認）。偽物は、3つの文字を受け取って送れた内容を記録し、失敗は設定した文の例外にする。宛先と本文の検査（偽物は形式の誤りを例外にしない）、1日の上限の数え方（偽物は数えない）、オブジェクト形式の引数とオプション（偽物は記録するだけ）、送信までの時間 |
| `createTextFinder`（範囲とタブ） | （資料の一覧にない。同じに振る舞うと言える点はない） | 範囲の中のセルから文字が合うセルを探すこと、`matchEntireCell`、`findNext()` が見つからないと null を返すこと、既定の大文字小文字の扱い、複数が合ったときの `findNext()` の順、非表示の列を探せるか、数式のセルを探すか、書式で表示が変わるセルの表示の文字（どれも未確認。U-2（#71）で確認）。偽物は、表示の文字で探し、`matchEntireCell`、`matchCase` を持ち、既定は大文字小文字を区別せず、上から下と左から右の順で、非表示の列を探し、数式のセルを探さない。注文の再送の検出は非表示のリクエストID列を探すので、U-2 で必ず確認する |
| `UrlFetchApp` | `fetch(url, { muteHttpExceptions: true })` は、失敗の応答番号でも例外にならず応答を返す。応答は `getResponseCode()` で番号を、`getContentText()` で本文を返す（資料 urlfetch-mute-http-exceptions、資料 httpresponse-code）。転送をたどった後の応答を返す（検証済み。読み込み方式 7） | 転送そのもの（偽物は最後の応答だけを返す）。通信の失敗の例外（偽物は設定で例外を投げる）。リリースを出した直後に古い中身が返ること（読み込み方式 7。再現しない）。文字コードの扱い（偽物は文字列をそのまま返す。`getContentText()` は資料の一覧にない） |
| `Utilities.getUuid` | 呼ぶたびに UUID の文字列を返す（資料 utilities-getuuid） | UUID の形の細部（偽物は UUID の形の文字列を返すが、形に頼らない。頼るのは、保存のたびに違う値になること） |
| `Utilities.computeDigest` | `computeDigest(algorithm, value, charset)` は、文字列を指定した文字コードで読み、指定した方式のダイジェストを、バイトの配列で返す（資料 utilities-computedigest-charset、資料 utilities-computedigest-return）。偽物は SHA_256 と UTF_8 だけを持つ | バイトの範囲（偽物は符号つきの -128〜127 で返す。本物が符号つきか 0〜255 かは未確認）。ほかの方式と文字コード。ダイジェストを使う処理は、-128〜127 と 0〜255 のどちらでも同じ結果になるようにし、偽物のどちらの範囲にも頼らない |
| 日時のセル（DB の受付日時、`_記録` の日時の `getDisplayValues`） | （資料の一覧にない。同じに振る舞うと言える点はない） | 本物のシートが、書いた ISO の文字を日時の値に変えると、表示の文字が ISO でなくなり、`Date.parse` が NaN になり得る（未確認。偽物は書いた文字のまま返す。U-4（#73）で確認する）。ホームの今週の注文と通知メールの失敗の件数に影響する |
| `ui`（`prompt`、`alert`、`showModalDialog`） | `prompt` は押されたボタンと入れた文字を返す。閉じるボタンは `Button.CLOSE`（資料 ui-prompt、資料 promptresponse-text、資料 promptresponse-close）。`showModalDialog` は HTML の出力を受け取る（資料 ui-showmodaldialog）。呼び出しと、渡した題名と文を記録する | 画面での見え方、入力欄の文字の前後に空白が付くこと（偽物は設定した文字をそのまま返す）、リンクが新しいタブで開くこと（未確認。§10.3 の V8）。`alert` の返り値（ローダーは使わない） |
| シートの作成と削除（`insertSheet`、`getSheetByName`、`deleteSheet`） | 名前でタブを探せる。`insertSheet(name, index)` は、指定した位置（0 から数える）にタブを足す（資料 spreadsheet-insertsheet-index。作る処理は、位置に `getSheets().length` を渡して一番後ろに足す）。消したタブは探せない（資料 spreadsheet-deletesheet は「消す」とだけ書く） | 位置を渡さないときにタブを足す場所（未確認。作る処理は位置を渡すので頼らない）。`deleteSheet` の動きのうち、消したタブを探せなくなること以外（未確認）。最後の1つのタブを消したときの動き（本物の動きは未確認。偽物は例外にする。初期設定は、ほかのタブを作った後にだけ消すので頼らない）。名前の重複の動き。タブを作ったときの既定の行と列の数 |
| 保護、入力規則、条件付き書式、タブの色と隠す設定 | 設定した内容を、偽物が記録して読み返せる。保護は警告つきにできる（資料 protection-warning-only） | 見た目と効き方（警告が出る、色が付く、入力できない）は、GAS の上でしか確認できない（U-2。`docs/to-be/spec/sheets.md` §3 の末尾）。条件付き書式の規則を、タブの全体で置き換える動き（未確認。偽物は置き換える） |
| グラフ（`newChart`、`insertChart`、`getCharts`） | `getCharts()` は、そのタブのグラフの配列を返す（資料 sheet-getcharts）。`getOptions()` は設定を返す（資料 embeddedchart-options） | `getOptions().get('title')` で題名を読めること（未確認。偽物は設定した題名を返すが、本物で読めなければ重複する。§14.6）。種類（横棒、縦棒）の対応の名前 |
| シートのメモ（`getNotes`、`setNotes`） | `getNotes` は範囲と同じ大きさの2次元配列を返す（資料 range-getnotes）。`setNotes` は範囲と同じ大きさの2次元配列を受け取り、null の値はそのセルのメモを消す（資料 range-setnotes、資料 range-setnotes-null）。公開は、消すメモを null で渡す | メモのないセルの `getNotes` が空の文字であること（未確認。偽物は空の文字を返す。公開は空の文字と null のどちらもメモなしとして扱う）。`setNotes` に空の文字を渡したときの動き（未確認。公開は渡さない。偽物は null と同じに消す）。メモの文字数の上限 |
| 式（`getFormulasR1C1`、`setFormulaR1C1`、`setFormulasR1C1`） | （資料の一覧にない。同じに振る舞うと言える点はない） | R1C1 形式の式の参照が、書いた行から見た位置になること（相対参照は `R[1]C`、`RC[-1]`、絶対参照は `R1C1`）、`getFormulasR1C1` が式のないセルに空の文字を返すこと、`setFormulasR1C1` が空の文字のセルに何もしないこと、関数名と文字列の中の参照の扱い（どれも未確認。U-4（#73）で確認）。偽物は、A1 形式の単純な参照だけを R1C1 形式と相互に変換し、空の文字のセルには何もしない。管理画面の並び替え（T4-8）が使う |
| 背景色（`getBackgrounds`、`setBackgrounds`） | （資料の一覧にない。同じに振る舞うと言える点はない） | 背景色のないセルで `getBackgrounds` が返す値、`setBackgrounds` に渡した null と `#ffffff` の動き、色の表記（小文字か大文字か）、`setBackgrounds` の大きさが範囲と合わないときの例外（どれも未確認。U-4（#73）で確認）。偽物は、背景色のないセルに `#ffffff` を返し、`#ffffff` と null は背景色を消す。管理画面の並び替え（T4-8）が使う |
| `deleteRows`、`insertRowsAfter`、`getMaxRows`、`flush`、`toast` | `deleteRows(行, 数)` は、その行から数だけの行を消す（資料 sheet-deleterows）。`insertRowsAfter(行, 数)` は、その行の後ろに数だけの行を足す（資料 sheet-insertrowsafter）。`getMaxRows()` は、タブの今の行数を返す（資料 sheet-getmaxrows）。`SpreadsheetApp.flush()` は保留中の変更を反映する（資料 spreadsheetapp-flush）。`spreadsheet.toast(文)` は画面の右下に文を出す（資料 spreadsheet-toast） | `deleteRows` で下の行が詰まること、行数が減ること、消した行のメモが一緒に動くこと（どれも未確認。偽物は、詰め、減らし、動かす。公開は、行数が減ってもその分を足して書き、減らなくても書けるので、頼らない）。`flush` は呼び出しの記録だけで、変更をまとめて持たない。`toast` は文の記録だけ |
| 列の追加（`insertColumnsAfter`、`getMaxColumns`） | （資料の一覧にない。同じに振る舞うと言える点はない） | `insertColumnsAfter(列, 数)` が、その列の右に数だけの列を足し、右の列のセルを右へ動かすこと、足した後の `getMaxColumns()` が数だけ増えること、最後の列より右の範囲を指すと例外になること、足した列に左の列の書式や入力規則を写し得ること（偽物は写さない）、新しいタブの列数（偽物は26列）（どれも未確認。U-4（#73）で確認。選択肢タブの新しい列を足す処理は、最後の列を超えるときだけ `insertColumnsAfter` を呼ぶ）。偽物は、最後の列より右の範囲を指すと例外にする |
| シートの範囲（`getDisplayValues`） | 表示されている文字列の2次元の配列を返す | チェックボックスのオンが `TRUE` になること、先頭の `'` の扱い（どちらも未確認。§14.10）。偽物は、チェックボックスのオンを `TRUE`、`'` で始まる値を `'` を除いた文字で返す 数の書式 `#,##0` のセルの数は、3桁区切り（`1,200`）の文字で返す（書式による表示の変化は、偽物がこの書式だけを再現する。ほかの書式の表示、書式が効く細部は未確認）。管理画面は、ID と更新番号の照合だけに表示の値を使い、並び替えで書き直す値には使わない（T4-8） |
| `SpreadsheetApp.create`（調査用の書き出し） | 名前を付けた新しいスプレッドシートを作って返す（資料 spreadsheetapp-create） | 作ったときのタブの数と名前（偽物は「シート1」の1枚）。作ったスプレッドシートの書き込みは、元の書き込みの記録に入れず別に記録する |
| `Sheet.copyTo`、`Sheet.setName`（調査用の書き出し） | `copyTo(スプレッドシート)` は、タブを写し先に足して返し、写したタブの名前は「Copy of 元の名前」になる（資料 sheet-copyto） | 写す範囲（偽物は値、数式、数の書式、背景色、メモ、入力規則、列の非表示だけを写し、保護、グラフ、条件付き書式、タブの色、隠す設定は写さない）。写し先に同じ名前のタブがあるときと、`setName` で名前が重なるときの動き（偽物は例外にする）。偽物は同じスプレッドシートへ写せない |
| `Spreadsheet.rename`、`Spreadsheet.getUrl`（調査用の書き出し） | （資料の一覧にない。同じに振る舞うと言える点はない） | 名前を変えられること、URL の形（偽物の決め）。書き出しは URL の形に頼らず、リンクに出すときにエスケープする |

## 12. 決めたこと

どれもテンプレートの後に変えられないので、開発者の了承が要る（設計書 §3.4）。

| 決めたこと | 理由 |
|---|---|
| ビルドをローダー（`dist/gas/`）とバンドル（`dist/bundle/`）に分け、ローダーはバンドルを持たず、最初のバンドルはテンプレートの `_コード` に置く | ローダーにバンドルを埋めると、そのファイルの大きさの分だけお客さんの通信が遅くなる（T4-0 の V4）。プログラムの置き場が `_コード` の1か所になる。テンプレートの後に直せないローダーが小さくなる。引き換え: `_コード` が壊れると動かず、「システムを更新」で直す |
| `_コード` は列を保存場所にし、1行目に見出し、2行目から下にファイルごとの断片を置く | 1つのファイルだけを読め、アプリの経路で管理画面の HTML を読まない（設計書 §1）。T1-1 の読み込み方式の検証コード（`spikes/T1-1-loader/gas/Loader.js`）も列に 4 万字ずつ置き、保存したバンドルを動かせた（読み込み方式 1。結果には保存の形を書いていない）。この形が本番の大きさと 45,000 字の断片で元どおりに読めるかは、V1〜V3 で検証する |
| セルの値の先頭に `\|` を付ける | `=` で始まる値は数式になる（資料 range-setvalue-formula、資料 range-setvalues-formula）。書式なしテキストにしたときの扱いは資料にないので、それに頼らない |
| 稼働バンドルの指定は `id` と戻す先 `prev` を持つ JSON にし、ふだんはスクリプトのプロパティだけを見る | 保存場所の中身が書き換わったことを見分けられる。セルを使うのは、プロパティが引き継がれないコピーの初期設定だけ（T1-2） |
| キャッシュの鍵に保存場所と `id` を入れ、値は 30,000 字ずつにする | 切り替えの後に古い内容を読まない。UTF-8 で 90,000 バイト以下になり、100KB に収まる（資料 cache-put-limits） |
| スプレッドシートの ID のプロパティは `OUCA_L_SPREADSHEET_ID`。ローダーが開いたスプレッドシートを `ctx.spreadsheet` で渡す | 経路ごとの開き方（Web アプリは ID、メニューとトリガーは `getActive()`）をローダーだけが知る。所有アカウント認証のために、ローダーがすでに開いている |
| 管理画面の操作の一覧はモジュールが持ち、ローダーはモジュールを評価した後に `includes` で照らす | ローダーに一覧を持つと、テンプレートの後に操作を足せない。設計書 §3.3 の「管理画面の操作は「システムを更新」で増やせる」と、写真のアップロード（`docs/to-be/spec/admin-api.md` §7）に合わせる |
| 画面のバージョンの確認は、稼働中のバンドルを決めた後、モジュールを評価する前に行う | 比べる相手が実際に動くバンドルのバージョンになる。古い画面は、新しいモジュールが壊れていても `OUTDATED` で再読み込みに進む |
| 拒否する理由に `NOT_SET_UP` を足す | 所有アカウントに「初期設定を押す」と伝えられる。`FAILED` では直し方が伝わらず、`NOT_OWNER` では3つの案内が出てしまう |
| `doPost` と予備の経路は、同じ本文を受け取り、同じ応答を返す。応答はローダーが `ok`、`systemVersion`、`data` か `code` と `detail` で包む | 画面は経路によらず1つの関数で読める。ローダーの検証が1つになる。モジュールの結果と、ローダーとモジュールが動いたかを分けられる |
| 注文は本文の `order` にオブジェクトで入れる | 二重の JSON にならない。`OrderRequest` の型をそのまま使える |
| メニュー OUCA はローダーが作る | 項目が指す関数は入口の一覧で決まる。モジュールが壊れても、メニューが出る |
| 時間主導トリガーの入口関数は `onTimer_` | 末尾 `_` の関数は google.script.run から呼べず（資料 script-run-private）、時間主導のトリガーからは呼べる（T1-3 の S03） |
| 入口は例外を投げず、入口ごとに決めた形で返す。固定の文はローダーに持つ | 例外の文にはメールアドレスが入り得る。トリガーの例外は失敗のまとめのメールになる（資料 installable-triggers-error-email） |
| シートを読む処理の例外は、`CodeUnreadable` にせず、ほかの失敗とする（§5 の 4） | 一時的な失敗は押し直しで直り得るので、「システムを更新」に案内しない。タブがない、見出しが壊れたなど、押し直しても変わらない状態だけを `CodeUnreadable` とする |
| `CodeUnreadable` のときは、直し方（「システムを更新」）を案内する固定の文を出す（§8.2） | ローダーはバンドルを持たないので、読めないときは動かない。押し直しても直らないので、オーナーが次に何をすればよいかを文で伝える |
| 入口の失敗は `console.error` に入口の名前と止まった所と例外の種類を1行で書く（§8.1） | オーナーから連絡を受けたときに、開発者が実行の記録で調べられる。例外の文とメールアドレスは書かない。拒否は書かない |
| 止まった所の名前は入口によらず同じにする（§8.1） | ログの行の先頭の入口の名前で、入口は区別できる。名前が少ないほど、ログを読むときに迷わない |
| 所有アカウント認証の途中の例外は、拒否でなく失敗にする（§8.1） | オーナー本人のときに「この操作は使えない」と出ると、原因を取り違える。失敗なら押し直すだけで済み、記録も残る。知らない人は例外でなく拒否になる（T1-3 の S11、T1-6 の A2） |
| 「タブがそろっている」の判定に含むタブの一覧は、ローダーが持つ（§14.1）。テンプレートの後に増やさない | ローダーは `src/server/` を取り込めない。一覧が `schema.ts` と同じであることはテストが確認する。後から足すタブは `inSetupCheck` を false にするので、増やさなくてよい |
| 稼働中の保存場所は、プロパティの指定、C1、新しいシステムのバージョン、最新のリリースの順で決める。バージョンは各部分を整数にして左から比べ、同じなら A を選ぶ（§14.4） | 設計書 §2.14 の順。文字列で比べると 1.10.0 が 1.9.0 より古くなる。同じときに選ぶ方を決めておくと、押し直しても結果が変わらない |
| 初期設定の2回目は、`getUrl()` を使わず、貼った /exec の URL から2つの URL を作る（§14.7） | メニューから呼んだ `getUrl()` は、アーカイブ済みの古いデプロイの URL を返した（T1-6 の G1）。オーナーがデプロイのときに控えた URL は、そのデプロイの URL |

## 13. 後のタスクに渡すこと

| 内容 | 作る Issue |
|---|---|
| 初期設定は §14 に決めた。T4-7 には、最新のリリースの取得と `_コード` への書き込み（§14.5）と、`compareSystemVersions`（§14.4）を使うことを渡す。モジュールの `setup`（§14.6）は、T4-7 の「列と行の追加」と同じ「定義に合わせる」処理を使う。グラフの見分け（題名）と条件付き書式の置き換え（オーナーが自分で付けた規則の扱いは T4-7 の仕様で決める）も同じ | T4-1（#26） |
| `doGet` の `page=recovery` の振り分け（シートを開かない）と、モジュールの `doGet` の中身（アプリの経路のリンクのページ、管理画面）、モジュールの `api` の `getCatalog` | T4-3（#28） |
| モジュールの `api` の `placeOrder`（`body.order` を読む）。ロックの中でシートに書いたら、例外の道でも外す前に flush を呼ぶことと、その順番のテスト（§9） | T4-4（#29） |
| `menu(ctx, 'publish')` | T4-2（#27） |
| `menu(ctx, 'export')` | T4-6（#31） |
| `checkSystemUpdate`、`applySystemUpdate`、`rollbackSystem` の中身、保存場所への書き込みと読み直し、`OUCA_L_LAST_UPDATED_AT`、`OUCA_L_STOPPED_AT` の書き込み、「列と行の追加」と「メニューの公開のやり直し」で呼ぶモジュールの関数を §6.2 に足すこと。ロック（`withLock`）で同時に動かないことを、本物の GAS で検証するコード（§10.2）。T4-1 が作る、最新のリリースの取得と `_コード` への書き込みの処理（`_コード` タブがなければ、書く前に作り、隠し、タブ全体を保護し、色（青）を付ける処理を含む。設計書 §2.14）を使うこと。稼働中のバンドルが読めないとき（`CodeUnreadable`。§5 の 3 と、本文のファイルが読めないときを含むすべて）の「システムを更新」は、同じバージョンでも保存と切り替えを飛ばさない。`_コード` の列を消したなどで見出しを読む処理が例外になり続けると、入口は失敗（§5 の 4）が続く。そのとき「システムを更新」（メニューと復旧用のページ）が、稼働中のバンドルを決める処理（`run.active()`）に頼らずに動き、保存場所を書き直せること。ロックの中でシートに書いたら、例外の道でも外す前に flush を呼ぶことと、その順番のテスト（§9） | T4-7（#32） |
| モジュールの `adminOps` と `admin` の中身。ロックの中でシートに書いたら、例外の道でも外す前に flush を呼ぶことと、その順番のテスト（§9） | T4-8（#60） |
| 復旧用のページの HTML と文言。`getSystemVersion` の `systemVersion` が `null` のとき、システムが読めないことと、「システムを更新」で直せることを出す（§7.4） | T4-9（#61） |
| バンドルの `admin` を足す。ローダーにバンドルを埋めない（§2）ので、足してもローダーは大きくならない | T5-4（#62） |
| リリースのファイル（`notes` を CHANGELOG から入れる） | T6-1（#36） |
| T4-1 の、`_コード` に書いて読み直す処理（テスト用スクリプトの道具と初期設定が使うもの）で、本番の大きさのバンドルを書いて読み直せること（§10.3）。初期設定の貼る欄と2つのリンクの画面が本物で動くこと（§10.3 の V8）。ダッシュボードのグラフの題名、`getDisplayValues`、先頭の `'`、既定の空のタブの削除（§14.11） | U-2（#71） |
| テンプレートを作る前に最初のリリースを出し、空のスプレッドシートで初期設定を押して、最初のバンドルを `_コード` に入れる（§2、§12） | T6-2（#37） |

- 最新のリリースを取得する処理、`_コード` に書いて読み直す処理（§14.5）、手元のバンドルを `_コード` に入れる道具（§14.8）を T4-1 が作る理由: U-2（#71）は T4-1〜T4-4 の後に行い、そのときテスト用スプレッドシートにバンドルを入れる手段が要る。T6-1（#36）より前はリリースがないので、空のスプレッドシートの初期設定では取得できない。T4-7 はこれらを使う

## 14. 初期設定

メニュー OUCA の「初期設定」（`menuSetup_`）の仕様。設計は設計書 §2.14。ローダーに置く部分はテンプレートの後に変えられない。モジュールに置く部分は「システムを更新」で変えられる。

### 14.1 定義の場所

| 内容 | 場所 |
|---|---|
| 「タブがそろっている」の判定に含むタブの一覧 `SETUP_CHECK_TABS`（ローダーが持つ） | `src/loader/setup-tabs.ts` |
| システムのバージョンの比べ方 `compareSystemVersions`（T4-7 も使う） | `src/shared/version-compare.ts`。ビルドで埋め込む定数を使う `src/shared/version.ts` と分け、ローダーが取り込めるようにする |
| 最新のリリースの取得と、`_コード` への書き込み（T4-7 も使う） | `src/loader/` |
| モジュールの `setup`（定義に合わせる処理） | `src/server/` |
| シートの読み書きの基本（見出しで列を探す、表示されている値で読む、入力した文字を書く） | `src/server/sheets/io.ts` |
| ダッシュボードのグラフの定義 `DASHBOARD` の `charts` | `src/server/sheets/schema.ts` |
| 手元のバンドルを動かす道具（`TestBundle.js`） | `src/loader/` の外の別のビルドの出力（§14.8） |

- ローダーは `src/server/` を取り込めない（§1）ので、判定に含むタブの名前の一覧をローダーが持つ。`src/server/sheets/schema.ts` の `TABS` のうち `inSetupCheck` が true のタブの名前と `SETUP_CHECK_TABS` が同じ集合であることを、テストが1か所で確認する。テンプレートの後に、この一覧を増やさない（設計書 §2.14。後から足すタブは `inSetupCheck` を false にする）
- `io.ts` の見出しの照合は、`schema.ts` の `findHeaderIndex`（前後の空白を取り除く。`docs/to-be/spec/sheets.md` §1）を使い、別に持たない

### 14.2 押したときの順

1. 所有アカウント認証（§7.7 の 1）。通らなければ、固定の文「この操作は使えない」
2. スプレッドシートの形を判定する（§14.3）。タブの一部だけがあるときは、固定の文（§8.2）で足りないタブを知らせて止まる。どのタブも作らず、どのセルもスクリプトのプロパティも変えない
3. 稼働中の保存場所を決め、必要なら最新のリリースを取得して書き、稼働バンドルの指定と `OUCA_L_SPREADSHEET_ID` を書く（§14.4、§14.5）
4. 決めた保存場所のモジュールを評価し、`setup(ctx)` を呼ぶ（§14.6）。空のスプレッドシートとテンプレートのコピーの両方で呼ぶ
5. `/exec` の URL を貼る欄を出し、2つの URL を出す（§14.7）

- 失敗の止まった所は、2、3、5 が `loader.setup`、4 が `module.setup`（モジュールを評価して `setup` 欄を取り出すまでの失敗は `module.eval`。§8.1）。失敗のダイアログは固定の文「操作を完了できなかった」。決めた保存場所のファイルが読めないとき（`CodeUnreadable`）は、固定の文「システムを読み込めなかった」（§7.7 の 5）
- 1 から 4 のどこで止まっても、押し直せる。何度押しても結果は同じになる
- モジュールに `setup` 欄がないとき（この仕様の前のバンドル）は、失敗（止まった所 `module.eval`）。最初のリリースは `setup` を持つ

### 14.3 スプレッドシートの形の判定

`SETUP_CHECK_TABS` のタブが、スプレッドシートにあるかで分ける。

| 形 | 条件 | 動き |
|---|---|---|
| 空 | 一覧のタブが1つもない。`_コード`、`_公開の履歴`、`_記録` や、定義にないタブだけがある場合を含む | 14.2 の 3 以降へ進む |
| コピー | 一覧のタブがすべてある | 14.2 の 3 以降へ進む |
| タブの一部だけがある | 上の2つ以外 | 足りないタブの名前を固定の文（§8.2）で知らせて止まる |

- 足りないタブの名前は、`TABS` の並びで「、」でつなぐ
- 例（入力はスプレッドシートにあるタブ。期待は形）

| ある | 形 |
|---|---|
| なし（既定の空のタブだけ） | 空 |
| `_コード` だけ | 空 |
| `_コード`、`_公開の履歴`、`_記録` | 空 |
| 定義にないタブ「メモ」だけ | 空 |
| 一覧のタブがすべて | コピー |
| 一覧のタブがすべて（`_コード` はない） | コピー |
| 一覧のタブがすべてと、定義にないタブ「メモ」 | コピー |
| 一覧から「豆」だけがない | 一部だけ。足りないタブ `豆` |
| 一覧から「DB」と「豆」がない | 一部だけ。足りないタブ `豆、DB` |
| 一覧の「豆」だけがある | 一部だけ。足りないタブは「豆」以外のすべて |

### 14.4 稼働中の保存場所を決める

判定は純粋関数にする。入力は、スクリプトのプロパティの稼働バンドルの指定（読めたもの、または null）、C1 の指定（同じ）、保存場所 A と B の状態（読めるか、読めるなら見出し）。

読める保存場所は、見出しが §3.2 に合い、すべてのファイルの断片の字数が見出しの `length` と合う保存場所。指定が読める保存場所を指すとは、指定の `id` と見出しの `id` が同じで、その保存場所が読めること（§3.5）。

決める順（設計書 §2.14 と同じ）

1. プロパティの指定が、読める保存場所を指していれば、その指定のまま。`prev` も変えない
2. そうでなければ、C1 の指定が読める保存場所を指していれば、その保存場所
3. そうでなければ、指定なしで読める保存場所のうち、システムのバージョンが新しい方。同じとみなしたときは A
4. 読める保存場所がなければ、最新のリリースを取得して A に書く（§14.5）

- 2、3、4 の `prev` は null
- 結果を書く順は、取得したときは保存場所 A への書き込みと読み直し（§14.5）、続けてプロパティ `OUCA_L_ACTIVE_BUNDLE`、C1（§3.4 の順）。続けて `OUCA_L_SPREADSHEET_ID` に、今のスプレッドシートの ID を書く。どれも、書く値が今の値と同じなら書かない。プロパティの指定が読める保存場所を指しているのに C1 と違うときは、C1 を直す
- 取得に失敗したときは、スクリプトのプロパティも C1 も `OUCA_L_SPREADSHEET_ID` も書かない（読み直しの確認に失敗したときも同じ）

システムのバージョンの比べ方（`compareSystemVersions(a, b)`。`a` が新しければ正の数、同じなら 0、古ければ負の数）

- `^\d+(\.\d+)*$` に合うバージョンは、`.` で分けた各部分を10進の整数として、左から比べる。部分の数が違えば、足りない部分を 0 とする。桁数が多くても比べられるようにする
- 合わないバージョンは、合うバージョンより古いとみなす。2つとも合わなければ、同じとみなす

| a | b | 結果 |
|---|---|---|
| `1.10.0` | `1.9.0` | a が新しい |
| `1.2` | `1.2.0` | 同じ |
| `1.2.1` | `1.2` | a が新しい |
| `01.2` | `1.2` | 同じ |
| `2.0.0` | `10.0.0` | b が新しい |
| `v1.0.0` | `0.0.1` | b が新しい（a は合わない） |
| `abc` | `` | 同じ（どちらも合わない） |

決める例（A、B の「読める」は §14.4 の定義。数字はシステムのバージョン）

| プロパティ | C1 | A | B | 結果 |
|---|---|---|---|---|
| A（読める）、`prev` が B | B | 読める 1.0.0 | 読める 2.0.0 | A のまま。`prev` も B のまま。C1 を A、`prev` が B に直す |
| なし | B | 読める 2.0.0 | 読める 1.0.0 | B（C1）。`prev` は null |
| なし | なし | 読める 1.9.0 | 読める 1.10.0 | B |
| なし | なし | 読める 1.2 | 読める 1.2.0 | A（同じなので A） |
| `id` が見出しと違う | なし | 読める 1.0.0 | 字数が合わない | A。`prev` は null |
| なし | なし | 字数が合わない | 読める 1.0.0 | B |
| なし | なし | 読めない（`_コード` がない） | 読めない | 取得して A |
| A（読める） | A | 読める | 読める | 何も書かない（`OUCA_L_SPREADSHEET_ID` も同じなら書かない） |

### 14.5 最新のリリースの取得と、`_コード` への書き込み

T4-7 も使う。

取得

- 取得先は、コードに固定した URL（`docs/to-be/delivery-flow.md` §5.2 の最新のリリースの URL）だけ
- `UrlFetchApp.fetch(url, { muteHttpExceptions: true })` で取り、応答の番号が 200 で、本文が JSON として読め、`validateBundle`（`src/loader/codec.ts`）を通るときだけ使う。そうでなければ例外にする（止まった所 `loader.setup`）。`muteHttpExceptions` を付けるのは、失敗の応答でも番号を確認して、同じ形の例外にするため（資料 urlfetch-mute-http-exceptions、資料 httpresponse-code）
- 転送をたどって取れることは検証済み（読み込み方式 7）。リリースを出した直後の数十秒は、古い中身が返り得る（同じ項目）。このことへの対応（取ったバンドルの `version` を出す）は、確認のダイアログを持つ T4-7 の「システムを更新」で行う。初期設定は、取ったバンドルをそのまま保存する

書き込み（`_コード` の保存場所に1つのバンドルを書く）

1. `_コード` タブがなければ作る。定義の外のタブとして扱い、一番後ろに足し、隠し、タブ全体を警告つきで保護し（資料 protection-warning-only）、タブの色を青にする。色のコードはローダーが持つ。`src/server/sheets/schema.ts` の `COLOR_CODES.blue` と同じであることをテストで確認する
2. 書く列の中身を消し、書式を `@` にする
3. `encodeSlot(bundle, id)` の値を書く。`id` は `Utilities.getUuid()`（資料 utilities-getuuid）で作る。見出しの JSON が 30,000 字を超えれば、書く前に例外にする（§3.2）
4. 書いた範囲を読み直し、書いた値と一致することを確認する（§3.3）。一致しなければ例外にし、稼働バンドルの指定を書かない

### 14.6 モジュールの `setup`

| 欄 | 呼ぶ入口 | 引数 | 返すもの |
|---|---|---|---|
| `setup` | `menuSetup_` | `(ctx)` | なし |

- `ctx` は §6.1 のとおり。`spreadsheet` は `getActive()`、`systemVersion` は 14.4 で決めた保存場所のバンドルのバージョン
- `setup` は、設計書 §2.14 の「列と行の追加の中身」と同じ「定義に合わせる」処理を行う。`_コード` は対象にしない
- 空のスプレッドシート（判定に含むタブが1つもない）では、次の順に行う
  1. 定義のすべてのタブを `TABS` の順に作る（`_コード` は 14.5 が作る。判定に含まないタブも含む）。見出し、入力規則、保護、タブの色、隠す設定を付ける
  2. 初期の行（`INITIAL_ROWS`、設定タブの行、文言タブの行）と、豆の表の初期データを書く。初期設定が書く行の更新番号は 0（`docs/to-be/spec/sheets.md` §3）
  3. ダッシュボードのグラフを作る
  4. 最後に、定義にない空のタブ（既定の「シート1」。値のないタブ）を消す（資料 spreadsheet-deletesheet）
- 空のスプレッドシートの処理が途中で例外になったら、その実行で作ったタブを消してから、例外を投げ直す。押し直すと、空のスプレッドシートとしてやり直せる。消すのは、この実行で作ったタブだけ（`_コード`、定義にないタブ、元からあったタブは消さない）
- 空でない（コピー）ときは、足りない列、行、タブ、グラフを足し、入力規則と条件付き書式を付け直す。途中で例外になったら、その実行で作ったタブだけを消してから例外を投げ直し、足した列と行は残す（設計書 §2.14）。作ったばかりのタブは、隠す、色、保護、初期の行が付いていないことがあり、残すと押し直しても「既にあるタブ」として直らないため。条件付き書式は、付け直すときに、タブの規則を定義の規則で置き換える。オーナーが自分で付けた規則の扱いは T4-7（#32）の仕様で決める
- 判定に含むタブの一部だけがあるときは、何も変えずに例外にする（ローダーが先に止めるので、通常は起きない）

ダッシュボードのグラフ

- 定義は `schema.ts` の `DASHBOARD` の `charts` に持つ。1つの定義は、題名、表（`beans`、`weeks`、`people`）、種類（横棒、縦棒）、横軸の見出し、縦軸の見出し
  - 豆ごとの注文g: 横棒。表 `beans`、横軸 `豆名`、縦軸 `注文g`
  - 週ごとの合計金額: 縦棒。表 `weeks`、横軸 `週の初日`、縦軸 `合計金額`
  - 人ごとの合計g: 横棒。表 `people`、横軸 `名前`、縦軸 `合計g`
- 範囲は、表の見出しの列の列全体にする（行が増えても作り直さない。`DASHBOARD.chartRange`）
- 置き場所は、作る時点の人ごとの表の右に2列空けた列から、縦に並べる。重ならないようにする。人ごとの表の列は項目の数で変わるので、作る時点の列で決め、作った後は動かさない
- シートにあるかは、題名で見分ける。`getCharts()` の各グラフの `getOptions().get('title')` が定義の題名と同じなら、あるとして作らない（資料 sheet-getcharts、資料 embeddedchart-options）。`getOptions().get('title')` で題名を読めることは資料にない（未確認。U-2（#71）で確認する）。読めなかったときの影響: 押すたびにグラフが増える。モジュールの処理なので、見分け方を「システムを更新」で直せる。テンプレート（T6-2）の前に U-2 で確認する

### 14.7 `/exec` の URL を貼る欄と、2つの URL

14.2 の 4 が済んだ後に出す。

1. `ui.prompt(題名, 文, ui.ButtonSet.OK_CANCEL)` で、貼る欄を出す（資料 ui-prompt。題名と文は §8.2）
2. 押されたボタンがキャンセルか、閉じるボタン（`Button.CLOSE`。資料 promptresponse-close）なら、それ以上何も出さない
3. 貼った文字（資料 promptresponse-text）の前後の空白（全角を含む）を取り除く
4. 空なら、デプロイを作るよう案内するダイアログ（§8.2）を出す
5. `^https://script\.google\.com/macros/s/[A-Za-z0-9_-]+/exec$` に合わなければ、形が違うことを知らせるダイアログ（§8.2）を出す
6. 合えば、`<URL>?page=admin`（管理画面）と `<URL>?page=recovery`（復旧用のページ）の2つのリンクを持つ小さな画面を `HtmlService` で作り、`showModalDialog` で出す（資料 ui-showmodaldialog。題名と本文は §8.2）。リンクは新しいタブで開く

- `ScriptApp.getService().getUrl()` は使わない（§1）。URL の引数に `c` と `sid` を使わない（`docs/to-be/spec/admin-api.md` §3）。引数は `page` だけ
- URL は 5 の正規表現で確認した文字だけなので、HTML に入れても壊れないが、念のため HTML の特別な文字（`&`、`<`、`>`、`"`、`'`）を置き換えて入れる
- 例（貼った文字と結果）

| 貼った文字 | 結果 |
|---|---|
| `https://script.google.com/macros/s/AKfycbx-_1/exec` | 2つのリンク。`…/exec?page=admin` と `…/exec?page=recovery` |
| 前後に半角と全角の空白がある同じ URL | 同じ |
| 空、空白だけ | デプロイを作るよう案内 |
| `https://script.google.com/macros/s/AKfycbx/dev` | 形が違う |
| `https://script.google.com/macros/s/AKfycbx/exec?a=1` | 形が違う |
| `http://script.google.com/macros/s/AKfycbx/exec` | 形が違う |
| `https://script.google.com/macros/s//exec` | 形が違う |
| 閉じるボタン、キャンセル | 何も出さない |

- `ui.prompt` の動きと、`showModalDialog` で HTML を出せることは資料にある。本物のスプレッドシートで、貼る欄が出て、貼った文字が取れ、リンクが新しいタブで開くかは未確認。ローダーに入るので、テンプレート（T6-2）の前に U-2（#71）で確認する（§10.3 の V8）

### 14.8 テスト用スクリプトで手元のバンドルを動かす

リリースを出す前に、手元のバンドルでテスト用スプレッドシートを動かすための道具。本番のローダー（`dist/gas/`）と入口の一覧（`scripts/gas-globals.mjs`）は変えない。

- `npm run push:test -- --with-bundle` は、`dist/gas/` の2つのファイルに、`TestBundle.js` を足したフォルダ `dist/gas-test/` を送る（`dist/gas/` は変えない）
- `TestBundle.js` は、`dist/bundle/ouca-bundle.json` の中身と、関数 `installTestBundle` を持つ。テスト用スクリプトにだけ送る
- `installTestBundle` は、`getActive()` のスプレッドシートで所有アカウント認証が通るときだけ動く
  1. 書く保存場所を決める。プロパティの指定が読める保存場所を指していれば、その反対側。指定がないか読めなければ A
  2. 14.5 の書き込みで、バンドルを書いて読み直す
  3. 稼働バンドルの指定を、スクリプトのプロパティ、C1 の順に切り替える（§3.4）。`prev` は、前の指定が読める保存場所を指していればその指定、そうでなければ null
- 手順（開発者向け）
  1. `npm run push:test -- --with-bundle` で送る
  2. Apps Script のエディタで、関数 `installTestBundle` を選んで実行する（初回は承認する）
  3. テスト用スプレッドシートを開き直し、「OUCA ▸ 初期設定」を押す。プロパティの指定が読める保存場所を指しているので、最新のリリースを取得せずに、2で書いたバンドルで続く
- 道具は、手元のバンドルを動かす用途だけ。テンプレートと本番のスクリプトには送らない（`dist/gas/` に `TestBundle.js` を含めないことを、ビルドの結果のテストで確認する）

### 14.9 マニフェスト

`dist/gas/appsscript.json` の `oauthScopes` は、次の7つ。高度なサービス（`dependencies.enabledAdvancedServices`）は Drive（v3）と Sheets（v4）。テンプレートの後に足せない（設計書 §4.4）。ビルドの結果のテストが、この7つと2つが過不足なく入っていることを確認する。

| 範囲 | 使う場面 |
|---|---|
| `spreadsheets` | スプレッドシートの読み書き |
| `script.container.ui` | メニュー OUCA のダイアログ |
| `script.external_request` | 最新のリリースの取得 |
| `script.send_mail` | 注文の通知メール |
| `script.scriptapp` | `getProjectTriggers()` の確認とトリガーの管理 |
| `userinfo.email` | 所有アカウント認証 |
| `drive.file` | 豆の写真（このシステムが作ったファイルだけ） |

### 14.10 シートの読み書きの基本（`io.ts`）

- 見出しの行で列を探す（`findHeaderIndex`）。列の位置を決め打ちにしない
- 行は、表示されている値（`getDisplayValues`）で読む。チェックボックスのオンは文字 `TRUE` として読み、`src/shared/menu/read.ts` が真偽にする。`getDisplayValues` がオンを `TRUE` で返すことは資料にない（未確認。U-2（#71）で確認する）
- お客さんとオーナーが入力した文字は、先頭に `'` を付けて書く。空の文字は空のまま書く（`'` を付けない）。`=` で始まる値が数式になることは資料にある（資料 range-setvalue-formula、資料 range-setvalues-formula）。先頭に `'` を付けると文字として残ることは、資料に見つからなかった（未確認。U-2 で確認する）
- 例

| 入力 | 書く値 |
|---|---|
| `エチオピア` | `'エチオピア` |
| `=SUM(A1)` | `'=SUM(A1)` |
| 空の文字 | 空の文字のまま |
| `'` で始まる `'abc` | `''abc` |

### 14.11 確認することの一覧

| 未確認の動作 | 確認する場所 | 違ったときの影響 |
|---|---|---|
| ダッシュボードのグラフの題名を `getOptions().get('title')` で読めること | U-2（#71） | 見分け方を直す（モジュールの処理。「システムを更新」で直せる） |
| `getDisplayValues` が、チェックボックスのオンを `TRUE` で返すこと | U-2 | 読み方を直す（モジュールの処理） |
| 先頭の `'` で、文字として残ること | U-2 | 書き方を直す（モジュールの処理） |
| 貼る欄、リンクの画面が出て、リンクが新しいタブで開くこと（§14.7） | U-2、テンプレート（T6-2）の前 | ローダーの処理なので、テンプレートの前に直す |
| 空の既定のタブを `deleteSheet` で消せること | U-2 | 消す処理を直す（モジュールの処理） |
