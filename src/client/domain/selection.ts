// 選んだ豆（量と注文時の選択肢）の状態を変える処理（T5-2、#34。app-screens.md §3）。
// DOM を使わない純粋関数だけにする。
import type { CatalogOrderChoice } from '../../shared/types';

export type SelectedLine = { grams: number; choices: Record<string, string> };

/** キーは豆の ID。選んだ順を保つ。 */
export type Selection = Record<string, SelectedLine>;

const hasOwn = (obj: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(obj, key);

/**
 * 選択肢の名前ごとの、選んでいる候補と料金。名前はメニューの順。
 * choices にある候補がメニューになければ先頭の候補にする（料金の計算 choicesFeeOf と同じ）。
 */
export function selectedChoices(
  orderChoices: readonly CatalogOrderChoice[],
  choices: Record<string, string>,
): { name: string; value: string; fee: number }[] {
  return orderChoices.flatMap(({ name, values }) => {
    const chosen = hasOwn(choices, name)
      ? values.find((v) => v.value === choices[name])
      : undefined;
    const picked = chosen ?? values[0];
    return picked ? [{ name, value: picked.value, fee: picked.fee }] : [];
  });
}

/** 選択肢の名前から候補への対応。 */
export function choiceValues(
  choices: readonly { name: string; value: string }[],
): Record<string, string> {
  return Object.fromEntries(choices.map((c) => [c.name, c.value]));
}

/** 量を選ぶ。新しく選ぶ豆には先頭の候補を入れ、選択済みなら量だけを変える。 */
export function setGrams(
  selection: Selection,
  productId: string,
  grams: number,
  orderChoices: readonly CatalogOrderChoice[],
): Selection {
  const current = hasOwn(selection, productId) ? selection[productId] : undefined;
  const choices = current?.choices ?? choiceValues(selectedChoices(orderChoices, {}));
  return { ...selection, [productId]: { grams, choices } };
}

export function removeProduct(selection: Selection, productId: string): Selection {
  const next = { ...selection };
  delete next[productId];
  return next;
}

/** 選んだ豆の候補を変える。選んでいない豆なら変えない。 */
export function setChoice(
  selection: Selection,
  productId: string,
  name: string,
  value: string,
): Selection {
  const current = hasOwn(selection, productId) ? selection[productId] : undefined;
  if (!current) return { ...selection };
  return {
    ...selection,
    [productId]: { ...current, choices: { ...current.choices, [name]: value } },
  };
}

/** 豆の ID から量。gramsOptions と remainingAllowance に渡す形。 */
export function gramsById(selection: Selection): Record<string, number> {
  return Object.fromEntries(Object.entries(selection).map(([id, l]) => [id, l.grams]));
}
