// #71 U-2 の A1〜A5 の判定のテスト。
import { describe, expect, it } from 'vitest';
import {
  changedTabs,
  expectedLook,
  judgeA1,
  judgeA2,
  judgeA3,
  judgeA4,
  judgeA5,
  type TabLook,
} from '../src/judge-setup';
import { TABS } from '../../../src/server/sheets/schema';

/** 定義どおりのタブの見た目 */
const look = (name: (typeof TABS)[number]['name']): TabLook => {
  const e = expectedLook(name);
  return {
    name,
    exists: true,
    hidden: e.hidden,
    color: e.color.toLowerCase(),
    sheetProtections: Array.from({ length: e.sheet }, () => true),
    rangeProtections: Array.from({ length: e.range }, () => true),
  };
};
const allTabs = () => TABS.map((t) => look(t.name));
const withTab = (name: string, patch: Partial<TabLook>) =>
  allTabs().map((t) => (t.name === name ? { ...t, ...patch } : t));

describe('シナリオ: 初期設定から注文の記録までが GAS の上で通る（A1、A3、A4）', () => {
  it('A1 定義のタブがそろい、シート1 がなければ OK', () => {
    expect(judgeA1({ tabs: allTabs(), hasDefaultSheet: false }).verdict).toBe('OK');
  });
  it('A1 期待する見た目は定義から決まる（非表示、色、保護）', () => {
    expect(expectedLook('豆')).toMatchObject({ hidden: false, sheet: 0 });
    expect(expectedLook('豆').range).toBeGreaterThan(0);
    expect(expectedLook('_記録')).toMatchObject({ hidden: true, sheet: 1, range: 0 });
    expect(expectedLook('ダッシュボード')).toMatchObject({ sheet: 0, range: 0 });
  });
  it.each([
    ['タブがない', withTab('お客さん', { exists: false }), false],
    ['隠す設定が違う', withTab('設定', { hidden: false }), false],
    ['色が違う', withTab('豆', { color: '#000000' }), false],
    ['保護が警告だけでない', withTab('_記録', { sheetProtections: [false] }), false],
    ['保護が足りない', withTab('豆', { rangeProtections: [true] }), false],
    ['シート1 が残る', allTabs(), true],
  ])('A1 %s と NG で、実測にどこかが出る', (_label, tabs, hasDefaultSheet) => {
    const j = judgeA1({ tabs, hasDefaultSheet });
    expect(j.verdict).toBe('NG');
    expect(j.actual).not.toBe('');
  });

  it('A3 題名が定義の3つと過不足なく同じなら OK', () => {
    const titles = ['人ごとの合計g', '豆ごとの注文g', '週ごとの合計金額'];
    expect(judgeA3(titles).verdict).toBe('OK');
  });
  it.each([
    ['増えた', ['豆ごとの注文g', '豆ごとの注文g', '週ごとの合計金額', '人ごとの合計g']],
    ['足りない', ['豆ごとの注文g', '週ごとの合計金額']],
    ['題名が読めない', ['null', 'null', 'null']],
  ])('A3 グラフが%sと NG', (_label, titles) => {
    expect(judgeA3(titles).verdict).toBe('NG');
  });

  it('A4 オンのセルの表示が TRUE なら OK', () => {
    const cells = [
      { value: true, display: 'TRUE' },
      { value: false, display: 'FALSE' },
    ];
    expect(judgeA4(cells, 9).verdict).toBe('OK');
  });
  it('A4 オンのセルの表示が TRUE でない、またはオンがないと NG', () => {
    expect(judgeA4([{ value: true, display: '✓' }], 9).verdict).toBe('NG');
    expect(judgeA4([{ value: false, display: 'FALSE' }], 9).verdict).toBe('NG');
  });
});

describe('シナリオ: T4-1 の、`_コード` に書いて読み直す処理で、本番の大きさのバンドルを書いて読み直せる（A2）', () => {
  const ok = {
    slotReadable: true,
    propertyPointer: '{"slot":"A"}',
    cellPointer: '{"slot":"A"}',
    activeSlot: 'A' as unknown,
    files: [
      { name: 'Code', chars: 400000 },
      { name: 'index', chars: 1000 },
    ],
  };
  it('読めて、指定が同じで、activeSlot が A なら OK。字数を実測に残す', () => {
    const j = judgeA2(ok);
    expect(j.verdict).toBe('OK');
    expect(j.actual).toContain('400000');
  });
  it.each([
    ['読めない', { slotReadable: false }],
    ['プロパティがない', { propertyPointer: null }],
    ['C1 がない', { cellPointer: null }],
    ['指定が違う', { cellPointer: '{"slot":"B"}' }],
    ['activeSlot が A でない', { activeSlot: null }],
  ])('%s と NG', (_label, patch) => {
    expect(judgeA2({ ...ok, ...patch }).verdict).toBe('NG');
  });
});

describe('シナリオ: 定義に合わせる処理が、タブを作り、入力規則を付け直し、グラフを作る（A5）', () => {
  const ok = {
    log: look('_記録'),
    validation: { type: 'VALUE_IN_RANGE', allowInvalid: false },
    chartTitles: ['豆ごとの注文g', '週ごとの合計金額', '人ごとの合計g'],
    changed: [] as string[],
  };
  it('タブ、入力規則、グラフが戻り、ほかの値が変わらなければ OK', () => {
    expect(judgeA5(ok).verdict).toBe('OK');
  });
  it.each([
    ['_記録 がない', { log: { ...look('_記録'), exists: false } }],
    ['_記録 が隠れていない', { log: { ...look('_記録'), hidden: false } }],
    ['入力規則が付かない', { validation: null }],
    ['入力規則が候補の範囲でない', { validation: { type: 'CHECKBOX', allowInvalid: false } }],
    ['入力規則が拒否しない', { validation: { type: 'VALUE_IN_RANGE', allowInvalid: true } }],
    ['グラフが2つ', { chartTitles: ['豆ごとの注文g', '週ごとの合計金額'] }],
    ['ほかのタブが変わった', { changed: ['豆'] }],
  ])('%s と NG', (_label, patch) => {
    expect(judgeA5({ ...ok, ...patch }).verdict).toBe('NG');
  });
  it('changedTabs は、値が変わったタブと、なくなったタブを返す', () => {
    expect(changedTabs({ a: '1', b: '2', c: '3' }, { a: '1', b: 'x', d: '4' })).toEqual(['b', 'c']);
    expect(changedTabs({ a: '1' }, { a: '1', _記録: '' })).toEqual([]);
  });
});
