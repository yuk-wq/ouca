// 書いた値と読み直した値をセルごとに比べる純粋関数（DESIGN.md §4 の項目 1）。

export type CellComparison = {
  rows: number;
  matched: number;
  /** 一致しない最初の行（シートの行番号。1から）、字数の差（文字列のときだけ）、値の型 */
  first: { row: number; lengthDiff: number | null; type: string } | null;
};

const typeOf = (v: unknown): string => (v instanceof Date ? 'Date' : typeof v);

export function compareCells(expected: string[], actual: unknown[][]): CellComparison {
  let matched = 0;
  let first: CellComparison['first'] = null;
  expected.forEach((want, i) => {
    const got = actual[i]?.[0];
    if (got === want) {
      matched++;
    } else if (first === null) {
      first = {
        row: i + 1,
        lengthDiff: typeof got === 'string' ? got.length - want.length : null,
        type: typeOf(got),
      };
    }
  });
  return { rows: expected.length, matched, first };
}

/** 書く前の書式（getNumberFormats() の値）の種類。すべて同じならその書式、混ざれば mixed、空なら none。 */
export function describeFormats(formats: string[][]): string {
  const all = new Set(formats.flat());
  if (all.size === 0) return 'none';
  return all.size === 1 ? [...all][0]! : 'mixed';
}
