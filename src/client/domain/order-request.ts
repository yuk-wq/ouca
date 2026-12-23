// 注文の送る内容と、前に送った注文と同じかの判断（T5-2、#34。app-screens.md §5、§5.1）。
// DOM を使わない純粋関数だけにする。
import type { Catalog, OrderRequest } from '../../shared/types';
import { choiceValues, selectedChoices, type Selection } from './selection';

export function buildOrderRequest(input: {
  requestId: string;
  systemVersion: string;
  catalog: Catalog;
  name: string;
  delivery: string;
  note: string;
  selection: Selection;
  favorites: readonly string[];
  deviceId: string;
}): OrderRequest {
  const { catalog } = input;
  return {
    requestId: input.requestId,
    systemVersion: input.systemVersion,
    catalogVersion: catalog.version,
    name: input.name,
    delivery: input.delivery,
    note: input.note,
    lines: Object.entries(input.selection).map(([productId, { grams, choices }]) => ({
      productId,
      grams,
      choices: choiceValues(selectedChoices(catalog.orderChoices, choices)),
    })),
    favorites: catalog.settings.favoritesEnabled ? [...input.favorites] : [],
    deviceId: input.deviceId,
  };
}

/** 明細を、豆と候補の並びによらない文字列にする。 */
function linesKey(lines: OrderRequest['lines']): string {
  return JSON.stringify(
    lines
      .map((l) => JSON.stringify([l.productId, l.grams, Object.entries(l.choices ?? {}).sort()]))
      .sort(),
  );
}

/** 名前、受け取り方法、備考、明細が同じか。同じなら同じ requestId で送り直す。 */
export function isSameOrder(a: OrderRequest, b: OrderRequest): boolean {
  return (
    a.name === b.name &&
    a.delivery === b.delivery &&
    a.note === b.note &&
    linesKey(a.lines) === linesKey(b.lines)
  );
}
