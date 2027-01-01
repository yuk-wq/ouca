// 「公開を押し直してください」の記録（docs/to-be/spec/loader.md §15.5）。スクリプトのプロパティ OUCA_M_NEEDS_REPUBLISH に、書いた日時を置く。
// 書くのは republish（作り直せなかったとき）と、前のバージョンに戻すローダー（戻した先の republish が失敗したとき）。
// 消すのは republish（作り直せた、今の形式のまま）と commitPublish（公開が成功したとき）。
// ローダーはテンプレートの後に変えられないので、鍵の名前は変えない。

export const NEEDS_REPUBLISH_PROPERTY = 'OUCA_M_NEEDS_REPUBLISH';
