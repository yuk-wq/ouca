// ログの行とまとめの行（DESIGN.md §4）。例外の文、メールアドレス、本文は書かない。
import type { Fact, FactItem, Judgment } from './judge';

const JUDGE_ITEMS: readonly string[] = [
  'rows',
  'writeError',
  'matchedCells',
  'fileRestored',
  'cachePutError',
  'cacheRestored',
  'totalMs',
  'cacheComplete',
] satisfies FactItem[];

export const LOG_HEADER = ['時刻', '項目', '対象', '名前', '回', '値'];

/** ログの1行。時刻は文字列（書く側が列の書式を `@` にする）。判定に使わない補助の事実も同じ形で書く。 */
export function logRowFromFact(
  at: Date,
  fact: {
    item: string;
    target: string;
    name?: string;
    run?: number;
    value: number | boolean | string;
  },
): (string | number | boolean)[] {
  const jst = new Date(at.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
  return [jst, fact.item, fact.target, fact.name ?? '', fact.run ?? '', fact.value];
}

/** ログの行（シートから読んだ値）から、判定に使う事実を取り出す。 */
export function factsFromLogRows(rows: unknown[][]): Fact[] {
  const out: Fact[] = [];
  for (const r of rows) {
    const [, item, target, name, run, value] = r;
    if (typeof item !== 'string' || !JUDGE_ITEMS.includes(item) || typeof target !== 'string')
      continue;
    if (typeof value !== 'number' && typeof value !== 'boolean' && typeof value !== 'string')
      continue;
    const fact: Fact = { item: item as FactItem, target, value };
    if (typeof name === 'string' && name !== '') fact.name = name;
    if (typeof run === 'number') fact.run = run;
    out.push(fact);
  }
  return out;
}

/** まとめのタブの行。1行目が見出し。 */
export function summaryRows(judgments: Judgment[]): string[][] {
  return [
    ['確認', '判定', '根拠', '足りない事実', '設計への影響'],
    ...judgments.map((j) => [
      j.check,
      j.verdict,
      JSON.stringify(j.evidence),
      j.missing.join(', '),
      j.impact,
    ]),
  ];
}
