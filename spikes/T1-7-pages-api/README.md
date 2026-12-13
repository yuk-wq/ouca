# T1-7 Cloudflare Pages の画面から GAS の API を呼ぶ検証

Issue #88。設計は `DESIGN.md`。

- 手順の前に、テスト用スクリプトの中身が丸ごとこの検証のものに置き換わる
- Apps Script の「トリガー」に前の検証のトリガーが残っていたら、右端の「⋮」から「トリガーを削除」で消す

## PC の操作

- Cloudflare の準備が済んでいる（Pages のプロジェクト `ouca-coffee`、本番のブランチは `main`、リポジトリの secrets の `CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID`）
1. `npm run push:spike -- T1-7-pages-api` を実行する
2. スプレッドシートを開き直し、メニュー「T1-7 検証」の「準備」を押して承認する
3. Apps Script の「デプロイ」から Web アプリのデプロイを作る（「次のユーザーとして実行」は「自分」、「アクセスできるユーザー」は「全員」）。既存のデプロイがあれば、新しいバージョンにする。`/exec` で終わる URL を控える
4. `gh variable set T17_API_URL --repo yuk-wq/ouca` を実行し、問われたら URL を貼る。URL をチャットや Issue に貼らない
5. メインのセッションに「済んだ」と伝える。ワークフローの実行と、PC の Chrome での確認は、メインのセッションが行う

## スマホの操作

T1-6 の手順書から参照される節。この節だけで完結する。

1. iPhone の Safari で `https://spike-t17.ouca-coffee.pages.dev/` を開き、画面に「完了」が出るまで待つ
2. 「保存する」を押す
3. タブを閉じ、Safari をアプリの一覧から上に払って終了する
4. 同じ URL を開き直し、「完了」が出るまで待つ
5. iPhone の Chrome で 1〜4 を行う
6. メインのセッションに「済んだ」と伝える

## 片付け

1. `gh variable delete T17_API_URL --repo yuk-wq/ouca` を実行する
2. Apps Script の「デプロイ」の「デプロイを管理」で、この検証のデプロイをアーカイブする

## 開発者向けの補足

### 入口の一覧

| 名前          | 種類                        | 呼び出し元                          |
| ------------- | --------------------------- | ----------------------------------- |
| `doPost`      | Web アプリ（API）           | 画面の `fetch`（誰でも呼べる）      |
| `onOpen`      | シンプルトリガー            | スプレッドシートを開いたとき        |
| `t17Setup_`   | メニュー「準備」            | メニュー                            |

`doPost` は、`DESIGN.md` §3.2 の7つの操作だけを受け付け、決まりに合わない本文は行を書かずに拒否する。

### 検証コードの構成

| ファイル                                 | 中身                                                  |
| ---------------------------------------- | ----------------------------------------------------- |
| `gas/T17Logic.js`                        | サーバーの純粋関数（本文と事実の検証、判定、まとめ）  |
| `gas/T17Api.js`                          | `doPost`、ログに書く処理、準備                        |
| `gas/T17Menu.js`                         | `onOpen` とメニューの項目                             |
| `page/entry.ts`、`page/main.ts`          | 入口のページと、調べる画面                            |
| `page/probe.ts`                          | 画面の純粋関数                                        |
| `build-pages.mjs`                        | 画面のファイルを作る                                  |
| `deploy-check.mjs`、`check-deploy.mjs`   | デプロイの後の検証                                    |
| `.github/workflows/spike-t17-pages.yml`  | 画面を作り、Cloudflare Pages に出し、検証する         |
