// 公開時の検証の、誤りの場所と、誤りを見つける条件の一覧（Issue #14 のシナリオ）。
import { describe, expect, it } from 'vitest';
import {
  BEAN,
  ITEM,
  baseSheets,
  patch,
  removeRow,
  setSetting,
  setValues,
  withValues,
} from '../../../test/helpers/menu-fixtures';
import type { MenuSheets } from './types';
import { validateMenu } from './validate';

type Expected = { tab: string; column: string | null; rows: number[]; message: string };
type Case = [state: string, change: (s: MenuSheets) => void, expected: Expected];

const cases: Case[] = [
  [
    '必須の欄が空',
    (s) => patch(s.products, 2, { name: '' }),
    { tab: '豆', column: '名前', rows: [2], message: '名前が空です' },
  ],
  [
    'プルダウンにない値が入っている',
    (s) => patch(s.products, 2, { category: 'STANDRD' }),
    {
      tab: '豆',
      column: 'カテゴリ',
      rows: [2],
      message: 'カテゴリ『STANDRD』がカテゴリタブにありません',
    },
  ],
  [
    '段階評価の項目の値が 1 から levels の範囲外（0）',
    (s) => setValues(s, 5, withValues({ [ITEM.roast]: 0 })),
    { tab: '豆', column: '項目の値', rows: [5], message: '焙煎度が1〜7の整数ではありません' },
  ],
  [
    '段階評価の項目の値が 1 から levels の範囲外（levels + 1）',
    (s) => setValues(s, 5, withValues({ [ITEM.roast]: 8 })),
    { tab: '豆', column: '項目の値', rows: [5], message: '焙煎度が1〜7の整数ではありません' },
  ],
  [
    '名前が重複している',
    (s) => patch(s.products, 5, { name: 'エチオピア' }),
    { tab: '豆', column: '名前', rows: [2, 5], message: '名前『エチオピア』が重なっています' },
  ],
  [
    '同じタブの ID が重なっている',
    (s) => patch(s.products, 5, { id: BEAN.ethiopia }),
    { tab: '豆', column: 'ID', rows: [2, 5], message: 'ID が重なっています' },
  ],
  [
    '複数選択の項目の値に、候補にない値がある',
    (s) => setValues(s, 5, withValues({ [ITEM.taste]: ['チョコ'] })),
    { tab: '豆', column: '項目の値', rows: [5], message: '候補にない値『チョコ』があります' },
  ],
  [
    '取扱終了の豆が表示になっている',
    (s) => patch(s.products, 2, { discontinued: true }),
    { tab: '豆', column: '表示', rows: [2], message: '取扱終了なのに、表示になっています' },
  ],
  [
    '取扱終了にしていない豆が使っているカテゴリが、取扱終了になっている',
    (s) => patch(s.products, 2, { category: 'LIMITED' }),
    { tab: '豆', column: 'カテゴリ', rows: [2], message: 'カテゴリ『LIMITED』は取扱終了です' },
  ],
  [
    '段階評価の項目を絞り込みに使っているのに区分けがない',
    (s) => {
      removeRow(s.bands, 3);
      removeRow(s.bands, 4);
    },
    { tab: '絞り込み', column: '対象', rows: [4], message: 'に区分けがありません' },
  ],
  [
    '並べ替えの対象が段階評価の項目でない',
    (s) => patch(s.sorts, 3, { target: '味わい' }),
    { tab: '並べ替え', column: '対象', rows: [3], message: '対象『味わい』が' },
  ],
  [
    '表示中の豆が0件',
    (s) => {
      patch(s.products, 2, { visible: false });
      patch(s.products, 5, { visible: false });
    },
    { tab: '豆', column: null, rows: [], message: '表示中の豆が0件です' },
  ],
  [
    '受け取り方法が0件',
    (s) => {
      patch(s.deliveries, 2, { enabled: false });
      patch(s.deliveries, 3, { enabled: false });
    },
    { tab: '受け取り方法', column: null, rows: [], message: '有効な受け取り方法が0件です' },
  ],
  [
    '使う並べ替えが0件',
    (s) => {
      for (const r of [2, 3, 4]) patch(s.sorts, r, { enabled: false });
    },
    { tab: '並べ替え', column: null, rows: [], message: '使う並べ替えが0件です' },
  ],
  [
    '最小g が1種類の上限gより大きい',
    (s) => setSetting(s, '1種類の最小g', 350),
    {
      tab: '設定',
      column: '1種類の最小g',
      rows: [8, 9],
      message: '『1種類の最小g』が、9行目『1種類の上限g』より大きい',
    },
  ],
  [
    '合計の上限g が最小gより小さい',
    (s) => setSetting(s, '合計の上限g', 50),
    {
      tab: '設定',
      column: '合計の上限g',
      rows: [7, 8],
      message: '『合計の上限g』が、8行目『1種類の最小g』より小さい',
    },
  ],
];

describe('シナリオアウトライン: メニューの公開時に、次の誤りを見つける', () => {
  it('誤りのない入力は、誤りなし（比べる元）', () => {
    expect(validateMenu(baseSheets())).toStrictEqual([]);
  });
  it.each(cases)('%s とき、誤りとして知らせる', (_state, change, expected) => {
    const s = baseSheets();
    change(s);
    const errors = validateMenu(s);
    expect(errors).toHaveLength(1);
    const [e] = errors;
    expect(e?.tab).toBe(expected.tab);
    expect(e?.column).toBe(expected.column);
    expect(e?.places.map((p) => p.row)).toEqual(expected.rows);
    expect(e?.message).toContain(expected.message);
  });
});

describe('シナリオ: 誤りの場所に、管理画面が入力欄へ移るための値がある', () => {
  it('豆の ID と項目の ID と欄の名前が、場所に入る', () => {
    const s = baseSheets();
    setValues(s, 5, { [ITEM.acid]: 3 });
    const [e] = validateMenu(s);
    expect(e?.places).toEqual([{ row: 5, rowId: BEAN.kenya }]);
    expect(e?.itemId).toBe(ITEM.roast);
    expect(e?.column).toBe('項目の値');
  });
});

describe('シナリオ: 豆の表の行の示し方が決まっている', () => {
  it('行の番号はシートの行の番号で、見出しの行の次の2行目が最初の豆になる', () => {
    const s = baseSheets();
    patch(s.products, 2, { name: '' });
    const [e] = validateMenu(s);
    expect(e?.places).toEqual([{ row: 2, rowId: BEAN.ethiopia }]);
    expect(e?.message).toContain('豆 2行目');
  });
  it('豆の表の2番目の豆でも、シートの行の番号（5行目）で示す', () => {
    const s = baseSheets();
    patch(s.products, 5, { name: '' });
    expect(validateMenu(s)[0]?.places).toEqual([{ row: 5, rowId: BEAN.kenya }]);
  });
});

describe('シナリオ: 段階の値の境界は許される', () => {
  it.each([1, 5])('levels が 5 の項目「酸味」の値が %i のとき、誤りにならない', (value) => {
    const s = baseSheets();
    setValues(s, 5, { [ITEM.roast]: 4, [ITEM.acid]: value });
    expect(validateMenu(s)).toStrictEqual([]);
  });
});

// #97
describe('シナリオ: 段階評価の項目の値がないときは公開で知らせる', () => {
  it('表示する豆の項目の値に「焙煎度」の ID がないと、豆の行と項目名が誤りとして出る', () => {
    const s = baseSheets();
    setValues(s, 5, { [ITEM.acid]: 3 });
    const errors = validateMenu(s);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.places).toEqual([{ row: 5, rowId: BEAN.kenya }]);
    expect(errors[0]?.message).toBe('豆 5行目『ケニア』焙煎度が空です');
  });
});
