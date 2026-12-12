// 検証用バンドル、セルの照合、ログの行の純粋関数のテスト。
import { describe, expect, it } from 'vitest';

import { makeVerifyBundle, VERIFY_SIZES } from '../src/bundle';
import { compareCells, describeFormats } from '../src/compare';
import { factsFromLogRows, logRowFromFact, summaryRows } from '../src/log';
import { judge } from '../src/judge';
import { allOk } from './facts';

const SOURCE = "'use strict';\nvar m = { api: function () { return 1; } };\nreturn m;\n";

describe('makeVerifyBundle', () => {
  const b = makeVerifyBundle('expected', SOURCE);
  const len = (name: string): number => b.files.find((f) => f.name === name)!.source.length;

  it('Code、admin、index の3つのファイルを、大きさの定義どおりの字数で持つ', () => {
    expect(b.files.map((f) => f.name)).toEqual(['Code', 'admin', 'index']);
    for (const name of ['Code', 'admin', 'index'] as const) {
      expect(len(name)).toBe(VERIFY_SIZES.expected[name] * 1024);
    }
  });
  it('大きいバンドルは、見込みより Code と admin が大きい', () => {
    const l = makeVerifyBundle('large', SOURCE);
    expect(l.files[0]!.source.length).toBeGreaterThan(len('Code'));
    expect(l.files[1]!.source.length).toBeGreaterThan(len('admin'));
  });
  it('Code は評価でき、同じ入力なら同じ', () => {
    const code = b.files.find((f) => f.name === 'Code')!.source;
    expect(Object.keys(new Function(code)())).toEqual(['api']);
    expect(makeVerifyBundle('expected', SOURCE)).toEqual(b);
  });
});

describe('compareCells', () => {
  const expected = ['|a', '|bb', '|ccc'];
  it('すべて一致すれば、一致数が行数で、一致しない行はない', () => {
    expect(compareCells(expected, [['|a'], ['|bb'], ['|ccc']])).toEqual({
      rows: 3,
      matched: 3,
      first: null,
    });
  });
  it('一致しない最初の行（シートの行番号）、字数の差、値の型を返す', () => {
    const r = compareCells(expected, [['|a'], ['|b'], [123]]);
    expect(r.matched).toBe(1);
    expect(r.first).toEqual({ row: 2, lengthDiff: -1, type: 'string' });
  });
  it('文字列でない値は字数の差を null、日付は Date と書く', () => {
    expect(compareCells(['|x'], [[5]]).first).toEqual({ row: 1, lengthDiff: null, type: 'number' });
    expect(compareCells(['|x'], [[new Date(0)]]).first?.type).toBe('Date');
  });
  it('行が足りなければ、足りない行は一致しない', () => {
    const r = compareCells(expected, [['|a']]);
    expect(r.matched).toBe(1);
    expect(r.first?.row).toBe(2);
  });
});

describe('summaryRows', () => {
  it('見出しの行の後に、判定ごとに1行。セルは = で始まらない', () => {
    const rows = summaryRows(judge([]));
    expect(rows.length).toBe(8);
    for (const r of rows) for (const c of r) expect(c.startsWith('=')).toBe(false);
  });
  it('未確定の行には、足りない事実の名前が入る', () => {
    const rows = summaryRows(judge([]));
    expect(rows[1]!.join(' ')).toContain('rows:A');
  });
});

describe('ログの行と事実の往復', () => {
  const facts = allOk();
  it('判定に使うすべての項目の事実が、行にして戻しても同じ', () => {
    const rows = facts.map((f) => logRowFromFact(new Date(0), f));
    expect(factsFromLogRows(rows)).toEqual(facts);
  });
  it('戻した事実の判定は、元の事実の判定と同じ', () => {
    const back = factsFromLogRows(facts.map((f) => logRowFromFact(new Date(0), f)));
    expect(judge(back)).toEqual(judge(facts));
  });
  it('allOk() は、判定が読むすべての項目を含む', () => {
    const items = new Set(facts.map((f) => f.item));
    for (const item of [
      'rows',
      'writeError',
      'matchedCells',
      'fileRestored',
      'rereadRestored',
      'cachePutError',
      'cacheRestored',
      'cacheSheetTouched',
      'totalMs',
      'readFrom',
      'evalError',
      'evaluated',
    ]) {
      expect(items.has(item as never)).toBe(true);
    }
  });
  it('判定に使わない項目は事実に戻さない', () => {
    expect(factsFromLogRows([['t', 'writeMs', 'A', '', '', 100]])).toEqual([]);
    expect(factsFromLogRows([['t', 'noHeader', 'A', '', '', true]])).toEqual([]);
  });
  it('時刻の列は文字列（日付に変換されないよう、書く側が列の書式を決める）', () => {
    expect(typeof logRowFromFact(new Date(0), facts[0]!)[0]).toBe('string');
  });
  it('空の文字列の値（例外なし）も戻る', () => {
    const f = { item: 'writeError', target: 'A', value: '' } as const;
    expect(factsFromLogRows([logRowFromFact(new Date(0), f)])).toEqual([f]);
  });
});

describe('describeFormats（書く前の書式の種類）', () => {
  it('すべて同じならその書式', () => {
    expect(describeFormats([['General'], ['General']])).toBe('General');
  });
  it('違うものが混ざれば mixed', () => {
    expect(describeFormats([['General'], ['@']])).toBe('mixed');
  });
  it('空なら none', () => {
    expect(describeFormats([])).toBe('none');
  });
});

describe('止まった記録（stoppedAt）を含む事実の、ログの行との往復', () => {
  const stopped = [
    ...allOk(),
    { item: 'stoppedAt' as const, target: '1a', name: 'reread', value: 'time' },
  ];
  it('行にして戻しても、判定が元の事実の判定と同じ（A 列の読み直しの事実は使われず、V1 は未確定）', () => {
    const back = factsFromLogRows(stopped.map((f) => logRowFromFact(new Date(0), f)));
    expect(judge(back)).toEqual(judge(stopped));
    const v1 = judge(back).find((j) => j.check === 'V1')!;
    expect(v1.verdict).toBe('unsettled');
    expect(v1.redo).toEqual(['1a']);
  });
});
