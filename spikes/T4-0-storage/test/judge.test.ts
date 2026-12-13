// DESIGN.md §5 の判定の表のテスト。判定の種類と根拠の数値を確認する（設計への影響の文は見ない）。
import { describe, expect, it } from 'vitest';
import { factsFromLogRows } from '../src/log';
import { judge, type Fact, type Judgment, type JudgeCheck } from '../src/judge';
import { allOk, cache, FILES, five, save, times, without, type CacheOpt } from './facts';

const pick = (js: Judgment[], c: JudgeCheck): Judgment => js.find((j) => j.check === c)!;
const E = 'Exception';

describe('すべて期待どおりの事実', () => {
  it('判定は、一致する、置けて読める、速い、記録だけ', () => {
    const js = judge(allOk());
    expect(js.map((j) => [j.check, j.verdict])).toEqual([
      ['V1', 'match'],
      ['V1b', 'match'],
      ['V1c', 'match'],
      ['V2', 'cache-ok'],
      ['V2b', 'cache-ok'],
      ['V3cache', 'fast'],
      ['V3sheet', 'fast'],
      ['V3b', 'recorded'],
    ]);
  });
});

describe('同じ事実が2回あるとき', () => {
  it('後のものを使う（押し直した項目）', () => {
    expect(pick(judge([...save('A', { matched: 3 }), ...allOk()]), 'V1').verdict).toBe('match');
    expect(pick(judge([...allOk(), ...save('A', { matched: 3 })]), 'V1').verdict).toBe('mismatch');
  });
  it('時間も、同じ回の後のものを使う', () => {
    const f = [...times('sheet', five(5000)), ...times('sheet', five(100))];
    const base = without(allOk(), (x) => x.target === 'sheet');
    expect(pick(judge([...base, ...f]), 'V3sheet').verdict).toBe('fast');
  });
});

describe('V1 書式なしテキストと |（A 列、C 列）', () => {
  it('A 列は書けて、C 列だけ書く処理が例外なら「大きいだけ書けない」', () => {
    const f = [...allOk(), ...save('C', { error: E, matched: 0 })];
    expect(pick(judge(f), 'V1').verdict).toBe('large-only-cannot-write');
  });
  it('「大きいだけ書けない」は、一致しないより先', () => {
    const f = [
      ...allOk(),
      ...save('C', { error: E }),
      ...save('A', { matched: 1 }),
      ...save('A', { matched: 1, error: '' }),
    ];
    expect(pick(judge(f), 'V1').verdict).toBe('large-only-cannot-write');
  });
  it('A 列も書けなければ「書けない」', () => {
    const f = [...allOk(), ...save('A', { error: E }), ...save('C', { error: E })];
    expect(pick(judge(f), 'V1').verdict).toBe('cannot-write');
  });
  it('A 列だけ書けなければ「書けない」', () => {
    expect(pick(judge([...allOk(), ...save('A', { error: E })]), 'V1').verdict).toBe(
      'cannot-write',
    );
  });
  it('C 列の書く処理の例外が見えても、A 列の事実がなければ「書けない」（大きいだけとは言えない）', () => {
    expect(pick(judge(save('C', { error: E })), 'V1').verdict).toBe('cannot-write');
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
  it('別の実行での読み直しで戻らないファイルがあれば「一致しない」', () => {
    const f = [...allOk(), ...save('C', { reread: { ...FILES, index: false } })];
    expect(pick(judge(f), 'V1').verdict).toBe('mismatch');
  });
  it('別の実行での読み直しの事実がなければ「未確定」。足りない事実と、押し直す項目 3a', () => {
    const j = pick(
      judge(
        without(
          allOk(),
          (x) => x.item === 'rereadRestored' && x.target === 'A' && x.name === 'Code',
        ),
      ),
      'V1',
    );
    expect(j.verdict).toBe('unsettled');
    expect(j.missing).toEqual(['rereadRestored:A:Code']);
    expect(j.redo).toEqual(['3a']);
  });
  it('C 列の事実がなければ「未確定」。足りない事実と、押し直す項目 2a と 3b', () => {
    const j = pick(judge(without(allOk(), (x) => x.target === 'C')), 'V1');
    expect(j.verdict).toBe('unsettled');
    expect(j.missing).toEqual(
      expect.arrayContaining([
        'rows:C',
        'matchedCells:C',
        'writeError:C',
        'fileRestored:C:Code',
        'rereadRestored:C:index',
      ]),
    );
    expect(j.redo).toEqual(['2a', '3b']);
  });
  it('列と押し直す項目の対応は、A 列 1a、B 列 1b、C 列 2a、D 列 2b', () => {
    for (const [col, redo, check] of [
      ['A', '1a', 'V1'],
      ['B', '1b', 'V1b'],
      ['C', '2a', 'V1'],
      ['D', '2b', 'V1b'],
    ] as const) {
      const j = pick(judge(without(allOk(), (x) => x.item === 'rows' && x.target === col)), check);
      expect(j.redo).toEqual([redo]);
    }
  });
  it('別の実行での読み直しを押し直す項目は、A、B 列が 3a、C、D 列が 3b', () => {
    for (const [col, redo, check] of [
      ['A', '3a', 'V1'],
      ['B', '3a', 'V1b'],
      ['C', '3b', 'V1'],
      ['D', '3b', 'V1b'],
    ] as const) {
      const f = without(
        allOk(),
        (x) => x.item === 'rereadRestored' && x.target === col && x.name === 'Code',
      );
      expect(pick(judge(f), check).redo).toEqual([redo]);
    }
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
  it('値が真偽の値でなければ、足りない事実として扱う', () => {
    const f = [
      ...allOk(),
      { item: 'fileRestored', target: 'A', name: 'Code', value: 'yes' } as Fact,
    ];
    expect(pick(judge(f), 'V1').missing).toEqual(['fileRestored:A:Code']);
  });
  it('一方の列の不一致が見えていれば、他方が未測定でも「一致しない」', () => {
    expect(pick(judge(save('A', { matched: 5 })), 'V1').verdict).toBe('mismatch');
  });
  it('事実が空なら「未確定」', () => {
    expect(pick(judge([]), 'V1').verdict).toBe('unsettled');
  });
});

describe('V1b | だけ（B 列、D 列）', () => {
  it('D 列が一致しなければ「一致しない」', () => {
    const j = pick(judge([...allOk(), ...save('D', { matched: 99 })]), 'V1b');
    expect(j.verdict).toBe('mismatch');
    expect(j.evidence['mismatchedCells.D']).toBe(1);
  });
  it('B 列のファイルが戻らなければ「一致しない」', () => {
    expect(
      pick(judge([...allOk(), ...save('B', { files: { ...FILES, Code: false } })]), 'V1b').verdict,
    ).toBe('mismatch');
  });
  it('別の実行での読み直しで戻らなければ「一致しない」', () => {
    expect(
      pick(judge([...allOk(), ...save('D', { reread: { ...FILES, admin: false } })]), 'V1b')
        .verdict,
    ).toBe('mismatch');
  });
  it('書く処理の例外は「書けない」。一致しないより先', () => {
    const f = [...allOk(), ...save('B', { error: E, matched: 0 }), ...save('D', { matched: 1 })];
    expect(pick(judge(f), 'V1b').verdict).toBe('cannot-write');
  });
  it('D 列だけ書けなくても「書けない」（大きいだけの区別は V1b にない）', () => {
    expect(pick(judge([...allOk(), ...save('D', { error: E })]), 'V1b').verdict).toBe(
      'cannot-write',
    );
  });
  it('事実がなければ「未確定」', () => {
    const j = pick(judge(without(allOk(), (x) => x.target === 'B')), 'V1b');
    expect(j.verdict).toBe('unsettled');
    expect(j.missing).toContain('rows:B');
  });
  it('V1 の結果と独立している', () => {
    const js = judge([...allOk(), ...save('A', { matched: 1 })]);
    expect(pick(js, 'V1').verdict).toBe('mismatch');
    expect(pick(js, 'V1b').verdict).toBe('match');
    const js2 = judge([...allOk(), ...save('B', { error: E })]);
    expect(pick(js2, 'V1').verdict).toBe('match');
    expect(pick(js2, 'V1b').verdict).toBe('cannot-write');
  });
});

describe('V2 キャッシュ（見込み）', () => {
  const v2 = (o: CacheOpt): Judgment =>
    pick(judge([...without(allOk(), (x) => x.item.startsWith('cache')), ...cache(o)]), 'V2');

  it('3つとも置けて、シートに触れず元に戻れば「置けて読める」', () => {
    expect(v2({}).verdict).toBe('cache-ok');
  });
  it('3つとも置く処理が例外なら「期限で例外」', () => {
    const j = v2({
      putError: { bundle: E, threeByte: E, emoji: E },
      restored: { bundle: false, threeByte: false, emoji: false },
    });
    expect(j.verdict).toBe('cache-expiry-error');
  });
  it('3つとも例外でも、大きいバンドルは関係しない', () => {
    const j = v2({ putError: { bundle: E, threeByte: E, emoji: E, bundleLarge: '' } });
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
  it('2つの値は置けて、見込みのバンドルを置く処理が例外なら「バンドルを置けない」', () => {
    expect(v2({ putError: { bundle: E }, restored: { bundle: false } }).verdict).toBe(
      'cache-bundle-put-fail',
    );
  });
  it('バンドルが元に戻らなければ「置けたのに読めない」', () => {
    expect(v2({ restored: { bundle: false } }).verdict).toBe('cache-put-unreadable');
  });
  it('元に戻っても、読む間にシートに触れたら「置けたのに読めない」', () => {
    expect(v2({ sheetTouched: { bundle: true } }).verdict).toBe('cache-put-unreadable');
  });
  it('大きいバンドルの失敗は V2 に混ざらない', () => {
    expect(
      v2({
        putError: { bundleLarge: E },
        restored: { bundleLarge: false },
        sheetTouched: { bundleLarge: true },
      }).verdict,
    ).toBe('cache-ok');
  });
  it('事実が欠ければ「未確定」。足りない事実と、押し直す項目 3c', () => {
    const j = pick(
      judge(
        without(
          allOk(),
          (x) => x.target === 'emoji' || (x.item === 'cacheSheetTouched' && x.target === 'bundle'),
        ),
      ),
      'V2',
    );
    expect(j.verdict).toBe('unsettled');
    expect(j.missing).toEqual(
      expect.arrayContaining([
        'cacheRestored:emoji',
        'cachePutError:emoji',
        'cacheSheetTouched:bundle',
      ]),
    );
    expect(j.redo).toEqual(['3c']);
  });
});

describe('V2b キャッシュ（大きい）', () => {
  const v2b = (o: CacheOpt): Judgment =>
    pick(judge([...without(allOk(), (x) => x.item.startsWith('cache')), ...cache(o)]), 'V2b');
  it('置けて、シートに触れず元に戻れば「置けて読める」', () => {
    expect(v2b({}).verdict).toBe('cache-ok');
  });
  it('置く処理が例外なら「置けない」', () => {
    expect(v2b({ putError: { bundleLarge: E }, restored: { bundleLarge: false } }).verdict).toBe(
      'cache-large-put-fail',
    );
  });
  it('元に戻らなければ「置けたのに読めない」', () => {
    expect(v2b({ restored: { bundleLarge: false } }).verdict).toBe('cache-put-unreadable');
  });
  it('シートに触れたら「置けたのに読めない」', () => {
    expect(v2b({ sheetTouched: { bundleLarge: true } }).verdict).toBe('cache-put-unreadable');
  });
  it('見込みのバンドルや値の失敗は混ざらない', () => {
    expect(v2b({ putError: { bundle: E, emoji: E }, restored: { bundle: false } }).verdict).toBe(
      'cache-ok',
    );
  });
  it('事実がなければ「未確定」', () => {
    const j = pick(judge(without(allOk(), (x) => x.target === 'bundleLarge')), 'V2b');
    expect(j.verdict).toBe('unsettled');
    expect(j.missing).toContain('cacheRestored:bundleLarge');
    expect(j.redo).toEqual(['3c']);
  });
});

describe('V3 読む時間（見込み）', () => {
  const withTimes = (...t: Fact[][]): Fact[] => [
    ...without(
      allOk(),
      (x) =>
        x.item === 'totalMs' ||
        x.item === 'readFrom' ||
        x.item === 'evalError' ||
        x.item === 'evaluated',
    ),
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
  it('平均でなく最大で判定する。6回あれば全部の最大', () => {
    expect(pick(judge(withTimes(times('cache', [1, 1, 1, 1, 300]))), 'V3cache').verdict).toBe(
      'slow',
    );
    expect(pick(judge(withTimes(times('cache', [1, 1, 1, 1, 1, 300]))), 'V3cache').verdict).toBe(
      'slow',
    );
  });
  it('シートから 2,000 ms ちょうどは「速い」、超えれば「遅い」', () => {
    expect(pick(judge(withTimes(times('sheet', five(2000)))), 'V3sheet').verdict).toBe('fast');
    expect(pick(judge(withTimes(times('sheet', five(2001)))), 'V3sheet').verdict).toBe('slow');
  });
  it('5回に満たなければ「未確定」。足りない事実と回数', () => {
    const j = pick(judge(withTimes(times('cache', [1, 2, 3, 4]))), 'V3cache');
    expect(j.verdict).toBe('unsettled');
    expect(j.missing).toContain('totalMs:cache');
    expect(j.evidence.runs).toBe(4);
    const k = pick(judge(withTimes(times('sheet', [1, 2, 3, 4]))), 'V3sheet');
    expect(k.verdict).toBe('unsettled');
    expect(k.missing).toContain('totalMs:sheet');
  });
  it('時間が有限の数でない回は、数えず「足りない事実」とする', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, 'abc']) {
      const j = pick(
        judge(withTimes(times('cache', five(10), (run) => (run === 0 ? { totalMs: bad } : {})))),
        'V3cache',
      );
      expect(j.verdict).toBe('unsettled');
      expect(j.missing).toContain('totalMs:cache');
      expect(j.evidence.runs).toBe(4);
    }
  });
  it('時間がなければ「未確定」。押し直す項目は、キャッシュは 3c と 4a、シートは 4a', () => {
    const js = judge(withTimes());
    expect(pick(js, 'V3cache').verdict).toBe('unsettled');
    expect(pick(js, 'V3cache').redo).toEqual(['3c', '4a']);
    expect(pick(js, 'V3sheet').verdict).toBe('unsettled');
    expect(pick(js, 'V3sheet').redo).toEqual(['4a']);
  });
  it('キャッシュから測った回で、シートに触れた回があれば、時間が速くても遅くても「未確定」', () => {
    for (const max of [10, 9999]) {
      const f = withTimes(
        times('cache', five(max), (run) => (run === 2 ? { readFrom: 'sheet' } : {})),
      );
      const j = pick(judge(f), 'V3cache');
      expect(j.verdict).toBe('unsettled');
      expect(j.evidence.sheetTouchedRuns).toBe(1);
    }
  });
  it('キャッシュから測った回で、評価が例外になった回があれば「未確定」', () => {
    const f = withTimes(
      times('cache', five(10), (run) => (run === 1 ? { evalError: 'SyntaxError' } : {})),
    );
    const j = pick(judge(f), 'V3cache');
    expect(j.verdict).toBe('unsettled');
    expect(j.evidence.evalErrorRuns).toBe(1);
  });
  it('キャッシュから測った回で、評価しなかった回があれば「未確定」', () => {
    const f = withTimes(times('cache', five(10), (run) => (run === 4 ? { evaluated: false } : {})));
    const j = pick(judge(f), 'V3cache');
    expect(j.verdict).toBe('unsettled');
    expect(j.evidence.notEvaluatedRuns).toBe(1);
  });
  it('回ごとの事実（readFrom、evalError、evaluated）がなければ「未確定」', () => {
    for (const item of ['readFrom', 'evalError', 'evaluated']) {
      const f = without(withTimes(times('cache', five(10))), (x) => x.item === item && x.run === 3);
      const j = pick(judge(f), 'V3cache');
      expect(j.verdict).toBe('unsettled');
      expect(j.missing).toContain(`${item}:cache`);
    }
  });
  it('シートから測った回で、シートに触れなかった回があれば「未確定」', () => {
    const f = withTimes(
      times('sheet', five(100), (run) => (run === 0 ? { readFrom: 'cache' } : {})),
    );
    const j = pick(judge(f), 'V3sheet');
    expect(j.verdict).toBe('unsettled');
    expect(j.evidence.cacheHitRuns).toBe(1);
  });
  it('シートから測った回で、評価が例外になった回、評価しなかった回があれば「未確定」', () => {
    expect(
      pick(
        judge(withTimes(times('sheet', five(100), (r) => (r === 0 ? { evalError: 'Error' } : {})))),
        'V3sheet',
      ).verdict,
    ).toBe('unsettled');
    expect(
      pick(
        judge(withTimes(times('sheet', five(100), (r) => (r === 0 ? { evaluated: false } : {})))),
        'V3sheet',
      ).verdict,
    ).toBe('unsettled');
  });
  it('旧い事実 cacheComplete があっても、判定に使わない', () => {
    const f = [
      ...withTimes(times('cache', five(10))),
      ...[0, 1, 2, 3, 4].map((run): Fact => ({
        item: 'cacheComplete' as never,
        target: 'cache',
        run,
        value: false,
      })),
    ];
    expect(pick(judge(f), 'V3cache').verdict).toBe('fast');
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
    const f = [
      ...without(allOk(), (x) => x.target.endsWith('Large') && x.item === 'totalMs'),
      ...times('cacheLarge', five(700)),
      ...times('sheetLarge', five(5000)),
    ];
    const j = pick(judge(f), 'V3b');
    expect(j.verdict).toBe('recorded');
    expect(j.evidence['maxMs.cacheLarge']).toBe(700);
    expect(j.evidence['maxMs.sheetLarge']).toBe(5000);
  });
  it('シートに触れた回の数と、評価が例外になった回の数を根拠に持つ', () => {
    const f = [
      ...without(allOk(), (x) => x.target.endsWith('Large')),
      ...times('cacheLarge', five(10), (r) => (r < 2 ? { readFrom: 'sheet' } : {})),
      ...times('sheetLarge', five(10), (r) => (r === 0 ? { evalError: 'Error' } : {})),
    ];
    const j = pick(judge(f), 'V3b');
    expect(j.verdict).toBe('recorded');
    expect(j.evidence['sheetTouchedRuns.cacheLarge']).toBe(2);
    expect(j.evidence['sheetTouchedRuns.sheetLarge']).toBe(5);
    expect(j.evidence['evalErrorRuns.cacheLarge']).toBe(0);
    expect(j.evidence['evalErrorRuns.sheetLarge']).toBe(1);
  });
  it('時間がなければ「未確定」。押し直す項目は 3c と 4b', () => {
    const j = pick(
      judge(without(allOk(), (x) => x.target.endsWith('Large') && x.item === 'totalMs')),
      'V3b',
    );
    expect(j.verdict).toBe('unsettled');
    expect(j.redo).toEqual(['3c', '4b']);
  });
});

describe('judge の形', () => {
  it('8つの判定を、確認ごとに1つずつ返す', () => {
    expect(judge([]).map((j) => j.check)).toEqual([
      'V1',
      'V1b',
      'V1c',
      'V2',
      'V2b',
      'V3cache',
      'V3sheet',
      'V3b',
    ]);
  });
});

describe('V3 の未確定では、合計の最大を根拠に出さない', () => {
  const only = (target: 'cache' | 'sheet', facts: Fact[]): Fact[] => [
    ...without(allOk(), (x) => x.target === target && x.item !== 'rows'),
    ...facts,
  ];
  const cases: [string, 'cache' | 'sheet', Fact[]][] = [
    [
      'シートに触れた回がある',
      'cache',
      times('cache', five(10), (r) => (r === 0 ? { readFrom: 'sheet' } : {})),
    ],
    [
      '評価が例外になった回がある',
      'cache',
      times('cache', five(10), (r) => (r === 1 ? { evalError: 'Error' } : {})),
    ],
    [
      '評価しなかった回がある',
      'cache',
      times('cache', five(10), (r) => (r === 2 ? { evaluated: false } : {})),
    ],
    [
      'シートに触れなかった回がある',
      'sheet',
      times('sheet', five(10), (r) => (r === 0 ? { readFrom: 'cache' } : {})),
    ],
    [
      '評価が例外になった回がある',
      'sheet',
      times('sheet', five(10), (r) => (r === 1 ? { evalError: 'Error' } : {})),
    ],
    [
      '評価しなかった回がある',
      'sheet',
      times('sheet', five(10), (r) => (r === 2 ? { evaluated: false } : {})),
    ],
  ];
  for (const [label, target, facts] of cases) {
    const check = target === 'cache' ? 'V3cache' : 'V3sheet';
    it(`${check}: 回が5回あっても、${label}と未確定で、maxMs を出さない`, () => {
      const j = pick(judge(only(target, facts)), check);
      expect(j.verdict).toBe('unsettled');
      expect(Object.keys(j.evidence)).not.toContain('maxMs');
    });
  }
  it('回が5回に満たなくて未確定のときも、maxMs を出さない', () => {
    const f = only('cache', times('cache', [1, 2, 3]));
    const j = pick(judge(f), 'V3cache');
    expect(j.verdict).toBe('unsettled');
    expect(Object.keys(j.evidence)).not.toContain('maxMs');
  });
  it('確定のときは maxMs を出す（上の確かめが、いつも出さないだけで通らないように）', () => {
    expect(pick(judge(allOk()), 'V3cache').evidence.maxMs).toBe(10);
    expect(pick(judge(allOk()), 'V3sheet').evidence.maxMs).toBe(10);
  });
});

describe('V3b の根拠に、評価しなかった回の数がある', () => {
  it('cacheLarge と sheetLarge ごとに notEvaluatedRuns を持つ', () => {
    const f = [
      ...without(allOk(), (x) => x.target.endsWith('Large')),
      ...times('cacheLarge', five(10), (r) => (r < 2 ? { evaluated: false } : {})),
      ...times('sheetLarge', five(10), (r) => (r === 0 ? { evaluated: false } : {})),
    ];
    const j = pick(judge(f), 'V3b');
    expect(j.evidence['notEvaluatedRuns.cacheLarge']).toBe(2);
    expect(j.evidence['notEvaluatedRuns.sheetLarge']).toBe(1);
  });
  it('すべて評価していれば 0', () => {
    const j = pick(judge(allOk()), 'V3b');
    expect(j.evidence['notEvaluatedRuns.cacheLarge']).toBe(0);
    expect(j.evidence['notEvaluatedRuns.sheetLarge']).toBe(0);
  });
});

describe('V1b 書く前の書式に書式なしテキストがあれば未確定（DESIGN.md §5）', () => {
  // preWriteFormat は、ログの行から事実を取り出す関数を通して渡す（本物の流れと同じ）
  const preWrite = (target: string, value: string): Fact[] =>
    factsFromLogRows([['', 'preWriteFormat', target, '', '', value]]);
  const withPre = (target: string, value: string): Fact[] => [
    ...allOk(),
    ...preWrite(target, value),
  ];

  for (const col of ['B', 'D']) {
    it(`${col} 列の preWriteFormat が @ なら、ほかが一致でも未確定。押し直す項目は ${col === 'B' ? '1b' : '2b'}`, () => {
      const j = pick(judge(withPre(col, '@')), 'V1b');
      expect(j.verdict).toBe('unsettled');
      expect(j.redo).toEqual([col === 'B' ? '1b' : '2b']);
    });
  }
  for (const col of ['B', 'D']) {
    it(`${col} 列の preWriteFormat が mixed（@ が入っているか見分けられない）でも未確定`, () => {
      const j = pick(judge(withPre(col, 'mixed')), 'V1b');
      expect(j.verdict).toBe('unsettled');
      expect(j.redo).toEqual([col === 'B' ? '1b' : '2b']);
    });
    it(`${col} 列の preWriteFormat が欠ければ未確定。押し直す項目は ${col === 'B' ? '1b' : '2b'}`, () => {
      const j = pick(
        judge(without(allOk(), (x) => x.item === 'preWriteFormat' && x.target === col)),
        'V1b',
      );
      expect(j.verdict).toBe('unsettled');
      expect(j.missing).toContain(`preWriteFormat:${col}`);
      expect(j.redo).toEqual([col === 'B' ? '1b' : '2b']);
    });
  }
  it('書式が @ でなければ（General など）、一致のまま', () => {
    expect(pick(judge([...withPre('B', 'General'), ...preWrite('D', '0.00')]), 'V1b').verdict).toBe(
      'match',
    );
  });
  it('書式の未確定は、書けない、一致しないより先に当てはまる（表の上の行から順に）', () => {
    const bad = [
      ...without(allOk(), (x) => x.target === 'B' && x.item !== 'preWriteFormat'),
      ...save('B', { error: E }),
    ];
    expect(pick(judge([...bad, ...preWrite('B', '@')]), 'V1b').verdict).toBe('unsettled');
    expect(pick(judge(bad), 'V1b').verdict).toBe('cannot-write');
  });
});

describe('IMPACT の押し直しの文が、redo と同じ項目を指す', () => {
  const ITEM_TOKEN = /(?<![\w§.])([1-5][abc]?)(?![\w.])/g;
  it('V3cache の未確定: 文が指す項目の集まりは、redo の項目の集まりと同じ', () => {
    const f = [
      ...without(allOk(), (x) => x.target === 'cache'),
      ...times('cache', five(10), (r) => (r === 0 ? { readFrom: 'sheet' } : {})),
    ];
    const j = pick(judge(f), 'V3cache');
    expect(j.verdict).toBe('unsettled');
    const mentioned = [...new Set([...j.impact.matchAll(ITEM_TOKEN)].map((m) => m[1]!))].sort();
    expect(mentioned).toEqual([...j.redo].sort());
  });
  it('V1c の未確定で 3a だけが欠けたとき: 文が指す項目は、どれも redo にある', () => {
    const f = without(allOk(), (x) => x.item === 'wideRereadMatched');
    const j = pick(judge(f), 'V1c');
    expect(j.verdict).toBe('unsettled');
    expect(j.redo).toEqual(['3a']);
    const mentioned = [...new Set([...j.impact.matchAll(ITEM_TOKEN)].map((m) => m[1]!))];
    expect(mentioned.filter((m) => !j.redo.includes(m))).toEqual([]);
  });
});

describe('書いた後に時間で止まった列は、止まる前の読み直しの事実を使わない（DESIGN.md §4）', () => {
  const stop = (item: string): Fact => ({
    item: 'stoppedAt',
    target: item,
    name: 'reread',
    value: 'time',
  });
  const writeOnly = (col: string): Fact[] =>
    save(col).filter((f) => f.item === 'rows' || f.item === 'writeError');
  for (const [col, item] of [
    ['A', '1a'],
    ['C', '2a'],
  ] as const) {
    it(`${item} を最後まで済ませた後、もう一度押して書いた後に止まれば、V1 は未確定で押し直す項目は ${item}`, () => {
      const j = pick(judge([...allOk(), ...writeOnly(col), stop(item)]), 'V1');
      expect(j.verdict).toBe('unsettled');
      expect(j.redo).toEqual([item]);
      expect(j.missing).toContain(`matchedCells:${col}`);
    });
    it(`${item} を止まらずにもう一度済ませれば、V1 は一致するに戻る`, () => {
      const f = [...allOk(), ...writeOnly(col), stop(item), ...save(col)];
      expect(pick(judge(f), 'V1').verdict).toBe('match');
    });
  }
  it('B 列で止まれば V1b が未確定で、押し直す項目は 1b。V1 は変わらない', () => {
    const js = judge([...allOk(), ...writeOnly('B'), stop('1b')]);
    expect(pick(js, 'V1b').verdict).toBe('unsettled');
    expect(pick(js, 'V1b').redo).toEqual(['1b']);
    expect(pick(js, 'V1').verdict).toBe('match');
  });
  it('止まる前の matchedCells が一致しなくても、止まった後は「一致しない」にしない', () => {
    const f = [...allOk(), ...save('A', { matched: 3 }), ...writeOnly('A'), stop('1a')];
    expect(pick(judge(f), 'V1').verdict).toBe('unsettled');
  });
  it('止まる前の fileRestored が false でも、止まった後は「一致しない」にせず未確定', () => {
    const f = [
      ...allOk(),
      ...save('A', { files: { Code: false, admin: true, index: true } }),
      ...writeOnly('A'),
      stop('1a'),
    ];
    const j = pick(judge(f), 'V1');
    expect(j.verdict).toBe('unsettled');
    expect(j.redo).toEqual(['1a']);
    expect(Object.keys(j.evidence)).not.toContain('fileNotRestored.A.Code');
  });
  it('止まる前の matchedCells を、根拠（mismatchedCells）にも出さない', () => {
    const f = [...allOk(), ...save('A', { matched: 3 }), ...writeOnly('A'), stop('1a')];
    expect(Object.keys(pick(judge(f), 'V1').evidence)).not.toContain('mismatchedCells.A');
  });
});
