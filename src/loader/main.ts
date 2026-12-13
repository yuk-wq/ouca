// ローダーの入口（外から呼べる関数）。名前と種類は scripts/gas-globals.mjs の一覧と同じにする（docs/to-be/spec/loader.md §7）。
// どの入口も例外を投げない。この一覧は、テンプレートの後に「システムを更新」で変えられない。
export { doGet, doPost, getCatalog, placeOrder } from './web';
export { adminCall, adminUpload } from './admin';
export { onOpen, menuPublish_, menuUpdate_, menuRollback_, menuExport_, menuSetup_ } from './menu';
export { onTimer_ } from './timer';
