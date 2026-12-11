// ローダーの入口（外から呼べる関数）。名前と種類は scripts/gas-globals.mjs の一覧と同じにする（docs/to-be/spec/loader.md §7）。
// 1回目の依頼では形だけ。中身は2回目に実装する。どの入口も、実装では例外を投げない。

const TODO = (): never => {
  throw new Error('未実装');
};

export function doGet(e?: unknown): unknown {
  void e;
  return TODO();
}

export function doPost(e?: unknown): unknown {
  void e;
  return TODO();
}

export function getCatalog(bodyJson?: unknown): unknown {
  void bodyJson;
  return TODO();
}

export function placeOrder(bodyJson?: unknown): unknown {
  void bodyJson;
  return TODO();
}

export function adminCall(json?: unknown): unknown {
  void json;
  return TODO();
}

export function adminUpload(form?: unknown): unknown {
  void form;
  return TODO();
}

export function onOpen(e?: unknown): unknown {
  void e;
  return TODO();
}

export function menuPublish_(): void {
  TODO();
}

export function menuUpdate_(): void {
  TODO();
}

export function menuRollback_(): void {
  TODO();
}

export function menuExport_(): void {
  TODO();
}

export function menuSetup_(): void {
  TODO();
}

export function onTimer_(e?: unknown): unknown {
  void e;
  return TODO();
}
