// main.ts（メニューの操作）を GAS のテストダブルの上で動かすテスト（DESIGN.md §2、§4、§5）。
// テストダブルは test/gas-fakes.ts。本物と違い得る点はそのファイルの先頭に書いてある。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseSlotHeader } from '../../../src/loader/codec';
import { makeVerifyBundle } from '../src/bundle';
import { FACT_ITEMS } from '../src/judge';
// @ts-expect-error .mjs には型がない
import { OUTER_NAMES } from '../build.mjs';
import * as main from '../src/main';
import {
  CODE_SOURCE,
  fact,
  hasFact,
  installClock,
  installGas,
  loggedFacts,
  summaryVerdicts,
  type CacheMode,
  type Clock,
  type Env,
} from './gas-fakes';

const TAB1 = '_T4-0検証1';
const TAB2 = '_T4-0検証2';
const SLOW = 120_000;

let env: Env;
let clock: Clock;

function setup(cacheMode: CacheMode = 'normal'): void {
  env = installGas({ cacheMode });
  clock = installClock();
}

beforeEach(() => setup());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const saveAll = () => {
  main.t40SaveExpectedA();
  main.t40SaveExpectedB();
  main.t40SaveWide();
  main.t40SaveLargeC();
  main.t40SaveLargeD();
};
const allSteps = () => {
  saveAll();
  main.t40RereadExpected();
  main.t40RereadLarge();
  main.t40Cache();
  main.t40TimeExpected();
  main.t40TimeLarge();
  main.t40Summary();
};
/** 列に書かれた（空でない）セルの数と、最長のセルの字数。 */
const columnStats = (tab: string, column: number) => {
  const t = env.tab(tab);
  let rows = 0;
  let max = 0;
  for (let r = 1; r <= t.getMaxRows(); r++) {
    const v = t.peek(r, column);
    if (typeof v === 'string' && v !== '') {
      rows++;
      max = Math.max(max, v.length);
    }
  }
  return { rows, max };
};
const headerId = (tab: string): string => parseSlotHeader(env.tab(tab).peek(1, 1))!.id;

/** new Function に渡された、読む時間の評価の本文（末尾が //<時刻>-<kind>-<回>）を記録する。 */
function recordEvaluations(): string[] {
  const seen: string[] = [];
  vi.stubGlobal(
    'Function',
    new Proxy(Function, {
      construct(target, args, newTarget) {
        const body = args[args.length - 1];
        if (typeof body === 'string' && /\/\/\d+-(cache|sheet)-\d+$/.test(body)) seen.push(body);
        return Reflect.construct(target, args, newTarget);
      },
    }),
  );
  return seen;
}

describe('すべての項目を順に押す', () => {
  it(
    '8つの判定が期待どおり（一致する、置けて読める、速いなど）',
    () => {
      allSteps();
      expect(summaryVerdicts(env)).toEqual({
        V1: 'match',
        V1b: 'match',
        V1c: 'match',
        V2: 'cache-ok',
        V2b: 'cache-ok',
        V3cache: 'fast',
        V3sheet: 'fast',
        V3b: 'recorded',
      });
    },
    SLOW,
  );

  it(
    '判定に使う事実の項目は、押した後のログにすべてある（main が書く名前と FACT_ITEMS が対応する）',
    () => {
      allSteps();
      const logged = new Set(loggedFacts(env).map((f) => f.item));
      // stoppedAt は止まったときだけ書く
      for (const item of FACT_ITEMS.filter((i) => i !== 'stoppedAt'))
        expect(logged.has(item), item).toBe(true);
    },
    SLOW,
  );

  for (const mode of ['vanish', 'keepLastPut'] as const) {
    it(
      `壊れたキャッシュ（${mode}）では V2 が「置けて読める」にならず、V3cache は未確定になる`,
      () => {
        setup(mode);
        allSteps();
        const v = summaryVerdicts(env);
        expect(v.V2).not.toBe('cache-ok');
        expect(v.V3cache).toBe('unsettled');
      },
      SLOW,
    );
  }
});

describe('3a、3b 別の実行での読み直し', () => {
  it(
    '見込み（A、B 列）の読み直しはキャッシュを使わない（キャッシュは正しく、シートが壊れていれば戻らない）',
    () => {
      saveAll();
      main.t40Cache();
      env.tab(TAB1).poke(2, 1, '|corrupted');
      main.t40RereadExpected();
      expect(fact(env, 'rereadRestored', 'A', { name: 'Code' })).toBe(false);
      expect(fact(env, 'rereadRestored', 'B', { name: 'Code' })).toBe(true);
      main.t40Summary();
      expect(summaryVerdicts(env).V1).toBe('mismatch');
    },
    SLOW,
  );

  it(
    '3a は見込み（A、B 列）だけを読み、大きい（C、D 列）のタブを読まない。3b も逆',
    () => {
      saveAll();
      const large = env.tab(TAB2);
      const expected = env.tab(TAB1);
      let before = large.readCalls;
      main.t40RereadExpected();
      expect(large.readCalls).toBe(before);
      before = expected.readCalls;
      main.t40RereadLarge();
      expect(expected.readCalls).toBe(before);
    },
    SLOW,
  );

  it(
    '大きい（C、D 列）の読み直しもキャッシュを使わない',
    () => {
      saveAll();
      main.t40Cache();
      env.tab(TAB2).poke(2, 1, '|corrupted');
      main.t40RereadLarge();
      expect(fact(env, 'rereadRestored', 'C', { name: 'Code' })).toBe(false);
      expect(fact(env, 'rereadRestored', 'D', { name: 'Code' })).toBe(true);
    },
    SLOW,
  );

  it(
    '壊れていなければ、どの列のどのファイルも戻る',
    () => {
      saveAll();
      main.t40RereadExpected();
      main.t40RereadLarge();
      for (const col of ['A', 'B', 'C', 'D'])
        for (const name of ['Code', 'admin', 'index'])
          expect(fact(env, 'rereadRestored', col, { name }), `${col}:${name}`).toBe(true);
    },
    SLOW,
  );
});

describe('1c 5万字のセル', () => {
  const TAB3 = '_T4-0検証3';
  it('1行目と2行目は 50,000 字ちょうどで書けて読み直せ、3行目の書く処理の例外が根拠に出る', () => {
    env.ensureTab(TAB3).failSetValuesAt = (row) => (row === 3 ? new RangeError('x') : null);
    main.t40SaveWide();
    const tab3 = env.tab(TAB3);
    expect((tab3.peek(1, 1) as string).length).toBe(50000);
    const second = tab3.peek(2, 1) as string;
    expect(second.length).toBe(50000);
    expect(/[぀-ヿ一-鿿]/.test(second)).toBe(true);
    expect(/[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(second)).toBe(true);
    expect(fact(env, 'wideWriteError', 'cell1')).toBe('');
    expect(fact(env, 'wideWriteError', 'cell2')).toBe('');
    expect(fact(env, 'wideMatched', 'cell1')).toBe(true);
    expect(fact(env, 'wideMatched', 'cell2')).toBe(true);
    expect(fact(env, 'wideChars', 'cell1')).toBe(50000);
    expect(fact(env, 'wideChars', 'cell2')).toBe(50000);
    expect(fact(env, 'wideWriteError', 'cell3')).toBe('RangeError');
    expect(hasFact(env, 'operationError')).toBe(false);
  });
  it('書き込み後の値が元と違えば、wideMatched は false、wideChars は読んだ字数で、まとめの V1c は一致しない', () => {
    env.ensureTab(TAB3).tamper = (r, _c, v) => (r === 1 ? (v as string).slice(0, 49990) : v);
    main.t40SaveWide();
    expect(fact(env, 'wideMatched', 'cell1')).toBe(false);
    expect(fact(env, 'wideChars', 'cell1')).toBe(49990);
    expect(fact(env, 'wideMatched', 'cell2')).toBe(true);
    main.t40RereadExpected();
    main.t40Summary();
    expect(summaryVerdicts(env).V1c).toBe('mismatch');
  });
  it('3a が時間で止まれば、1c の読み直しをせず stoppedAt（wide）を残す', () => {
    saveAll();
    const tab = env.tab(TAB1);
    const original = tab.getRange.bind(tab);
    let advanced = false;
    tab.getRange = (...args) => {
      if (!advanced) {
        advanced = true;
        clock.advance(300_000);
      }
      return original(...args);
    };
    main.t40RereadExpected();
    expect(fact(env, 'stoppedAt', '3a', { name: 'wide' })).toBe('time');
    expect(hasFact(env, 'wideRereadMatched')).toBe(false);
  });
  it('書く前に列の書式を書式なしテキストにする', () => {
    main.t40SaveWide();
    expect(env.tab(TAB3).formatOf(1, 1)).toBe('@');
  });
  it('3a が `_T4-0検証3` の1行目と2行目を読み直し、元と一致したかを記録する', () => {
    main.t40SaveWide();
    main.t40RereadExpected();
    expect(fact(env, 'wideRereadMatched', 'cell1')).toBe(true);
    expect(fact(env, 'wideRereadMatched', 'cell2')).toBe(true);
    env.tab(TAB3).poke(2, 1, 'x');
    main.t40RereadExpected();
    expect(fact(env, 'wideRereadMatched', 'cell2')).toBe(false);
    main.t40Summary();
    expect(summaryVerdicts(env).V1c).toBe('mismatch');
  });
  it('1c を押さずに 3a だけ押すと、まとめの V1c は未確定', () => {
    main.t40RereadExpected();
    main.t40Summary();
    expect(summaryVerdicts(env).V1c).toBe('unsettled');
  });
  it('1行目を書く処理が例外なら、まとめの V1c は書けない', () => {
    env.ensureTab(TAB3).failSetValuesAt = (row) => (row === 1 ? new RangeError('x') : null);
    main.t40SaveWide();
    main.t40RereadExpected();
    main.t40Summary();
    expect(summaryVerdicts(env).V1c).toBe('cannot-write');
  });
  it('まとめの V1c の根拠に、3行目の書く処理の例外の種類が出る', () => {
    env.ensureTab(TAB3).failSetValuesAt = (row) => (row === 3 ? new RangeError('x') : null);
    main.t40SaveWide();
    main.t40RereadExpected();
    main.t40Summary();
    const sheet = env.tab('T4-0 まとめ');
    const row = sheet
      .getRange(1, 1, sheet.getLastRow(), 6)
      .getValues()
      .find((r) => r[0] === 'V1c')!;
    expect(String(row[2])).toContain('writeError.cell3');
  });
});

describe('1a〜2b 保存と読み直し', () => {
  it(
    'matchedCells は本当に一致したセルの数（1つのセルが違えば行数より1つ少ない）',
    () => {
      env.ensureTab(TAB1).tamper = (r, c, v) => (r === 3 && c === 1 ? 'x' : v);
      main.t40SaveExpectedA();
      const rows = fact(env, 'rows', 'A') as number;
      expect(rows).toBeGreaterThan(3);
      expect(fact(env, 'matchedCells', 'A')).toBe(rows - 1);
      expect(fact(env, 'firstMismatchRow', 'A')).toBe(3);
      main.t40SaveExpectedB();
      expect(fact(env, 'matchedCells', 'B')).toBe(fact(env, 'rows', 'B'));
    },
    SLOW,
  );

  it(
    '書いた直後に、書く処理の事実（rows、maxCellChars、writeError、writeMs）を記録する',
    () => {
      env.ensureTab(TAB1).onSetValues = () => clock.advance(1234);
      main.t40SaveExpectedA();
      const stats = columnStats(TAB1, 1);
      expect(fact(env, 'rows', 'A')).toBe(stats.rows);
      expect(fact(env, 'maxCellChars', 'A')).toBe(stats.max);
      expect(fact(env, 'writeError', 'A')).toBe('');
      expect(fact(env, 'writeMs', 'A')).toBe(1234);
    },
    SLOW,
  );

  it(
    '書く処理が例外なら、その種類を writeError に記録し、読み直さない',
    () => {
      env.ensureTab(TAB1).failSetValues = new RangeError('x');
      main.t40SaveExpectedA();
      expect(fact(env, 'writeError', 'A')).toBe('RangeError');
      expect(hasFact(env, 'matchedCells', 'A')).toBe(false);
      expect(hasFact(env, 'fileRestored', 'A')).toBe(false);
    },
    SLOW,
  );

  it(
    '書く前の書式を B 列と D 列だけ記録する（preWriteFormat）',
    () => {
      env.ensureTab(TAB1).presetFormat(2, '0.00');
      env.ensureTab(TAB2);
      saveAll();
      expect(fact(env, 'preWriteFormat', 'B')).toBe('0.00');
      expect(fact(env, 'preWriteFormat', 'D')).toBeDefined();
      expect(hasFact(env, 'preWriteFormat', 'A')).toBe(false);
      expect(hasFact(env, 'preWriteFormat', 'C')).toBe(false);
    },
    SLOW,
  );

  it(
    '書式を変えずに書く列は B 列と D 列だけ（見込みと大きいに1つずつ）。A 列と C 列は書式なしテキストにする',
    () => {
      saveAll();
      const textFormat = '@';
      const formatsOf = (tab: string, column: number): string[] => {
        const t = env.tab(tab);
        const out: string[] = [];
        for (let r = 1; r <= t.getMaxRows(); r++) {
          if (typeof t.peek(r, column) === 'string' && t.peek(r, column) !== '')
            out.push(t.formatOf(r, column));
        }
        return out;
      };
      const unchanged: string[] = [];
      for (const [name, tab, column] of [
        ['A', TAB1, 1],
        ['B', TAB1, 2],
        ['C', TAB2, 1],
        ['D', TAB2, 2],
      ] as const) {
        const formats = formatsOf(tab, column);
        expect(formats.length, name).toBeGreaterThan(0);
        if (formats.every((f) => f !== textFormat)) unchanged.push(name);
        else
          expect(
            formats.every((f) => f === textFormat),
            name,
          ).toBe(true);
      }
      expect(unchanged).toEqual(['B', 'D']);
    },
    SLOW,
  );

  it(
    '書く処理の後で 270 秒を過ぎていれば、読み直さずに stoppedAt を残す。書く処理の事実は残る',
    () => {
      const tab = env.ensureTab(TAB1);
      tab.onSetValues = () => clock.advance(300_000);
      main.t40SaveExpectedA();
      expect(fact(env, 'stoppedAt', '1a', { name: 'reread' })).toBe('time');
      expect(hasFact(env, 'rows', 'A')).toBe(true);
      expect(hasFact(env, 'writeMs', 'A')).toBe(true);
      expect(hasFact(env, 'matchedCells', 'A')).toBe(false);
      expect(hasFact(env, 'fileRestored', 'A')).toBe(false);
      expect(tab.readCalls).toBe(0);
    },
    SLOW,
  );

  it(
    '1a を最後まで済ませた後、もう一度押して書いた後に止まると、まとめの V1 は未確定で、押し直す項目は 1a',
    () => {
      const tab = env.ensureTab(TAB1);
      main.t40SaveExpectedA();
      main.t40SaveLargeC();
      main.t40RereadExpected();
      main.t40RereadLarge();
      tab.onSetValues = () => clock.advance(300_000);
      main.t40SaveExpectedA();
      expect(fact(env, 'stoppedAt', '1a', { name: 'reread' })).toBe('time');
      tab.onSetValues = null;
      main.t40Summary();
      const summary = env.tab('T4-0 まとめ');
      const v1 = summary.getRange(2, 1, 1, 6).getValues()[0]!;
      expect(v1[0]).toBe('V1');
      expect(v1[1]).toBe('unsettled');
      expect(v1[4]).toBe('1a');
    },
    SLOW,
  );

  it(
    '270 秒を過ぎていなければ、読み直して stoppedAt は残さない',
    () => {
      env.ensureTab(TAB1).onSetValues = () => clock.advance(1000);
      main.t40SaveExpectedA();
      expect(hasFact(env, 'stoppedAt')).toBe(false);
      expect(hasFact(env, 'matchedCells', 'A')).toBe(true);
    },
    SLOW,
  );
});

describe('3c キャッシュ', () => {
  it(
    'cacheSheetTouched は、読む間にシートに触れたかを記録する（置けて読めれば false、消えていれば true）',
    () => {
      saveAll();
      main.t40Cache();
      expect(fact(env, 'cacheSheetTouched', 'bundle')).toBe(false);
      expect(fact(env, 'cacheSheetTouched', 'bundleLarge')).toBe(false);
    },
    SLOW,
  );

  it(
    'キャッシュが空になるテストダブルでは、cacheSheetTouched が true になる',
    () => {
      setup('vanish');
      saveAll();
      main.t40Cache();
      expect(fact(env, 'cacheSheetTouched', 'bundle')).toBe(true);
      expect(fact(env, 'cacheSheetTouched', 'bundleLarge')).toBe(true);
    },
    SLOW,
  );

  it(
    '大きい → 2つの値 → 見込み の順に置く',
    () => {
      saveAll();
      const idA = headerId(TAB1);
      const idC = headerId(TAB2);
      env.cache.calls.length = 0;
      main.t40Cache();
      const groupOf = (key: string) =>
        key.includes(`.${idC}.`) ? 'large' : key.includes(`.${idA}.`) ? 'expected' : 'value';
      const puts: string[] = env.cache.calls
        .filter((c) => c.op === 'put' || c.op === 'putAll')
        .flatMap((c) => c.keys.map(groupOf));
      const first = (g: string) => puts.indexOf(g);
      const last = (g: string) => puts.lastIndexOf(g);
      expect(first('large')).toBeGreaterThanOrEqual(0);
      expect(first('value')).toBeGreaterThanOrEqual(0);
      expect(first('expected')).toBeGreaterThanOrEqual(0);
      expect(last('large')).toBeLessThan(first('value'));
      expect(last('value')).toBeLessThan(first('expected'));
    },
    SLOW,
  );

  it(
    '置くすべての鍵（バンドルと2つの値）を、置く前に消す',
    () => {
      saveAll();
      env.cache.calls.length = 0;
      main.t40Cache();
      const removed = new Set<string>();
      let putCount = 0;
      for (const call of env.cache.calls) {
        if (call.op === 'remove' || call.op === 'removeAll') {
          call.keys.forEach((k) => removed.add(k));
        } else {
          for (const k of call.keys) {
            putCount++;
            expect(removed.has(k), `置く前に消していない鍵 ${k.slice(0, 24)}`).toBe(true);
          }
        }
      }
      expect(putCount).toBeGreaterThan(0);
    },
    SLOW,
  );
});

describe('3c の時間の上限', () => {
  /** 指定の鍵を置く処理の中で、時間を 300 秒進める（最初の1回だけ）。 */
  const advanceOnPut = (match: (key: string) => boolean): string[] => {
    const putKeys: string[] = [];
    const original = env.cache.putAll.bind(env.cache);
    let advanced = false;
    env.cache.putAll = (values, seconds) => {
      putKeys.push(...Object.keys(values));
      original(values, seconds);
      if (!advanced && Object.keys(values).some(match)) {
        advanced = true;
        clock.advance(300_000);
      }
    };
    return putKeys;
  };

  it(
    '大きいバンドルの後で止まれば、stoppedAt（values）を残し、値と見込みを置かない',
    () => {
      saveAll();
      const idC = headerId(TAB2);
      const idA = headerId(TAB1);
      const putKeys = advanceOnPut((k) => k.includes(`.${idC}.`));
      main.t40Cache();
      expect(fact(env, 'stoppedAt', '3c', { name: 'values' })).toBe('time');
      expect(putKeys.some((k) => k.includes(`.${idC}.`))).toBe(true);
      expect(putKeys.some((k) => k.startsWith('OUCA_T40.'))).toBe(false);
      expect(putKeys.some((k) => k.includes(`.${idA}.`))).toBe(false);
    },
    SLOW,
  );

  it(
    '2つの値の後で止まれば、stoppedAt（bundle）を残し、見込みを置かない',
    () => {
      saveAll();
      const idA = headerId(TAB1);
      const putKeys = advanceOnPut((k) => k.startsWith('OUCA_T40.'));
      main.t40Cache();
      expect(fact(env, 'stoppedAt', '3c', { name: 'bundle' })).toBe('time');
      expect(fact(env, 'stoppedAt', '3c', { name: 'values' })).toBeUndefined();
      expect(putKeys.some((k) => k.startsWith('OUCA_T40.'))).toBe(true);
      expect(putKeys.some((k) => k.includes(`.${idA}.`))).toBe(false);
    },
    SLOW,
  );
});

describe('4a、4b 読む時間', () => {
  it(
    '4a は見込み（A 列）、4b は大きい（C 列）を測る。本文の末尾に、操作の始まりの時刻と、読んだ元と回を足す',
    () => {
      saveAll();
      main.t40Cache();
      const seen = recordEvaluations();
      const expectedCode = makeVerifyBundle('expected', CODE_SOURCE).files[0]!.source;
      const largeCode = makeVerifyBundle('large', CODE_SOURCE).files[0]!.source;

      clock.set(5_000_000_000_000);
      main.t40TimeExpected();
      expect(seen.length).toBeGreaterThanOrEqual(10);
      const a = [...seen];
      seen.length = 0;
      expect(a.every((s) => s.startsWith(expectedCode))).toBe(true);
      expect(a[0]).toBe(`${expectedCode}//5000000000000-cache-0`);
      expect(a.some((s) => s.endsWith('-sheet-4'))).toBe(true);

      clock.set(5_000_000_100_000);
      main.t40TimeLarge();
      const b = [...seen];
      expect(b.length).toBeGreaterThanOrEqual(10);
      expect(b.every((s) => s.startsWith(largeCode))).toBe(true);
      expect(b[0]).toBe(`${largeCode}//5000000100000-cache-0`);
      // どの回も、ほかの回と、前に押したときの回と違う本文
      expect(new Set([...a, ...b]).size).toBe(a.length + b.length);
    },
    SLOW,
  );

  it(
    '同じ項目を押し直しても、前のときの本文とは違う（始まりの時刻が操作ごとに変わる）',
    () => {
      saveAll();
      main.t40Cache();
      const seen = recordEvaluations();
      clock.set(6_000_000_000_000);
      main.t40TimeExpected();
      const first = [...seen];
      seen.length = 0;
      clock.set(6_000_000_050_000);
      main.t40TimeExpected();
      expect(seen.length).toBe(first.length);
      for (const s of seen) expect(first).not.toContain(s);
    },
    SLOW,
  );

  it(
    '4a の事実は target cache と sheet、4b は cacheLarge と sheetLarge に5回ずつ、読んだ元つきで記録する',
    () => {
      saveAll();
      main.t40Cache();
      main.t40TimeExpected();
      main.t40TimeLarge();
      for (const [target, from] of [
        ['cache', 'cache'],
        ['sheet', 'sheet'],
        ['cacheLarge', 'cache'],
        ['sheetLarge', 'sheet'],
      ] as const) {
        for (let run = 0; run < 5; run++) {
          expect(fact(env, 'readFrom', target, { run }), `${target}:${run}`).toBe(from);
          expect(fact(env, 'evaluated', target, { run })).toBe(true);
        }
      }
    },
    SLOW,
  );

  it(
    '測る回の前に操作の始まりから 270 秒を過ぎていれば、測らずに stoppedAt を残す',
    () => {
      saveAll();
      main.t40Cache();
      const tab = env.tab(TAB1);
      // 最初にシートを読む（見出し）ところで時間を進める
      const original = tab.getRange.bind(tab);
      let advanced = false;
      tab.getRange = (...args) => {
        if (!advanced) {
          advanced = true;
          clock.advance(300_000);
        }
        return original(...args);
      };
      main.t40TimeExpected();
      expect(hasFact(env, 'stoppedAt')).toBe(true);
      expect(hasFact(env, 'totalMs')).toBe(false);
    },
    SLOW,
  );
});

describe('メニューと一番外側の名前', () => {
  it('onOpen のメニューの関数名、main.ts の export、build.mjs の OUTER_NAMES が一致する', () => {
    main.onOpen();
    const fns = env.menu.flatMap((m) => m.items.map((i) => i.fn));
    expect(fns.length).toBeGreaterThan(0);
    expect(new Set(fns).size).toBe(fns.length);
    const exported = Object.keys(main).sort();
    expect(exported).toEqual([...fns, 'onOpen'].sort());
    expect([...OUTER_NAMES].sort()).toEqual(exported);
  });

  it('メニューに項目 1a〜5 がすべてある（番号は重ならない）', () => {
    main.onOpen();
    const labels = env.menu.flatMap((m) => m.items.map((i) => i.label));
    const numbers = labels.map((l) => /^(1a|1b|1c|2a|2b|3a|3b|3c|4a|4b|5)\./.exec(l)?.[1]);
    expect([...numbers].sort()).toEqual(
      ['1a', '1b', '1c', '2a', '2b', '3a', '3b', '3c', '4a', '4b', '5'].sort(),
    );
  });
});
