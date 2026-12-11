// DESIGN.md §5 の判定の表のテスト。判定の種類と根拠の数値を確認する（設計への影響の文は見ない）。
import { describe, expect, it } from 'vitest';
import { judge, type Fact, type Judgment, type JudgeCheck } from '../src/judge';

const pick = (js: Judgment[], c: JudgeCheck): Judgment => js.find((j) => j.check === c)!;

const FILES = { Code: true, admin: true, index: true };
type SaveOpt = { rows?: number; matched?: number; files?: Record<string, boolean>; error?: string };
const save = (col: string, o: SaveOpt = {}): Fact[] => {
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
  ];
};
type CacheTarget = 'bundle' | 'threeByte' | 'emoji';
type CacheOpt = {
  putError?: Partial<Record<CacheTarget, string>>;
  restored?: Partial<Record<CacheTarget, boolean>>;
};
const cache = (o: CacheOpt = {}): Fact[] =>
  (['bundle', 'threeByte', 'emoji'] as const).flatMap((t): Fact[] => [
    { item: 'cachePutError', target: t, value: o.putError?.[t] ?? '' },
    { item: 'cacheRestored', target: t, value: o.restored?.[t] ?? true },
  ]);
/** target の回ごとの時間。キャッシュから読む回は、cacheComplete も付ける。 */
const times = (target: string, ms: number[], complete = true): Fact[] =>
  ms.flatMap((value, run): Fact[] => [
    { item: 'totalMs', target, run, value },
    ...(target.startsWith('cache')
      ? [{ item: 'cacheComplete', target, run, value: complete } as Fact]
      : []),
  ]);
const five = (max: number): number[] => [1, 2, 3, 4, max];

const without = (facts: Fact[], pred: (f: Fact) => boolean): Fact[] =>
  facts.filter((f) => !pred(f));

const allOk = (): Fact[] => [
  ...save('A'),
  ...save('B'),
  ...save('C'),
  ...save('D'),
  ...cache(),
  ...times('cache', five(10)),
  ...times('sheet', five(10)),
];

describe('同じ事実が2回あるとき', () => {
  it('後のものを使う（押し直した項目）', () => {
    const f = [...save('A', { matched: 3 }), ...allOk()];
    expect(pick(judge(f), 'V1').verdict).toBe('match');
    const g = [...allOk(), ...save('A', { matched: 3 })];
    expect(pick(judge(g), 'V1').verdict).toBe('mismatch');
  });
  it('時間も、同じ回の後のものを使う', () => {
    const f = [...times('sheet', five(5000)), ...times('sheet', five(100))];
    expect(
      pick(judge([...without(allOk(), (x) => x.item === 'totalMs'), ...f]), 'V3sheet').verdict,
    ).toBe('fast');
  });
});

describe('V1 書式なしテキストと |（A 列、C 列）', () => {
  it('両方のすべてのセルが一致し、3つのファイルが戻れば「一致する」', () => {
    expect(pick(judge(allOk()), 'V1').verdict).toBe('match');
  });
  it('A 列のセルが1つ一致しなければ「一致しない」。一致しない数が根拠', () => {
    const j = pick(judge([...allOk(), ...save('A', { matched: 97 })]), 'V1');
    expect(j.verdict).toBe('mismatch');
    expect(j.evidence['mismatchedCells.A']).toBe(3);
  });
  it('C 列のファイルが戻らなければ「一致しない」', () => {
    const f = [...allOk(), ...save('C', { files: { ...FILES, admin: false } })];
    expect(pick(judge(f), 'V1').verdict).toBe('mismatch');
  });
  it('書く処理の例外は「書けない」。一致しないより先', () => {
    const f = [
      ...allOk(),
      ...save('C', { error: 'Exception', matched: 0 }),
      ...save('A', { matched: 1 }),
    ];
    expect(pick(judge(f), 'V1').verdict).toBe('cannot-write');
  });
  it('C 列の事実がなければ「未確定」で、足りない事実の名前を返す', () => {
    const j = pick(judge(without(allOk(), (x) => x.target === 'C')), 'V1');
    expect(j.verdict).toBe('unsettled');
    expect(j.missing).toEqual(
      expect.arrayContaining([
        'rows:C',
        'matchedCells:C',
        'fileRestored:C:Code',
        'fileRestored:C:admin',
        'fileRestored:C:index',
      ]),
    );
  });
  it('3つのファイルのうち1つでも欠ければ、その名前で「未確定」', () => {
    const j = pick(
      judge(
        without(
          allOk(),
          (x) => x.item === 'fileRestored' && x.target === 'A' && x.name === 'index',
        ),
      ),
      'V1',
    );
    expect(j.verdict).toBe('unsettled');
    expect(j.missing).toEqual(['fileRestored:A:index']);
  });
  it('一方の列の不一致が見えていれば、他方が未測定でも「一致しない」', () => {
    expect(pick(judge(save('A', { matched: 5 })), 'V1').verdict).toBe('mismatch');
  });
  it('元に戻らないファイルが見えていれば、ほかのファイルが欠けても「一致しない」', () => {
    const f = [...save('A', { files: { Code: false } }), ...save('C')];
    expect(pick(judge(f), 'V1').verdict).toBe('mismatch');
  });
  it('書けないが見えていれば、ほかが欠けても「書けない」', () => {
    expect(pick(judge(save('C', { error: 'Exception' })), 'V1').verdict).toBe('cannot-write');
  });
  it('事実が空なら「未確定」', () => {
    expect(pick(judge([]), 'V1').verdict).toBe('unsettled');
  });
});

describe('V1b | だけ（B 列、D 列）', () => {
  it('一致すれば「一致する」', () => {
    expect(pick(judge(allOk()), 'V1b').verdict).toBe('match');
  });
  it('D 列が一致しなければ「一致しない」', () => {
    const j = pick(judge([...allOk(), ...save('D', { matched: 99 })]), 'V1b');
    expect(j.verdict).toBe('mismatch');
    expect(j.evidence['mismatchedCells.D']).toBe(1);
  });
  it('B 列のファイルが戻らなければ「一致しない」', () => {
    const f = [...allOk(), ...save('B', { files: { ...FILES, Code: false } })];
    expect(pick(judge(f), 'V1b').verdict).toBe('mismatch');
  });
  it('書く処理の例外は「書けない」。一致しないより先', () => {
    const f = [
      ...allOk(),
      ...save('B', { error: 'Exception', matched: 0 }),
      ...save('D', { matched: 1 }),
    ];
    expect(pick(judge(f), 'V1b').verdict).toBe('cannot-write');
  });
  it('事実がなければ「未確定」', () => {
    const j = pick(judge(without(allOk(), (x) => x.target === 'B')), 'V1b');
    expect(j.verdict).toBe('unsettled');
    expect(j.missing).toContain('rows:B');
  });
  it('ファイルが欠ければ、その名前で「未確定」', () => {
    const j = pick(
      judge(
        without(
          allOk(),
          (x) => x.item === 'fileRestored' && x.target === 'D' && x.name === 'admin',
        ),
      ),
      'V1b',
    );
    expect(j.verdict).toBe('unsettled');
    expect(j.missing).toEqual(['fileRestored:D:admin']);
  });
  it('V1 の結果と独立している', () => {
    const js = judge([...allOk(), ...save('A', { matched: 1 })]);
    expect(pick(js, 'V1').verdict).toBe('mismatch');
    expect(pick(js, 'V1b').verdict).toBe('match');
    const js2 = judge([...allOk(), ...save('B', { error: 'Exception' })]);
    expect(pick(js2, 'V1').verdict).toBe('match');
    expect(pick(js2, 'V1b').verdict).toBe('cannot-write');
  });
});

describe('V2 キャッシュ', () => {
  const v2 = (o: CacheOpt, rest: Fact[] = []): Judgment =>
    pick(
      judge([
        ...without(allOk(), (x) => x.item.startsWith('cache') && x.item !== 'cacheComplete'),
        ...cache(o),
        ...rest,
      ]),
      'V2',
    );
  const E = 'Exception';

  it('3つとも置けて元に戻れば「置けて読める」', () => {
    expect(v2({}).verdict).toBe('cache-ok');
  });
  it('3つとも置く処理が例外なら「期限で例外」', () => {
    const j = v2({
      putError: { bundle: E, threeByte: E, emoji: E },
      restored: { bundle: false, threeByte: false, emoji: false },
    });
    expect(j.verdict).toBe('cache-expiry-error');
  });
  it('3バイトの値が元に戻らなければ「値が置けない」', () => {
    expect(v2({ restored: { threeByte: false } }).verdict).toBe('cache-value-fail');
  });
  it('3バイトの値を置く処理が例外なら「値が置けない」', () => {
    expect(v2({ putError: { threeByte: E }, restored: { threeByte: false } }).verdict).toBe(
      'cache-value-fail',
    );
  });
  it('絵文字の値だけの失敗も「値が置けない」', () => {
    expect(v2({ putError: { emoji: E }, restored: { emoji: false } }).verdict).toBe(
      'cache-value-fail',
    );
    expect(v2({ restored: { emoji: false } }).verdict).toBe('cache-value-fail');
  });
  it('値の失敗はバンドルの失敗より先', () => {
    const j = v2({ putError: { bundle: E, emoji: E }, restored: { bundle: false, emoji: false } });
    expect(j.verdict).toBe('cache-value-fail');
  });
  it('2つの値は置けて、バンドルを置く処理が例外なら「バンドルを置けない」', () => {
    expect(v2({ putError: { bundle: E }, restored: { bundle: false } }).verdict).toBe(
      'cache-bundle-put-fail',
    );
  });
  it('バンドルの置く処理は例外でなく、元に戻らなければ「置けたのに読めない」', () => {
    expect(v2({ restored: { bundle: false } }).verdict).toBe('cache-put-unreadable');
  });
  it('事実が欠ければ「未確定」で、足りない事実の名前を返す', () => {
    const f = without(allOk(), (x) => x.target === 'emoji');
    const j = pick(judge(f), 'V2');
    expect(j.verdict).toBe('unsettled');
    expect(j.missing).toEqual(
      expect.arrayContaining(['cacheRestored:emoji', 'cachePutError:emoji']),
    );
  });
});

describe('V3 読む時間（見込み）', () => {
  const withTimes = (...t: Fact[][]): Fact[] => [
    ...without(allOk(), (x) => x.item === 'totalMs' || x.item === 'cacheComplete'),
    ...t.flat(),
  ];

  it('キャッシュから 250 ms ちょうどは「速い」。根拠は最大と回数', () => {
    const j = pick(judge(withTimes(times('cache', five(250)))), 'V3cache');
    expect(j.verdict).toBe('fast');
    expect(j.evidence.maxMs).toBe(250);
    expect(j.evidence.runs).toBe(5);
  });
  it('キャッシュから 250 ms を超えれば「遅い」', () => {
    expect(pick(judge(withTimes(times('cache', five(251)))), 'V3cache').verdict).toBe('slow');
  });
  it('平均でなく最大で判定する', () => {
    expect(pick(judge(withTimes(times('cache', [1, 1, 1, 1, 300]))), 'V3cache').verdict).toBe(
      'slow',
    );
  });
  it('6回あれば、全部の最大で判定する', () => {
    expect(pick(judge(withTimes(times('cache', [1, 1, 1, 1, 1, 300]))), 'V3cache').verdict).toBe(
      'slow',
    );
  });
  it('シートから 2,000 ms ちょうどは「速い」、超えれば「遅い」', () => {
    expect(pick(judge(withTimes(times('sheet', five(2000)))), 'V3sheet').verdict).toBe('fast');
    expect(pick(judge(withTimes(times('sheet', five(2001)))), 'V3sheet').verdict).toBe('slow');
  });
  it('キャッシュからの回が5回に満たなければ「未確定」', () => {
    const j = pick(judge(withTimes(times('cache', [1, 2, 3, 4]))), 'V3cache');
    expect(j.verdict).toBe('unsettled');
    expect(j.missing).toContain('totalMs:cache');
    expect(j.evidence.runs).toBe(4);
  });
  it('シートからの回が5回に満たなければ「未確定」', () => {
    const j = pick(judge(withTimes(times('sheet', [1, 2, 3, 4]))), 'V3sheet');
    expect(j.verdict).toBe('unsettled');
    expect(j.missing).toContain('totalMs:sheet');
  });
  it('時間がなければ「未確定」', () => {
    expect(pick(judge(withTimes()), 'V3sheet').verdict).toBe('unsettled');
    expect(pick(judge(withTimes()), 'V3cache').verdict).toBe('unsettled');
  });
  it('キャッシュから読む回に、キャッシュに欠けがあった回があれば、時間が遅くても速くても「未確定」', () => {
    for (const max of [10, 9999]) {
      const f = withTimes(
        times('cache', five(max)).map((x) =>
          x.item === 'cacheComplete' && x.run === 2 ? { ...x, value: false } : x,
        ),
      );
      const j = pick(judge(f), 'V3cache');
      expect(j.verdict).toBe('unsettled');
      expect(j.missing).toContain('cacheComplete:cache');
    }
  });
  it('cacheComplete の事実がなければ「未確定」', () => {
    const f = withTimes(times('cache', five(10)).filter((x) => x.item !== 'cacheComplete'));
    const j = pick(judge(f), 'V3cache');
    expect(j.verdict).toBe('unsettled');
    expect(j.missing).toContain('cacheComplete:cache');
  });
  it('シートからの判定は cacheComplete を見ない', () => {
    const f = withTimes([
      ...times('sheet', five(100)),
      ...[0, 1, 2, 3, 4].map((run): Fact => ({
        item: 'cacheComplete',
        target: 'sheet',
        run,
        value: false,
      })),
    ]);
    expect(pick(judge(f), 'V3sheet').verdict).toBe('fast');
  });
  it('キャッシュとシートは独立に判定する', () => {
    const js = judge(withTimes(times('cache', five(900)), times('sheet', five(100))));
    expect(pick(js, 'V3cache').verdict).toBe('slow');
    expect(pick(js, 'V3sheet').verdict).toBe('fast');
  });
  it('大きいバンドルの時間は見込みの判定に混ざらない', () => {
    const js = judge(
      withTimes(
        times('cache', five(10)),
        times('sheet', five(10)),
        times('cacheLarge', five(9999)),
        times('sheetLarge', five(9999)),
      ),
    );
    expect(pick(js, 'V3cache').verdict).toBe('fast');
    expect(pick(js, 'V3sheet').verdict).toBe('fast');
  });
});

describe('V3b 読む時間（大きい）', () => {
  it('時間があれば判定せず「記録だけ」。最大を根拠に持つ', () => {
    const f = [...allOk(), ...times('cacheLarge', five(700)), ...times('sheetLarge', five(5000))];
    const j = pick(judge(f), 'V3b');
    expect(j.verdict).toBe('recorded');
    expect(j.evidence['maxMs.cacheLarge']).toBe(700);
    expect(j.evidence['maxMs.sheetLarge']).toBe(5000);
  });
  it('時間がなければ「未確定」', () => {
    expect(pick(judge(allOk()), 'V3b').verdict).toBe('unsettled');
  });
});

describe('judge の形', () => {
  it('6つの判定を、確認ごとに1つずつ返す', () => {
    expect(judge([]).map((j) => j.check)).toEqual(['V1', 'V1b', 'V2', 'V3cache', 'V3sheet', 'V3b']);
  });
});
