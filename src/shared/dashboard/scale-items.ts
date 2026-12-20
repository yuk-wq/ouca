// 人ごとの表の平均の列の項目名の並べ方（設計書 §5.2）。
import type { DashboardData } from '../admin-api';

/**
 * 今の段階評価の項目を項目タブの順に並べ、その後に、期間中の注文明細にあって今の項目にない項目名を名前の順に足す。
 * 期間中の項目名は、集計した人ごとの平均の鍵から読む。
 */
export function scaleItemNames(
  currentNames: readonly string[],
  byPerson: readonly Pick<DashboardData['byPerson'][number], 'scaleAverages'>[],
): string[] {
  const current = new Set(currentNames);
  const others = new Set<string>();
  for (const person of byPerson) {
    for (const name of Object.keys(person.scaleAverages)) if (!current.has(name)) others.add(name);
  }
  return [...new Set(currentNames), ...[...others].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))];
}
