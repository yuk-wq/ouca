# 【新設計】データモデルの仕様

> 【新設計】作り直した後の姿についての文書。T2-1（データモデル。Issue #12）。型の定義は `src/shared/types.ts` に置く。この文書は、各項目の意味、取りうる値、不変条件、例、シートの行から Catalog への写し方、決めたことの理由を書く。設計の正本は `docs/to-be/design.md`（§2、§3）で、食い違う点と設計書に書き戻す点は T2-1 の報告の論点にある。

## 用語

説明の元は `docs/to-be/glossary.md`。

| 用語 | 意味 |
|---|---|
| 段階評価、選択式、有無 | 項目の種類。段階評価は 1〜N の数で表す（焙煎度 1〜7 など）。選択式は候補から選ぶ（味わいなど）。1つだけ選ぶものを「単一選択」、複数選ぶものを「複数選択」と書く。有無はチェックボックスで表す。本文では「段階評価の項目」「選択式の項目」「有無の項目」と書く |
| 区分け | 段階評価の項目で絞り込むときに使う、範囲の名前（焙煎度 1〜2 を「浅め」とするなど） |
| 更新番号 | 管理画面が書く行（豆、カテゴリ、設定など）が持つ、保存するたびに1増える数。管理画面は読んだときの更新番号を送り、保存のときに変わっていれば、保存せずに知らせる。PC とスマホで同時に開いたときに、先の保存を上書きしないために使う |
| 取扱終了 | もう扱わない豆とカテゴリに付ける区分。注文と集計が豆の ID やカテゴリの名前で結び付くので、削除せずに取扱終了にする。今週メニューに出すかの「表示」とは別。本文では「豆の取扱終了」「カテゴリの取扱終了」のように対象を付けて書き、動詞は「豆を取扱終了にする」と書く |
| 公開の履歴 | 「メニューを公開」ごとに、公開日時と、公開した内容と、形式のバージョンを残したもの |
| モック、偽物 | どちらも本物の代わりに、決まった値を返すもの。モックは手元で画面を確認するときに使い（`mock/catalog.json`）、偽物はテストで GAS の機能（`SpreadsheetApp` など）の代わりに置く |

## 1. 型の置き場

| 型 | 場所と役割 |
|---|---|
| Catalog、Item（ScaleItem、ChoiceItem、FlagItem）、FilterTarget、`SCHEMA_VERSION` | `src/shared/types.ts`。アプリに出すメニュー（設計書 §3.1）。公開で作り、`_公開データ` に置く |
| OrderRequest、OrderResult | 同上。注文の入力と結果（設計書 §3.2） |
| シートの行の型（SettingsRow、CategoryRow、ProductRow、ItemRow、OptionColumn、BandRow、FilterRow、SortRow、TextRow、DeliveryRow、OrderRow、OrderLineRow、CustomerRow） | 同上。見出しで列を探して読んだ後の値の型。生のセルの配列ではない。シートの Date や空のセルから、この型の値への変換は、読み書きの層（T2-2 より後のタスク）の仕事 |
| PublishHistoryEntry | 同上。公開の履歴の1回分 |
| モック | `mock/catalog.json` と `mock/variants/*.json`（§7） |
| モックの確認 | `test/data-model.test.ts` と `test/helpers/shape.ts`。公開時の検証（T3-3）ではなく、モックが型に合うことの確認だけ |

管理画面の操作の型（読む、保存する、公開するの引数と返り値）は T2-5（Issue #59）が決める。ここでは作らない。

## 2. 決めたこと

メインのセッションが決めた内容を、理由とともに書く。

| 決めたこと | 理由 |
|---|---|
| 受付停止中（`accepting` が false）も、Catalog の `products` は豆を含める。画面は `accepting` が false なら豆を出さず、受付停止の文言を出す | 管理画面の未公開の変更と、公開の前の変更点は、下書きと公開中のメニューを比べて出す。受付停止中に豆を抜くと、受付を再開する公開で、全部の豆が変わったように見える |
| 公開するメニュー（Catalog）に、取扱終了のカテゴリを含めない。取扱終了にしていない豆が使っているカテゴリは取扱終了にできないので、`products` が取扱終了のカテゴリを指すことはない | 設計書 §2.2 の仮の案のとおり。画面に出す必要がなく、カテゴリを指す豆は取扱終了の豆だけで、それも `products` に含めない |
| 取扱終了の欄の名前は、豆の行、カテゴリの行とも `discontinued: boolean` | 用語集の「取扱終了」に合わせる。Catalog の豆とカテゴリには、含めないので欄を置かない |
| 更新番号の欄の名前は `revision: number`（1から始まり、保存ごとに1増える整数）。管理画面が書く行（豆、カテゴリ、受け取り方法、項目、選択肢、区分け、絞り込み、並べ替え、文言の行と、設定）に置く。注文の状態（DB タブ）とお客さんタブは対象にしない | 設計書 §2.0。注文の状態とお客さんタブは、受付番号などで探して書き、後から書いた方を残すので、同時に変えても壊れない |
| 仮: 選択肢は1列が1項目なので、更新番号は列ごとに持つ（OptionColumn の `revision`）。設定の更新番号は、設定全体で1つ（SettingsRow の `revision`）。どちらも単位は T2-2（Issue #13）で決める | 設計書 §2.0 が単位を T2-2 に残している。型は先に必要なので、仮の形を置く |
| 豆の ID の形式は、先頭が `b`、続けて英小文字と数字の8文字。正規表現 `^b[0-9a-z]{8}$`（例 `b7k2m9q4x`）。振るときは、豆の表の全行（取扱終了を含む）の ID と重ならないことを確認、一度使った ID は使い直さない。振るのは管理画面の保存のときで、シートで直接足した豆は、公開のときも、空なら振る。振る処理は後のタスク | 連番にしない理由: シートで行を消すと番号が使い直され、過去の注文と集計が別の豆に結び付くため。先頭を英字にする理由: シートで数や指数表記として読まれないため。8文字は英小文字と数字の36通りが8桁で約2.8兆通り、豆の数からは重ならない |
| 画面が送るシステムのバージョンの欄は `OrderRequest.systemVersion: string`。`APP_VERSION` の値そのまま（例 `1.3.0`。v は付けない）。サーバーのシステムのバージョンと違えば `{ ok: false; code: 'OUTDATED'; message: string }` を返し、画面は再読み込みを促す。確認の順は、requestId の前回の結果を返す処理（設計書 §3.2 の1）の後、ロックを取る前。実装は T4-3（Issue #28）と T4-7（Issue #32） | 「システムを更新」や「前のバージョンに戻す」の前に開いた画面は、サーバーとコードが食い違ったまま呼ぶ（`docs/to-be/delivery-flow.md` §5.2 の画面のバージョンの確認）。前回の結果を先に返すのは、同じ requestId の再送に、同じ結果を返すため。ロックの前に確認するのは、食い違う画面の注文にロックを使わせないため |
| Catalog に `schemaVersion: number`（形式のバージョン。今は `SCHEMA_VERSION` の 1）を足す | 古い形式の公開データを読み分けるため（設計書 §2.14 のシステムを更新） |
| 公開の履歴（PublishHistoryEntry）は `publishedAt`、`schemaVersion`、`catalogVersion`、`content` を持つ。`content` は公開した Catalog の JSON の文字列。置き場と何回分を残すかは T2-2 で決める | 古い形式の内容は、今の Catalog の型で表せない。文字列なら形式が変わっても残せる |
| 日時は、シートの行の型でも ISO 8601 の文字列（`+09:00` 付き。例 `2026-11-21T09:30:00+09:00`）で表す。シートの Date との変換は読み書きの層の仕事 | `google.script.run` は Date を返せない（設計書 §3）。型を層ごとに分けない |
| 注文の状態（OrderStatus）は、シートに書く値の文字列（新規、確認済み、渡し済み、キャンセル） | DB タブの▼の値と同じにして、変換をなくす |
| 項目タブの種類と表示のしかた、並べ替えの向き、集計の期間は、行の型ではシートの選択肢の文字のまま持つ（例 `'段階評価'`、`'ドット'`）。Catalog では設計書の英字の値（`'scale'`、`'dots'`）に写す（§4） | シートの値と行の型を同じにして、読み書きを単純にする。英字は画面とサーバーの間の約束だけ |
| 注文と注文明細に住所と、手渡しの日時の欄を作らない（受付日時だけ持つ） | D-2（Issue #21）。LINE で聞く |
| 画面の都合の欄（受付停止中に豆を出さないこと）は型に書かず、仕様で決める | 型は形だけを持つ |

## 3. Catalog の欄

意味と取りうる値だけを書く。形は `src/shared/types.ts`。

| 欄 | 意味と取りうる値 |
|---|---|
| `schemaVersion` | 形式のバージョン。整数。今は 1。形を変えたら上げる |
| `version` | メニューのバージョン。公開ごとに変わる文字列。形は公開の実装（T3-3 以降）で決める。モックは `20261121-0900` の形 |
| `publishedAt` | 公開日時。ISO 8601 の文字列（`+09:00` 付き） |
| `settings` | `accepting`（受付中）、`closedMessage`（受付停止の文言）、`notice`（お知らせ。空なら出さない）、`guide`（案内文）、`limits`（種類数の上限、合計の上限g、1種類の最小g、1種類の上限g、刻みg）、`gramsPerCup`、`favoritesEnabled`。通知先メールと集計の期間は、アプリに送らないので含めない |
| `texts` | 文言。場所の名前から文。文が空の行は含めない（画面が既定の文言を持つ） |
| `categories` | 取扱終了を除く、カテゴリタブの行の順。`icon` は空なら null |
| `deliveries` | 有効な受け取り方法だけ。行の順 |
| `items` | 項目タブの順。種類ごとに `kind` が違い、`scale`（段階評価。`levels` は 3〜10、`ends`、`display` は dots / beans / bar、`group` は省略できる、`bands`）、`single` と `multi`（選択式。`options`、`display` は chips）、`flag`（有無）。項目を足しても型は変わらない |
| `filters` | 使う絞り込みだけ。行の順。`target` は category、decaf、favorite、item（項目名）、group（まとめの名前） |
| `sorts` | 使う並べ替えだけ。先頭が初期の並び。`key` は recommended、price、new、`item:項目名`（段階評価の項目）。`dir` は asc（小さい順）か desc（大きい順） |
| `products` | おすすめ順（豆の表の行の順）。非表示の豆と、取扱終了の豆を含まない。受付停止中も含む。`price100g` は、豆の100g価格が空ならカテゴリの価格 |

項目の値（`products[].values`）の表し方

| 項目の種類 | 値 | 空欄 |
|---|---|---|
| 段階評価 | 1 以上 `levels` 以下の整数 | null |
| 選択式（単一選択） | 候補の文字の配列。0件か1件 | `[]` |
| 選択式（複数選択） | 候補の文字の配列。上からの順の決まりはなく、重複しない | `[]` |
| 有無 | 真偽 | false |

- キーは `items` の項目名と同じで、豆ごとにすべての項目を持つ
- 公開の検証（T3-3）が、必須の空欄、範囲外の値、候補にない値を誤りにする。この文書の例の「誤り」は、その検証が見つける値を示すだけ

## 4. シートの行から Catalog への写し方

実装は後のタスクで行う。ここでは規則と例だけを書く。

| Catalog の欄 | 元の行の型 | 含める行 | 並び | 変換と空の扱い |
|---|---|---|---|---|
| `schemaVersion` | | | | `SCHEMA_VERSION` |
| `version`、`publishedAt` | | | | 公開のたびに新しく作る |
| `settings` | SettingsRow | 1つ | | 限度の5つの数は `limits` にまとめる。`notifyEmail`、`aggregationPeriod`、`revision` は含めない |
| `texts` | TextRow | `text` が空でない行 | 行の順 | `place` をキー、`text` を値にする |
| `categories` | CategoryRow | `discontinued` が false の行 | 行の順 | `icon` が `''` なら null。`revision` は含めない |
| `deliveries` | DeliveryRow | `enabled` が true の行 | 行の順 | `enabled` と `revision` は含めない |
| `items` | ItemRow | すべての行 | 行の順 | 種類の変換は下の表。`bands` は `item` が同じ名前の BandRow を行の順に集める（なければ `[]`）。`options` は `item` が同じ名前の OptionColumn の `options`（なければ `[]`）。`group` が `''` なら欄を省く |
| `filters` | FilterRow | `enabled` が true の行 | 行の順 | `target` の文字を FilterTarget に変換する（下の表） |
| `sorts` | SortRow | `enabled` が true の行 | 行の順 | 下の表 |
| `products` | ProductRow | `visible` が true で、`discontinued` が false の行 | 行の順（おすすめ順） | `icon` が `''` なら null。`price100g` が null ならカテゴリの価格。`visible`、`discontinued`、`revision` は含めない |

項目の種類と表示のしかたの変換

| ItemRow の `kind` | Item の `kind` | ItemRow の `display` | Item の `display` |
|---|---|---|---|
| 段階評価 | `scale` | ドット、豆アイコン、バー | `dots`、`beans`、`bar` |
| 選択式（単一選択） | `single` | チップ | `chips` |
| 選択式（複数選択） | `multi` | チップ | `chips` |
| 有無 | `flag` | 使わない | 欄を置かない |

- `scale` の `ends` は `[endLow, endHigh]`

絞り込みと並べ替えの変換

| 元の `target` | Catalog |
|---|---|
| FilterRow の `カテゴリ`、`デカフェ`、`お気に入り` | `{ type: 'category' }`、`{ type: 'decaf' }`、`{ type: 'favorite' }` |
| FilterRow で、項目名と同じ文字 | `{ type: 'item', item: 項目名 }` |
| FilterRow で、まとめの名前と同じ文字 | `{ type: 'group', group: まとめの名前 }`。項目名とまとめの名前が同じだと決められないので、公開の検証（T3-3）で誤りにする（仮） |
| SortRow の `おすすめ順`、`価格`、`新着` | `recommended`、`price`、`new` |
| SortRow で、項目名と同じ文字 | `item:項目名` |
| SortRow の `direction` | `小さい順` は asc、`大きい順` は desc。`おすすめ順` は `''` で、asc を入れる（仮） |

例

| 入力の行 | 期待する Catalog |
|---|---|
| カテゴリ STANDARD 500（取扱終了でない）、豆 A（表示、STANDARD、価格が空） | `products[0].price100g` は 500 |
| 同じ豆 A の100g価格が 650 | `products[0].price100g` は 650 |
| 豆の行が A（表示）、B（非表示）、C（取扱終了）、D（表示）の順 | `products` は A、D の順。B と C は含まない |
| 豆の行がすべて非表示 | `products` は `[]`。`items`、`categories` はそのまま |
| カテゴリ STANDARD、LIMITED（取扱終了）。LIMITED を使う豆は取扱終了の豆だけ | `categories` は STANDARD だけ。`products[].category` に LIMITED は出ない |
| 豆 A が `味わい` に `['柑橘']`、`産地` は未選択 | `values` は `{ 味わい: ['柑橘'], 産地: [] }` |
| OptionColumn が `味わい` の列を持たない（選択式の項目の候補が0件） | 項目は残り、`options` は `[]` |
| TextRow の `完了の文` の `text` が `''` | `texts` に `完了の文` の欄がない |
| 受付中が false | `settings.accepting` は false。`products` は豆を含む |

## 5. 不変条件と例

境界を含む例を書く。範囲外の値を誤りとして見つける検証は T3-3 の内容で、ここでは扱わない。

| 不変条件 | 境界の例（有効） | 境界の例（誤り。T3-3 が見つける） |
|---|---|---|
| 段階評価の値は 1 以上 `levels` 以下の整数 | `levels` が 5 のとき、1 と 5 | 0、6、2.5 |
| 段階の数 `levels` は 3 以上 10 以下 | 3、10 | 2、11 |
| 区分けの `from`、`to` は 1 以上 `levels` 以下で、`from` ≤ `to` | `levels` が 7 のとき、1〜2、5〜7、3〜3 | 0〜2、5〜8、4〜3 |
| 単一選択の値は 0 件か 1 件 | `[]`、`['エチオピア']` | `['エチオピア', 'ブラジル']` |
| 選択式の値は、その項目の候補のどれか | `['柑橘']` | `['候補にない語']` |
| 選択式の項目の候補は、0件でも型は有効 | `options` が `[]` | 公開では、選ぶ候補がないので検証が止めるかは T3-3 で決める |
| 豆の `price100g` は整数。空ならカテゴリの価格 | 行が null で、カテゴリが 500 なら 500 | |
| 取扱終了の豆は表示にならず、`products` に含まれない | `discontinued` が true で `visible` が false | `discontinued` が true で `visible` が true |
| 取扱終了にしていない豆のカテゴリは、取扱終了でない | | 豆 A（取扱終了でない）のカテゴリが取扱終了 |
| `products` は豆の表の行の順で、非表示の豆と取扱終了の豆を含まない | 行が A、B（非表示）、C のとき A、C | |
| `products` が0件でも Catalog は有効 | `products` が `[]` | |
| 受付停止（`accepting` が false）でも `products` は豆を含む | `accepting` が false で、豆が8件 | |
| 豆の ID は `^b[0-9a-z]{8}$`。豆の表の全行で重ならない | `b7k2m9q4x`、`b00000000`、`bzzzzzzzz` | 空（まだ振っていない行のときだけ有効）、`b7k2m9q4`（7文字）、`b7k2m9q4xx`（9文字）、`B7k2m9q4x`、`a7k2m9q4x` |
| 項目名は重ならない。`values` のキーは `items` の項目名と同じ | | |
| `revision` は1から始まる整数で、保存ごとに1増える | 新しい行は 1、次の保存で 2 | 0、1.5 |
| `systemVersion` は v を付けない | `1.3.0` | `v1.3.0` |
| 空欄の表し方 | 文字は `''`、数は null（行の型）、段階評価の値は null、選択式は `[]`、有無は false | |

## 6. 注文と公開の履歴

- OrderRequest と OrderResult の欄は設計書 §3.2 のとおり。足したのは `systemVersion` と、OrderResult の `OUTDATED`
- OrderRow は DB タブの1行、OrderLineRow は注文明細の1行。住所と、手渡しの日時の欄を持たず、受付日時（`receivedAt`）だけを持つ
- OrderLineRow の豆名、価格、項目の値は、注文時点の値を残す（後でメニューを直しても、過去の注文と分析は変わらない）
- CustomerRow はお客さんタブの1行（設計書 §5.3）。名前の候補の欄は、まとめる名前（`mergedName`）、確認、候補の理由、最初の注文、注文回数。最初の注文は日付だけを表示するが、型は日時の文字列で持つ（仮）
- PublishHistoryEntry の `content` は、公開した Catalog の JSON の文字列。履歴から戻す操作は最初のリリースに入れない

## 7. モック

`mock/` に置く。画面を手元で確認するためと、型の確認のために使う。

| ファイル | 内容 |
|---|---|
| `mock/catalog.json` | 現行メニュー（`_work/raw/getMenuData_2026-11-21.json`）の8種類。項目は設計書 §2.4 の初期の内容（焙煎度 7段階、甘味、酸味、コク、香り 5段階、味わい 複数選択）。現行の値（roast、sweet、acid、body、aroma）をそのまま使う。豆の ID は §2 の形式で振った |
| `mock/variants/scale-levels.json` | 段階の数が項目ごとに違う（10、3、5、7、4）。どの項目も、値にちょうど 1 とちょうど `levels` を含む |
| `mock/variants/many-options.json` | 味わいの候補が32。10個選んだ豆と、選ばない豆がある |
| `mock/variants/sold-out.json` | 売り切れの豆がある。DECAF のカテゴリの豆はすべて売り切れ |
| `mock/variants/closed.json` | 受付停止（`accepting` が false）。`products` は豆を含む |
| `mock/variants/empty.json` | 豆が0件 |
| `mock/variants/long-text.json` | お知らせ、案内文、豆の名前と説明、絞り込みの名前、候補の名前、文言が長い |
| `mock/variants/item-kinds.json` | 単一選択（産地）と有無（オーガニック）の項目を足した。型は変えていない |
| `mock/variants/discontinued.json` | 取扱終了の豆とカテゴリがある。`categories`（CategoryRow）、`products`（ProductRow）、そこから作った `catalog` の組 |
| `mock/variants/hidden.json` | 非表示の豆がある。同じ組の形 |

- 味わいの値は、現行の `tags` の語から、明らかに当てはまる候補だけを選んだ。候補は フルーティー、柑橘、フローラル、チョコ・ナッツ、はちみつ・キャラメル の5つ。例 「柑橘・爽やか・甘い余韻」は `['柑橘']`、「ナッツ・焼き芋・酸味控えめ」は `['チョコ・ナッツ']`
- 現行の `desc` は `description`、`price` は豆の `price100g`、`cat` は `category`、`order` は行の順に写した。現行の `order` の欠番（6）は行の順に影響しない。非表示の豆は現行のデータにないので、`hidden.json` にだけ置く
- 組のモックは、`products` が行の順に並び、非表示の豆と取扱終了の豆を含まないことを、テストが行と突き合わせて確認する
- モックの確認は `test/data-model.test.ts`。シナリオごとに、シナリオの名前を入れたテストがある。JSON は型の注記で確認られない（読み込むと `kind` が string に広がる）ので、`test/helpers/shape.ts` の確認の関数で、型の欄とそろっていること、知らない欄がないことを確認する

## 8. T2-2 以降に残すこと

| 内容 | 決めるところ |
|---|---|
| 公開の履歴の置き場と、何回分を残すか | T2-2（Issue #13） |
| 更新番号の単位（設定は全体か行ごとか、選択肢は列ごとか表ごとか）と、列の置き場 | T2-2 |
| 管理画面の操作の型。下書きの照合に送る値の形 | T2-5（Issue #59） |
| 豆の ID を振る処理と、使った ID の記録の持ち方 | 後のタスク（T3 以降）。論点にした |
| 範囲外の値などを誤りにする検証 | T3-3（Issue #18） |
| `OUTDATED` を返す処理と、画面が再読み込みを促す処理 | T4-3（Issue #28）、T4-7（Issue #32） |
