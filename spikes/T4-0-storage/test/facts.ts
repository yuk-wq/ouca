// テスト用の事実の作り方。判定に使うすべての項目を持つ。
import type { Fact } from '../src/judge';

export const FILES = { Code: true, admin: true, index: true };
export type SaveOpt = {
  rows?: number;
  matched?: number;
  files?: Record<string, boolean>;
  error?: string;
  reread?: Record<string, boolean>;
};

export const save = (col: string, o: SaveOpt = {}): Fact[] => {
  const rows = o.rows ?? 100;
  return [
    { item: 'rows', target: col, value: rows },
    { item: 'writeError', target: col, value: o.error ?? '' },
    { item: 'matchedCells', target: col, value: o.matched ?? rows },
    ...Object.entries(o.files ?? FILES).map(([name, v]): Fact => ({
      item: 'fileRestored',
      target: col,
      name,
      value: v,
    })),
    ...Object.entries(o.reread ?? FILES).map(([name, v]): Fact => ({
      item: 'rereadRestored',
      target: col,
      name,
      value: v,
    })),
  ];
};

export type CacheTarget = 'bundle' | 'bundleLarge' | 'threeByte' | 'emoji';
export type CacheOpt = {
  putError?: Partial<Record<CacheTarget, string>>;
  restored?: Partial<Record<CacheTarget, boolean>>;
  sheetTouched?: Partial<Record<'bundle' | 'bundleLarge', boolean>>;
};
export const cache = (o: CacheOpt = {}): Fact[] => [
  ...(['bundle', 'bundleLarge', 'threeByte', 'emoji'] as const).flatMap((t): Fact[] => [
    { item: 'cachePutError', target: t, value: o.putError?.[t] ?? '' },
    { item: 'cacheRestored', target: t, value: o.restored?.[t] ?? true },
  ]),
  ...(['bundle', 'bundleLarge'] as const).map((t): Fact => ({
    item: 'cacheSheetTouched',
    target: t,
    value: o.sheetTouched?.[t] ?? false,
  })),
];

export type RunOpt = {
  readFrom?: string;
  evalError?: string;
  evaluated?: boolean;
  totalMs?: number | string;
};
/** target の回ごとの時間。mod で、回ごとに事実を変える。 */
export const times = (
  target: string,
  ms: number[],
  mod: (run: number) => RunOpt = () => ({}),
): Fact[] =>
  ms.flatMap((value, run): Fact[] => {
    const o = mod(run);
    return [
      { item: 'totalMs', target, run, value: o.totalMs ?? value },
      {
        item: 'readFrom',
        target,
        run,
        value: o.readFrom ?? (target.startsWith('cache') ? 'cache' : 'sheet'),
      },
      { item: 'evalError', target, run, value: o.evalError ?? '' },
      { item: 'evaluated', target, run, value: o.evaluated ?? true },
    ];
  });
export const five = (max: number): number[] => [1, 2, 3, 4, max];

export const without = (facts: Fact[], pred: (f: Fact) => boolean): Fact[] =>
  facts.filter((f) => !pred(f));

/** 判定に使うすべての項目を持つ、すべて期待どおりの事実。 */
export const allOk = (): Fact[] => [
  ...save('A'),
  ...save('B'),
  ...save('C'),
  ...save('D'),
  { item: 'preWriteFormat', target: 'B', value: 'General' },
  { item: 'preWriteFormat', target: 'D', value: 'General' },
  ...cache(),
  ...times('cache', five(10)),
  ...times('sheet', five(10)),
  ...times('cacheLarge', five(10)),
  ...times('sheetLarge', five(10)),
];
