// 集計・顧客管理の表示を決める純粋関数（docs/to-be/spec/validation.md §5.4、設計書 §5.2、§5.3）。
import type { DashboardData, ListedCustomer, MergeCandidate } from '../../../shared/admin-api';
import { isPendingMerge } from '../../../shared/dashboard/customers';
import { mergePersons, type MergeGroup, type MergePerson } from '../../../shared/dashboard/merge';
import { normalizeName } from '../../../shared/dashboard/normalize';
import type { AggregationPeriod } from '../../../shared/types';
import { shortDate } from './format';

export const PERIODS: readonly AggregationPeriod[] = ['全期間', '直近4週', '直近12週', '直近52週'];
const ALL: AggregationPeriod = '全期間';
/** 週のグラフに出す週の数。全期間でも、棒が細くならない数にする。 */
const CHART_WEEKS = 12;

/** 今の期間の設定。空は全期間とみなす。 */
export const settingPeriod = ({ periodSetting }: DashboardData): AggregationPeriod =>
  periodSetting.value || ALL;

/** 週ごとの表は読めない注文を数えず、全期間でなければどの表にも入らない。 */
export function undatedCount(data: DashboardData, isWeek: boolean): number {
  return isWeek || data.period !== ALL ? (data.undatedOrderCount ?? 0) : 0;
}

export const emptyText = (period: AggregationPeriod | null): string =>
  period === null || period === ALL ? '注文なし' : '期間内の注文なし';

/** グラフに出す、新しい方の週。 */
export const chartWeeks = (weeks: DashboardData['byWeek']): DashboardData['byWeek'] =>
  weeks.slice(-CHART_WEEKS);

/** 棒の長さの割合（%）。すべて0なら0にする。 */
export const barPercent = (value: number, all: readonly number[]): number => {
  const max = Math.max(0, ...all);
  return max === 0 ? 0 : (value / max) * 100;
};

/** その人の段階評価の平均。段階の情報がない項目（消した項目など）は平均だけにする。 */
export function averageTexts(
  data: Pick<DashboardData, 'scaleItems' | 'scaleItemDetails'>,
  averages: Record<string, number>,
): string[] {
  return data.scaleItems.flatMap((item) => {
    const average = averages[item];
    if (average === undefined) return [];
    const detail = data.scaleItemDetails[item];
    return [`${item} ${average.toFixed(1)}${detail ? ` / ${detail.levels}` : ''}`];
  });
}

export const visitText = (orderCount: number, lastOrderedOn: string, now: Date): string =>
  `${orderCount}回${lastOrderedOn === '' ? '' : ` / 最終 ${shortDate(lastOrderedOn, now)}`}`;

export const orderCountOf = (person: MergePerson): number =>
  person.rows.reduce((sum, row) => sum + row.orderCount, 0);
const lastOf = (person: MergePerson): string =>
  person.rows.reduce((last, row) => (row.lastOrderedOn > last ? row.lastOrderedOn : last), '');
export const personText = (person: MergePerson, now: Date): string =>
  visitText(orderCountOf(person), lastOf(person), now);

/** 注文のある人を、注文の多い順、最後の注文の新しい順に並べる。 */
export const activePersons = (customers: readonly ListedCustomer[]): MergePerson[] =>
  mergePersons(customers)
    .filter((p) => orderCountOf(p) > 0)
    .sort((a, b) => orderCountOf(b) - orderCountOf(a) || (lastOf(a) < lastOf(b) ? 1 : -1));

/** 確認待ちの名前を含まない人。 */
export const registeredPersons = (customers: readonly ListedCustomer[]): MergePerson[] =>
  activePersons(customers).filter((p) => !p.rows.some(isPendingMerge));

const CLUES: Record<MergeCandidate['clue'], string> = {
  device: '同じ端末',
  spelling: '表記の違い',
  prefix: '名前の先頭が同じ',
};

/** 組の中で候補になった理由。person を渡すと、その人とほかの人の間の理由だけにする。 */
export function reasonText(group: MergeGroup, person?: MergePerson): string {
  const personOf = new Map(group.flatMap((p) => p.rows.map((row) => [row.orderName, p])));
  const found = new Set<MergeCandidate['clue']>();
  for (const from of group) {
    for (const { orderName, clue } of from.rows
      .filter(isPendingMerge)
      .flatMap((r) => r.candidates)) {
      const to = personOf.get(orderName);
      if (!to || to === from) continue;
      if (!person || person === from || person === to) found.add(clue);
    }
  }
  const clues = (Object.keys(CLUES) as MergeCandidate['clue'][]).filter((c) => found.has(c));
  if (clues.length > 0) return clues.map((c) => CLUES[c]).join('、');
  // 理由をシートで直した行は、候補を読み取れない
  const rows = (person ? [person] : group).flatMap((p) => p.rows);
  return rows
    .filter(isPendingMerge)
    .map((row) => row.reason)
    .join('、');
}

/** 組の中で、注文が最も多い人の名前。集計に使う名前の初めの選択にする。 */
export const defaultName = (persons: readonly MergePerson[]): string =>
  persons.reduce((a, b) => (orderCountOf(b) > orderCountOf(a) ? b : a)).name;

/** 入力した名前が別の人の名前なら、統合先になるその人。行き先の決め方は mergeChanges と同じにする。 */
export function mergeTarget(
  customers: readonly ListedCustomer[],
  person: MergePerson,
  name: string,
): MergePerson | null {
  const persons = mergePersons(customers);
  const target =
    persons.find((p) => p.rows.some((row) => row.orderName === name)) ??
    persons.find((p) => p.name === name);
  return target && target.name !== person.name ? target : null;
}

/** 統合先の候補。名前を変えていない間はほかの全員、変えたら一致する人だけにする。 */
export function nameSuggestions(
  customers: readonly ListedCustomer[],
  person: MergePerson,
  input: string,
): MergePerson[] {
  const text = input.trim() === person.name ? '' : normalizeName(input);
  return activePersons(customers).filter(
    (p) =>
      p.name !== person.name &&
      [p.name, ...p.rows.map((row) => row.orderName)].some((n) => normalizeName(n).includes(text)),
  );
}

export type NameForm = { name: string; removed: string[] };
export function nameErrors({ name, removed }: NameForm): Record<string, string> {
  const text = name.trim();
  if (text === '') return { name: '集計に使う名前が空です' };
  // 外した名前を集計に使うと、外した人とまた1人になる
  return removed.includes(text) ? { name: '統合から外す名前と同じです' } : {};
}
