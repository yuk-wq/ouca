// T4-5（#30）。表示設定の判断の純粋関数（display.ts）。行の配列を受け取り、GAS の API を呼ばない。ダミーデータだけを使う。
import { describe, expect, it } from 'vitest';
import { ITEM, baseSheets, patch, addRow } from '../../../test/helpers/menu-fixtures';
import {
  diffOptions,
  groupRenameTargets,
  itemRenameTargets,
  needsOptionColumn,
  rewriteOptionValues,
  rewritesOthers,
} from './display';

describe('シナリオ: 選択式の項目（単一選択）を追加すると、関係するタブに一度にできる（選択肢タブに列が要る種類）', () => {
  it.each([
    ['選択式（単一選択）', true],
    ['選択式（複数選択）', true],
    ['有無', false],
    ['段階評価', false],
    ['', false],
  ])('種類「%s」は、選択肢タブの列が要るか: %s', (kind, expected) => {
    expect(needsOptionColumn(kind)).toBe(expected);
  });
});

describe('シナリオ: 項目の名前を変えると、関係するタブの名前がそろって変わる（書き換える行の算出）', () => {
  const sheets = () => {
    const s = baseSheets();
    // 区分け: 3行目 焙煎度、4行目 焙煎度。絞り込み: 2行目 味わい、4行目 焙煎度。並べ替え: 3行目 焙煎度
    return s;
  };

  it('旧い項目名を使う区分け、絞り込み、並べ替えの行の番号と、選択肢タブの列の番号を返す', () => {
    expect(itemRenameTargets(sheets(), '焙煎度')).toEqual({
      optionColumn: null,
      bands: [3, 4],
      filters: [4],
      sorts: [3],
    });
    expect(itemRenameTargets(sheets(), '味わい')).toEqual({
      optionColumn: 1,
      bands: [],
      filters: [2],
      sorts: [],
    });
  });

  it('名前の前後の空白は、読み取りと同じに無視して照らす', () => {
    const s = sheets();
    patch(s.bands, 3, { item: ' 焙煎度　' });
    expect(itemRenameTargets(s, '焙煎度').bands).toEqual([3, 4]);
  });

  it('どれにも使われていない名前は、すべて空', () => {
    expect(itemRenameTargets(sheets(), 'ない名前')).toEqual({
      optionColumn: null,
      bands: [],
      filters: [],
      sorts: [],
    });
  });

  it('元の名前が空のときと、同じ名前の項目の行がほかにもあるときは、ほかのタブを書き換えない（false）', () => {
    const s = sheets();
    expect(rewritesOthers(s.items, ITEM.acid, '酸味')).toBe(true);
    expect(rewritesOthers(s.items, ITEM.acid, '')).toBe(false);
    expect(rewritesOthers(s.items, ITEM.acid, '　')).toBe(false);
    addRow(s.items, 7, { ...s.items.rows[1]!, id: 'i7a8b9c1d' });
    expect(rewritesOthers(s.items, ITEM.acid, '酸味')).toBe(false);
    expect(rewritesOthers(s.items, 'i7a8b9c1d', '酸味')).toBe(false);
  });
});

describe('シナリオ: グループの名前を変えると、該当の項目の行と絞り込みの対象が書き換わる（書き換える行の算出）', () => {
  it('グループが from の項目の行と、対象が from の絞り込みの行の番号を返す', () => {
    const s = baseSheets();
    addRow(s.filters, 3, {
      id: 'f3z4x5c6v',
      label: 'バランス',
      target: '味のバランス',
      enabled: true,
      revision: 0,
    });
    expect(groupRenameTargets(s.items, s.filters, '味のバランス')).toEqual({
      items: [3],
      filters: [3],
    });
    expect(groupRenameTargets(s.items, s.filters, 'ない')).toEqual({ items: [], filters: [] });
  });
});

describe('シナリオ: 選択式の項目の選択肢の名前を変えられる、削除できる（候補の差分）', () => {
  it('previousName が今の候補にあり name と違えば名前の変更。今の候補のうちどの previousName にも出ないものは消した候補。新しい候補（null）はどちらでもない', () => {
    expect(
      diffOptions(
        ['ナッツ', 'フルーティ', 'ビター'],
        [
          { name: 'ビター', previousName: 'ビター' },
          { name: '香ばしい', previousName: 'ナッツ' },
          { name: '新しい', previousName: null },
        ],
      ),
    ).toEqual({ renames: [{ from: 'ナッツ', to: '香ばしい' }], removed: ['フルーティ'] });
  });

  it('並べ替えだけなら、名前の変更も消した候補もない', () => {
    expect(
      diffOptions(
        ['a', 'b'],
        [
          { name: 'b', previousName: 'b' },
          { name: 'a', previousName: 'a' },
        ],
      ),
    ).toEqual({ renames: [], removed: [] });
  });
});

describe('シナリオ: 選択式の項目の選択肢の名前を変えられる、削除できる（豆の項目の値の書き換え）', () => {
  const renames = [{ from: 'ナッツ', to: '香ばしい' }];

  it('配列の中の旧い名前を新しい名前にし、順番とほかの値は変えない', () => {
    expect(
      rewriteOptionValues(
        { [ITEM.taste]: ['ナッツ', 'ビター'], [ITEM.roast]: 4 },
        ITEM.taste,
        renames,
        [],
      ),
    ).toEqual({ [ITEM.taste]: ['香ばしい', 'ビター'], [ITEM.roast]: 4 });
  });

  it('消した候補は配列から外す', () => {
    expect(
      rewriteOptionValues(
        { [ITEM.taste]: ['ナッツ', 'フルーティ'] },
        ITEM.taste,
        [],
        ['フルーティ'],
      ),
    ).toEqual({ [ITEM.taste]: ['ナッツ'] });
  });

  it('値が空になった単一選択も、誤りにならないので、空の配列かキーなしのどちらかで、消した候補は残らない', () => {
    const out = rewriteOptionValues({ [ITEM.origin]: ['ブラジル'] }, ITEM.origin, [], ['ブラジル']);
    expect(out).not.toBeNull();
    expect((out as Record<string, unknown>)[ITEM.origin] ?? []).toEqual([]);
  });

  it('前後の空白（全角を含む）を取り除いて候補と比べる', () => {
    expect(rewriteOptionValues({ [ITEM.taste]: [' ナッツ　'] }, ITEM.taste, renames, [])).toEqual({
      [ITEM.taste]: ['香ばしい'],
    });
  });

  it('その項目の値が変わらないときは null（豆の行を書き換えない）。キーがない、別の項目、形が違う値も null', () => {
    expect(rewriteOptionValues({ [ITEM.taste]: ['ビター'] }, ITEM.taste, renames, [])).toBeNull();
    expect(rewriteOptionValues({}, ITEM.taste, renames, [])).toBeNull();
    expect(rewriteOptionValues({ [ITEM.origin]: ['ナッツ'] }, ITEM.taste, renames, [])).toBeNull();
    expect(rewriteOptionValues({ [ITEM.taste]: 'ナッツ' }, ITEM.taste, renames, [])).toBeNull();
    expect(rewriteOptionValues({ [ITEM.taste]: ['ナッツ'] }, ITEM.taste, [], [])).toBeNull();
  });

  it('__proto__ などのキーでも、オブジェクトの型を壊さない', () => {
    const current = JSON.parse(
      '{"__proto__": ["ナッツ"], "' + ITEM.taste + '": ["ナッツ"]}',
    ) as Record<string, unknown>;
    const out = rewriteOptionValues(current, ITEM.taste, renames, []) as Record<string, unknown>;
    expect(out[ITEM.taste]).toEqual(['香ばしい']);
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
  });
});
