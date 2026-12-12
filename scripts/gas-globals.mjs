// GAS の外から呼べる入口の一覧（docs/to-be/design.md §3.3、docs/to-be/spec/loader.md §7）。名前と種類の組で、ここだけに書く。
// 種類: webapp、api、admin、simpleTrigger、ownerMenu、installedTrigger。
// 末尾 _ は ownerMenu と installedTrigger にだけ付ける。決まりは scripts/gas-entries.mjs で確かめる。
// src/loader/main.ts の export と同じ名前にする。esbuild の包み OUCA_ だけが一覧の外。
// ローダーの入口の一覧は、テンプレートの後に「システムを更新」で変えられない。
export const GAS_ENTRIES = [
  { name: 'doGet', kind: 'webapp' },
  { name: 'doPost', kind: 'webapp' },
  { name: 'getCatalog', kind: 'api' },
  { name: 'placeOrder', kind: 'api' },
  { name: 'adminCall', kind: 'admin' },
  { name: 'adminUpload', kind: 'admin' },
  { name: 'onOpen', kind: 'simpleTrigger' },
  { name: 'menuPublish_', kind: 'ownerMenu' },
  { name: 'menuUpdate_', kind: 'ownerMenu' },
  { name: 'menuRollback_', kind: 'ownerMenu' },
  { name: 'menuExport_', kind: 'ownerMenu' },
  { name: 'menuSetup_', kind: 'ownerMenu' },
  { name: 'onTimer_', kind: 'installedTrigger' },
];
