// 検証用バンドル、セルの照合、ログの行の純粋関数のテスト。
import { describe, expect, it } from 'vitest';
import { makeVerifyBundle, VERIFY_SIZES } from '../src/bundle';
import { compareCells } from '../src/compare';
import { factsFromLogRows, logRowFromFact, summaryRows } from '../src/log';
import { judge, type Fact } from '../src/judge';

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

describe('ログの行', () => {
  const facts: Fact[] = [
    { item: 'rows', target: 'A', value: 5 },
    { item: 'fileRestored', target: 'A', name: 'Code', value: true },
    { item: 'totalMs', target: 'cache', run: 2, value: 12 },
    { item: 'writeError', target: 'B', value: '' },
  ];
  it('事実を行にして、また事実に戻せる', () => {
    const rows = facts.map((f) => logRowFromFact(new Date(0), f));
    expect(factsFromLogRows(rows)).toEqual(facts);
  });
  it('判定に使わない項目は事実に戻さない', () => {
    expect(factsFromLogRows([['t', 'writeMs', 'A', '', '', 100]])).toEqual([]);
  });
  it('時刻の列は文字列（日付に変換されないよう、書く側が書式を決める）', () => {
    expect(typeof logRowFromFact(new Date(0), facts[0]!)[0]).toBe('string');
  });
});

describe('summaryRows', () => {
  it('見出しの行の後に、判定ごとに1行。セルは = で始まらない', () => {
    const rows = summaryRows(judge([]));
    expect(rows.length).toBe(7);
    for (const r of rows) for (const c of r) expect(c.startsWith('=')).toBe(false);
  });
  it('未確定の行には、足りない事実の名前が入る', () => {
    const rows = summaryRows(judge([]));
    expect(rows[1]!.join(' ')).toContain('rows:A');
  });
});
