// 名寄せの組と、保存する changes を作る純粋関数（docs/to-be/spec/admin-api.md §5.7、設計書 §5.3）。画面が使う。
import type { CustomerChange, ListedCustomer } from '../admin-api';
import { destination, isPendingMerge } from './customers';

/** 集計で1人になる名前のまとまり。`name` は集計に使う名前、`rows` はその名前で集計する全部の行。 */
export type MergePerson = { name: string; rows: ListedCustomer[] };
/** 同じ人かを決める組。 */
export type MergeGroup = MergePerson[];

/** お客さんタブの行を、集計で1人になる人ごとにまとめる。人の順と行の順は、お客さんタブの行の順。 */
export function mergePersons(customers: readonly ListedCustomer[]): MergePerson[] {
  const persons = new Map<string, ListedCustomer[]>();
  for (const row of customers) {
    persons.set(destination(row), [...(persons.get(destination(row)) ?? []), row]);
  }
  return [...persons].map(([name, rows]) => ({ name, rows }));
}

/**
 * 確認待ちの行を、候補でつながる人の組にする。組の単位は名前でなく人にする（統合済みの名前が分かれないように）。
 * 確認待ちの行はすべてどれかの組に入る。組の順は確認待ちの行の順、組の中の順はお客さんタブの行の順。
 */
export function mergeGroups(customers: readonly ListedCustomer[]): MergeGroup[] {
  const persons = mergePersons(customers);
  const byName = new Map(customers.map((row) => [row.orderName, row]));

  const parent = new Map<string, string>();
  const rootOf = (name: string): string => {
    const up = parent.get(name);
    return up === undefined ? name : rootOf(up);
  };
  const pending = customers.filter(isPendingMerge);
  for (const row of pending) {
    for (const candidate of row.candidates) {
      const other = byName.get(candidate.orderName);
      if (!other) continue;
      const [a, b] = [rootOf(destination(row)), rootOf(destination(other))];
      if (a !== b) parent.set(b, a);
    }
  }

  return [...new Set(pending.map((row) => rootOf(destination(row))))].map((root) =>
    persons.filter(({ name }) => rootOf(name) === root),
  );
}

/**
 * 組の決定を、`confirmCustomer` の `changes` にする。
 * `same` は同じ人に選んだ人の名前（`persons`）と、まとめた後の集計に使う名前（`name`。空にしないことは呼び出し元が確認する）。null は全員が別の人。
 * - 選んだ人に含まれる名前は、確認済みの行も含めてすべて書く（1人が2人に分かれないように）
 * - 選ばなかった人は、未確認の行だけを自分の名前で確認する（以前の統合は解除しない）
 * - `name` が選んでいない行の注文の名前（選んだ人の名前を除く）なら、その行の行き着く名前にまとめる（集計は集計に使う名前を1段しかたどらない）
 */
export function mergeChanges(
  customers: readonly ListedCustomer[],
  group: MergeGroup,
  same: { persons: readonly string[]; name: string } | null,
): CustomerChange[] {
  const selected = new Set(same?.persons);
  let name = same?.name.trim() ?? '';
  const named = customers.find((row) => row.orderName === name);
  if (named && !selected.has(name) && !selected.has(destination(named))) name = destination(named);

  // 注文の名前ごとに1件にする（シートに同じ名前の行が2つあるときは、confirmCustomer が INVALID で知らせる）
  const changes = new Map<string, string>();
  if (same) {
    for (const row of customers) {
      const to = destination(row);
      if (selected.has(to) || to === name) changes.set(row.orderName, name);
    }
  }
  for (const row of group.flatMap((person) => person.rows)) {
    if (!row.confirmed && !changes.has(row.orderName)) changes.set(row.orderName, row.orderName);
  }

  return [...changes].map(([orderName, mergedName]) => ({
    orderName,
    mergedName,
    confirmed: true,
  }));
}

/**
 * 1人の名前の編集を、`confirmCustomer` の `changes` にする。
 * `removed` は統合から外す注文の名前で、自分の名前に戻す。`name` が空でないことと、`removed` にないことは呼び出し元が確認する。
 */
export function renameChanges(
  customers: readonly ListedCustomer[],
  person: MergePerson,
  name: string,
  removed: readonly string[],
): CustomerChange[] {
  return mergeChanges(customers, [person], { persons: [person.name], name }).map((c) =>
    removed.includes(c.orderName) ? { ...c, mergedName: c.orderName } : c,
  );
}
