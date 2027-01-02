// 並び順の変更（docs/to-be/spec/admin-api.md §5.9）。純粋関数。
import type { ItemRow, OrderChoiceRow } from '../../../shared/types';

/** index の要素を1つ前か後ろへ動かす。端より先へは動かさない。 */
export function move<T>(list: readonly T[], index: number, delta: -1 | 1): T[] {
  const next = [...list];
  const to = index + delta;
  if (to < 0 || to >= next.length) return next;
  [next[index], next[to]] = [next[to]!, next[index]!];
  return next;
}

/** isMovable の要素の位置に ordered を順に入れる。ほかの要素は元の位置に残す。 */
export function rearrange<T>(
  all: readonly T[],
  isMovable: (value: T) => boolean,
  ordered: readonly T[],
): T[] {
  let i = 0;
  return all.map((v) => (isMovable(v) ? ordered[i++]! : v));
}

/** 並び順を変える単位。段階評価の項目のグループは、まとめて1つ。 */
export type ItemUnit = { id: string; name: string; grouped: boolean; items: ItemRow[] };

export const groupOf = (item: ItemRow): string => (item.kind === '段階評価' ? item.group : '');

export function itemUnits(items: readonly ItemRow[]): ItemUnit[] {
  const units: ItemUnit[] = [];
  for (const item of items) {
    const group = groupOf(item);
    const unit = group === '' ? undefined : units.find((u) => u.grouped && u.name === group);
    if (unit) unit.items.push(item);
    else {
      units.push({ id: item.id, name: group || item.name, grouped: group !== '', items: [item] });
    }
  }
  return units;
}

/** 注文時の選択肢の、名前1つ分の行。 */
export type ChoiceGroup = { name: string; rows: OrderChoiceRow[]; enabled: boolean };

export function choiceGroups(rows: readonly OrderChoiceRow[]): ChoiceGroup[] {
  const groups = new Map<string, OrderChoiceRow[]>();
  for (const row of rows) groups.set(row.name, [...(groups.get(row.name) ?? []), row]);
  return [...groups].map(([name, own]) => ({
    name,
    rows: own,
    enabled: own.some((r) => r.enabled),
  }));
}
