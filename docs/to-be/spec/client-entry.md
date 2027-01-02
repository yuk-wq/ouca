# 【新設計】アプリの入口のページと画面の間の取り決めの仕様

> 【新設計】作り直した後の姿についての文書。T5-1（#33）。Cloudflare Pages に置くアプリの入口のページと、バージョンごとのパスに置くお客さんの画面の間の取り決め、起動時の振る舞い、公開前のプレビューに備えた画面の根の部品の作りを決める。設計の正本は `docs/to-be/design.md`（§1、§3.4、§4、§4.1、§4.2、§4.5、§4.6）。固定文言は `docs/to-be/spec/validation.md` §7.1。

## 用語

説明の元は `docs/to-be/glossary.md`。

| 用語 | 意味 |
|---|---|
| アプリ | お客さんが注文するサイト。スマホのブラウザ（主に iPhone の Safari と Chrome）で開くページで、メニューを見て注文する。画面は Cloudflare Pages に置き、サーバーの処理は `doPost` で呼ぶ |
| アプリの入口のページ | Cloudflare Pages の最上位のページで、お客さんに共有する URL で開く。バージョンを持たない。`doPost` の `getCatalog` で稼働中のシステムのバージョンとメニューを取得し、そのバージョンの画面のファイルを同じページの中に読み込む |
| Cloudflare Pages | Cloudflare の、画面のファイルを URL で出すサービス。アプリの画面を、システムのバージョンごとのパス（`/v1.3.0/` など）に置く。注文の内容は渡らない（アクセスの記録として IP アドレスなどは残る） |
| 公開前のプレビュー | 管理画面で、下書きから作ったメニューを、お客さんの画面と同じ部品で描いて見せること。テスト用に画面を出す Cloudflare Pages のプレビュー用のデプロイとも、公開の前の変更点の確認（`previewPublish`）とも別 |
| 画面のバージョンの確認 | 画面が送ったシステムのバージョンとサーバーのシステムのバージョンを比べ、違えば操作を拒否して再読み込みを促すこと。モジュールの操作だけに行い、ローダーの処理（今のシステムのバージョン、システムを更新、前のバージョンに戻す）には行わない。`getCatalog` は入口のページがシステムのバージョンを送れないので、確認の対象外 |
| 端末ID | お客さんの端末（ブラウザ）ごとに作る、名前の入っていない ID。同じ端末からの注文だと分かる手がかりとして、名寄せに使う |
| お気に入り（ハート） | お客さんがアプリで豆に付ける印。お客さんの端末（ブラウザ）に保存し、注文と一緒に送る |
| 検証済み、資料にある、未確認 | GAS の動作の根拠の3つの分け方。検証済みは動くコードで検証した `spikes.md` の項目の結果、資料にあるは `sources.md` の行の原文、未確認はそのどちらでもないもの |

## 1. 入口のページと画面の間の取り決め

アプリの入口のページは、バージョンごとのパスの画面を、次の取り決めで読み込んで起動する。型の正本は `src/client/entry-contract.ts`。

### 1.1 バージョンごとのパス

- システムのバージョンを `formatVersionLabel(systemVersion)`（`src/shared/version.ts`）で `v` 付きにしたディレクトリに、画面のファイルを置く
  - JavaScript（ES モジュール）: `/<vX.Y.Z>/app.js`（例 `/v1.3.0/app.js`）
  - スタイルシート: `/<vX.Y.Z>/app.css`（例 `/v1.3.0/app.css`）
- `systemVersion` は、先頭の `v` を1つ除いた文字列が `/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/` に一致するものだけを受け入れる
  - 形式外の値（空文字、`..` を含む値、スラッシュを含む値など）は、ファイルを取りに行かずに読み込み失敗（バージョンが見つからないときと同じ案内）として扱う

### 1.2 画面モジュールの export

バージョンごとの `app.js` は、次の関数を名前付きで export する。

```ts
export function mountApp(container: HTMLElement, props: AppMountProps): MountedApp;
```

- `AppMountProps`
  - `catalog: Catalog`: `getCatalog` の応答の `data`（`src/shared/types.ts`）
  - `systemVersion: string`: 稼働中のシステムのバージョン（`getCatalog` の応答の `systemVersion`）
  - `apiUrl: string`: `doPost` を呼ぶ API の URL
  - 入口のページが渡してはならないもの（注文を送る処理、端末の保存の読み書き）は取り決めに含めない。公開前のプレビューは `mountApp` ではなく `AppRoot`（§4）を直接描画する
- `MountedApp`
  - `unmount(): void`: 画面を破棄して `container` を空にする

### 1.3 API の URL の受け取り方

入口のページは、次の優先順で API の URL を受け取る。空白だけの文字列や空の文字列は未設定として次を見る。

1. ビルド時に入れる環境変数 `VITE_API_URL`（GitHub Actions のリポジトリの変数から入れる。設計書 §4.4）
2. 入口のページの `<html>` の `data-api-url` 属性（例 `<html lang="ja" data-api-url="https://script.google.com/macros/s/…/exec">`）

- 本番のビルドで API の URL が空のときにビルドを失敗させる仕組みは、T6-1（リリースの仕組み、#36）で対応する（#36 の受け入れ基準に、T5-1（#33、PR #218）から送られた作業として記載済み）
- 手元の開発サーバー（`npm run dev`）で API の URL が未設定のときは、モックのメニューと `AppRoot` で動作する

## 2. バージョンが見つからないときの判定

Cloudflare Pages は、存在しないバージョンのパスにも status 200 で `text/html` の入口のページを返す（検証済み。`docs/to-be/spikes.md` の T1-7 の P5）。そのため、入口のページは HTTP ステータスでバージョンの有無を判定しない。

- ES モジュールの動的 `import()` が失敗したとき（`text/html` が返ることによる MIME の不一致や通信失敗など）、バージョンが見つからないと判断する
- 読み込んだモジュールに `mountApp` 関数がないときも、同じくバージョンが見つからないと判断する
- `app.css` は `<link rel="stylesheet">` で読み込む。既に同じ `href` の `<link>` があれば再利用する
- 失敗したときは、入口のページの固定文言（`docs/to-be/spec/validation.md` §7.1）と「もう一度読み込む」ボタンを出す

## 3. 起動から表示までの流れと失敗の扱い

1. 入口のページの HTML を開いた直後に、インラインの CSS と HTML でスプラッシュを出す
2. `localStorage` の最終表示時刻（キー `ouca:splashLastSeenAt`、数値の時刻のみ。メニューは保存しない）を読む
   - `window.localStorage` の取得も含めて `try/catch` で囲む。例外が出たときは続けて開き直したとは判断せず、最低表示時間（800ms）を待つ
   - 最終表示時刻から 5分（300,000ms）以内の再訪であれば、続けて開き直したと判断し、最低表示時間を省く
   - 表示時刻を `localStorage` に書き込む（例外が出ても続行する）
3. `doPost` の `getCatalog` を 1 回呼ぶ（本文は `{ "op": "getCatalog" }` の JSON の文字列、`Content-Type` は `text/plain`）
   - 応答が届くまでは、続けて開き直したときも含めてスプラッシュを出したままにする
   - 1.5秒（1,500ms）を過ぎても完了していなければ、スプラッシュに読み込み中であることを出す
   - 15秒（15,000ms）を過ぎても応答が返らなければ、通信を中断（`AbortController`）し、読み込み失敗の画面を出す
4. 応答と画面の読み込み
   - `ok: true` かつ `systemVersion` が有効な形式のときだけ、`/v<X.Y.Z>/app.js` を読み込み、`mountApp` の存在を確認した後に `/v<X.Y.Z>/app.css` を読み込む
   - 次のいずれかに当たるときは、バージョンの画面を読み込まずに、入口のページが読み込み失敗の画面と「もう一度読み込む」ボタンを出す
     - 通信の失敗（`fetch` の失敗、HTTP の異常、JSON として読めない、応答の形が不正）、または時間切れ
     - `ok: false`（`systemVersion` が入っていてもバージョンの画面を読み込まない。設計書 §1、§4）
     - `systemVersion` が `null` または形式外
     - バージョンの画面の `import()` 失敗、`mountApp` がない、または `mountApp` の呼び出しが例外を投げた（どれも `docs/to-be/spec/validation.md` §7.1 のバージョン未検出と同じ案内「画面を読み込めませんでした。しばらくしてから、もう一度お試しください。」を出す）
5. 最低表示時間が過ぎ（続けて開き直したときは待たない）、かつ `mountApp` の呼び出しが済んだ時点で、スプラッシュを消して画面を出す
6. 「もう一度読み込む」ボタンを押したときは、読み込み失敗の画面を隠し、読み込み中の表示も消してスプラッシュを出し直し、3 からやり直す

- 入口のページも画面も、メニュー（`Catalog`）を端末（`localStorage`、`sessionStorage`）に保存しない
- 読み込み失敗の画面とスプラッシュの読み込み中の表示は、メニューを取得できていないため文言タブを使えない。固定文言は `docs/to-be/spec/validation.md` §7.1 に書く

## 4. 画面の根の部品の作り（公開前のプレビュー対応）

設計書 §4.6 に合わせ、お客さんの画面の根の部品 `AppRoot`（`src/client/view/AppRoot.tsx`）は次の作りを持つ。

- 引数で `catalog`、`systemVersion`、`api`、任意の `storage`、`backNavigation`（ブラウザの「戻る」の扱い。`docs/to-be/spec/app-screens.md` §1）、`reload`（`OUTDATED` の「ページを開き直す」で呼ぶ処理。省略するとページを読み込み直す。同 §5.2）、`onOrderBlocked`（渡すと、注文のボタンで入力の検証も送信もせずに、これを呼ぶ）を受け取り、入口のページがなくても単独で描画できる
  - 公開前のプレビューでは、下書きのメニュー、通信しないプレビュー用の API 層、端末に書き込まない `createMemoryClientStorage()`、注文不可の通知を出す `onOrderBlocked` を渡す。`mountApp` は `onOrderBlocked` を渡さない
- 端末の保存（お気に入り、前回の名前、端末ID）は `ClientStorage` インターフェース経由で受け取る
  - ブラウザ用の `createBrowserClientStorage()` は、`window.localStorage` の取得も含めて `try/catch` で囲み、失敗してもエラーにしない
- 画面の CSS（`src/client/view/app.css`）は、すべてのルールを根の要素 `.ouca-app` の配下に閉じ込める
  - 管理画面に同梱しても、管理画面の CSS と互いに影響しない
- 根の要素 `.ouca-app` は次の役割を持つ
  - `container-type: size` と `position: relative` により、大きさの切り替えと、固定・重ね合わせ部品の基準になる
  - 内部にスクロール領域 `.ouca-app__scroll` を持ち、`window` のスクロールに頼らない
  - 重ね合わせ用の領域 `.ouca-app__overlay` を根の要素の内側に持つ
- シートの値や文言は Preact の既定のエスケープで描画し、`dangerouslySetInnerHTML` は使わない
- スクロールする領域の最後の右端に、`formatVersionLabel(systemVersion)`（例 `v1.3.0`）を出す。画面の下に合計バーを置くので、重ねない
