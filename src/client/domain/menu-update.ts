// メニューが新しくなったときの選択の扱い（T5-2、#34。app-screens.md §6）。
// DOM を使わない純粋関数だけにする。知らせの文言は持たない。
import { gramsOptions } from '../../shared/limits';
import type { Catalog, CatalogSort } from '../../shared/types';
import { buildFilters, type FilterKey, type FilterSelection } from './filter';
import { choiceValues, gramsById, selectedChoices, type Selection } from './selection';
import { defaultSort } from './sort';

export type MenuState = {
  selection: Selection;
  delivery: string;
  filters: FilterSelection;
  sort: CatalogSort;
};

export type MenuChange =
  | { type: 'soldOut'; names: string[] }
  | { type: 'missing'; names: string[] }
  | { type: 'limits' }
  | { type: 'choices'; names: string[] }
  | { type: 'delivery' };

/** 選んでいる絞り込みの候補のうち、新しいメニューの絞り込みにあるものだけを残す。 */
function keptFilters(selection: FilterSelection, catalog: Catalog): FilterSelection {
  const kept: FilterSelection = {};
  for (const control of buildFilters(catalog)) {
    const key: FilterKey = control.key;
    const chosen = Object.prototype.hasOwnProperty.call(selection, key)
      ? selection[key]
      : undefined;
    if (control.kind === 'toggle') {
      if (typeof chosen === 'boolean') kept[key] = chosen;
    } else if (Array.isArray(chosen)) {
      const values = chosen.filter((v) => control.options.includes(v));
      if (values.length > 0) kept[key] = values;
    }
  }
  return kept;
}

export function applyNewMenu(
  state: MenuState,
  oldCatalog: Catalog,
  newCatalog: Catalog,
): { state: MenuState; changes: MenuChange[] } {
  const changes: MenuChange[] = [];

  // 1. 売り切れの豆と、メニューにない豆を外す。名前はお客さんが見ていた古いメニューのもの
  let selection: Selection = {};
  const soldOut: string[] = [];
  const missing: string[] = [];
  for (const [id, line] of Object.entries(state.selection)) {
    const product = newCatalog.products.find((p) => p.id === id);
    if (product && !product.soldOut) {
      selection[id] = line;
      continue;
    }
    const name = (oldCatalog.products.find((p) => p.id === id) ?? product)?.name;
    if (name !== undefined) (product ? soldOut : missing).push(name);
  }
  if (soldOut.length > 0) changes.push({ type: 'soldOut', names: soldOut });
  if (missing.length > 0) changes.push({ type: 'missing', names: missing });

  // 2. 残った量のうち1つでも選べなければ、すべて外す
  const grams = gramsById(selection);
  const allAvailable = Object.entries(grams).every(([id, g]) =>
    gramsOptions(newCatalog.settings.limits, grams, id, false).some(
      (o) => o.grams === g && o.available,
    ),
  );
  if (!allAvailable) {
    selection = {};
    changes.push({ type: 'limits' });
  }

  // 3. なくなった候補は先頭に戻す
  const reset = new Set<string>();
  for (const [id, line] of Object.entries(selection)) {
    const choices = choiceValues(selectedChoices(newCatalog.orderChoices, line.choices));
    for (const [name, value] of Object.entries(line.choices)) {
      if (!Object.prototype.hasOwnProperty.call(choices, name) || choices[name] !== value) {
        reset.add(name);
      }
    }
    selection[id] = { grams: line.grams, choices };
  }
  if (reset.size > 0) changes.push({ type: 'choices', names: [...reset] });

  // 4. 受け取り方法
  let delivery = state.delivery;
  if (!newCatalog.deliveries.some((d) => d.name === delivery)) {
    delivery = newCatalog.deliveries[0]?.name ?? '';
    changes.push({ type: 'delivery' });
  }

  // 5. 絞り込みと並べ替えは知らせない
  const sort =
    newCatalog.sorts.find((s) => s.key === state.sort.key && s.dir === state.sort.dir) ??
    defaultSort(newCatalog);

  return {
    state: { selection, delivery, filters: keptFilters(state.filters, newCatalog), sort },
    changes,
  };
}
