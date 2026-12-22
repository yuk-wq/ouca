// T4-8（#60）。豆の値の書式・型・項目の値の保存/削除/未知キー/不正 JSON（products.test.ts から分割）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ITEM, patch } from '../../../test/helpers/menu-fixtures';
import {
  PRODUCT_TAB,
  col,
  flags,
  rawCell,
  rowOfBean,
  save,
  setup,
  shown,
  text,
  valuesInSheet,
  writes,
} from '../../../test/helpers/products-ops';
import { beanId } from '../../../test/helpers/publish-book';
import type { ProductFields } from '../../shared/admin-api';
import type { MenuSheets } from '../../shared/menu/types';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('シナリオアウトライン: 管理画面から書く文字の欄は、数式や日付にならない', () => {
  it.each(['=1+1', '2026/11/28', '+81'])(
    "豆の名前に %s を入れて保存すると、先頭に ' を付けた文字として書かれる",
    (input) => {
      const gas = setup();
      const res = save(1, { name: input, tags: input, description: input });
      expect(res.ok).toBe(true);
      const sent = gas.writtenValues.flatMap((w) => w.values.flat());
      expect(sent.filter((v) => v === `'${input}`)).toHaveLength(3);
      expect(sent).not.toContain(input);
      expect(gas.tab(PRODUCT_TAB)!.formula(rowOfBean(1), col(gas, '名前'))).toBe('');
    },
  );

  it("空の文字は空のまま書く（先頭に ' を付けない）", () => {
    const gas = setup((s) => patch(s.products, 2, { description: 'あった説明' }));
    save(1, { description: '' });
    expect(rawCell(gas, 1, '説明') ?? '').toBe('');
  });

  it("項目の値の JSON の文字も、先頭に ' を付けて書く", () => {
    const gas = setup();
    save(1, { values: { [ITEM.roast]: 5 } });
    const sent = gas.writtenValues.flatMap((w) => w.values.flat());
    expect(sent.some((v) => typeof v === 'string' && /^'\{/.test(v))).toBe(true);
  });
});

describe('シナリオ: 数の欄とチェックボックスの欄は、数と真偽で書かれる', () => {
  it('価格は数、チェックボックスは真偽、有無の項目の値は JSON の真偽でシートに書かれる', () => {
    const gas = setup();
    const res = save(1, {
      price100g: 1200,
      visible: true,
      soldOut: true,
      isNew: true,
      values: { [ITEM.organic]: true },
    });
    expect(res.ok).toBe(true);
    expect(rawCell(gas, 1, '100g価格')).toBe(1200);
    for (const header of ['表示', '取扱終了', '売り切れ', 'NEW']) {
      expect(typeof rawCell(gas, 1, header), header).toBe('boolean');
    }
    expect(valuesInSheet(gas, 1)).toEqual({
      [ITEM.roast]: 4,
      [ITEM.acid]: 3,
      [ITEM.organic]: true,
    });
  });

  it('価格が空（null）なら、セルは空になる', () => {
    const gas = setup((s) => patch(s.products, 2, { price100g: 900 }));
    save(1, { price100g: null });
    expect(shown(gas, 1, '100g価格')).toBe('');
  });
});

describe('シナリオ: 豆の保存は送った項目の値だけを書き換える', () => {
  it('焙煎度の値だけを送ると、焙煎度は書き換わり、味わいは残る', () => {
    const gas = setup((s) =>
      patch(s.products, 2, {
        valuesText: JSON.stringify({ [ITEM.roast]: 3, [ITEM.acid]: 3, [ITEM.taste]: ['ナッツ'] }),
      }),
    );
    expect(save(1, { values: { [ITEM.roast]: 5 } }).ok).toBe(true);
    expect(valuesInSheet(gas, 1)).toEqual({
      [ITEM.roast]: 5,
      [ITEM.acid]: 3,
      [ITEM.taste]: ['ナッツ'],
    });
  });
});

describe('シナリオ: null を送った項目の値は消える', () => {
  it('味わいに null を送ると、項目の値から味わいのキーが消える', () => {
    const gas = setup((s) =>
      patch(s.products, 2, {
        valuesText: JSON.stringify({ [ITEM.roast]: 3, [ITEM.acid]: 3, [ITEM.taste]: ['ナッツ'] }),
      }),
    );
    expect(save(1, { values: { [ITEM.taste]: null } }).ok).toBe(true);
    const values = valuesInSheet(gas, 1);
    expect(values).toEqual({ [ITEM.roast]: 3, [ITEM.acid]: 3 });
    expect(ITEM.taste in values).toBe(false);
  });
});

describe('シナリオ: 項目タブにない ID のキーは保存しない', () => {
  it('項目タブにない ID「i9z9z9z9z」のキーは書かれず、ほかのキーは保存される', () => {
    const gas = setup();
    expect(save(1, { values: { i9z9z9z9z: 7, [ITEM.roast]: 6 } }).ok).toBe(true);
    const values = valuesInSheet(gas, 1);
    expect('i9z9z9z9z' in values).toBe(false);
    expect(values[ITEM.roast]).toBe(6);
  });

  it('__proto__、constructor のキーを送っても、書かれず、プロトタイプも変わらない', () => {
    const gas = setup();
    const values = JSON.parse(
      `{"__proto__":{"polluted":true},"constructor":1,"${ITEM.roast}":6}`,
    ) as ProductFields['values'];
    expect(save(1, { values }).ok).toBe(true);
    expect(Object.keys(valuesInSheet(gas, 1)).sort()).toEqual([ITEM.acid, ITEM.roast].sort());
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('項目タブにない ID のキーが、シートの項目の値にすでにあっても、書き換えずに残す', () => {
    const gas = setup((s) =>
      patch(s.products, 2, {
        valuesText: JSON.stringify({ [ITEM.roast]: 4, [ITEM.acid]: 3, i9z9z9z9z: 1 }),
      }),
    );
    save(1, { values: { [ITEM.roast]: 5 } });
    expect(valuesInSheet(gas, 1)).toEqual({ [ITEM.roast]: 5, [ITEM.acid]: 3, i9z9z9z9z: 1 });
  });
});

describe('項目の値のセルが JSON として読めない豆の保存（admin-api.md §2 に書く決定）', () => {
  const broken = '{"i2r4t6y8u":4,';
  const brokenBean = (s: MenuSheets) => patch(s.products, 2, { valuesText: broken });

  it.each([
    ['閉じていない', '{"i2r4t6y8u":4,'],
    ['配列', '[4,3]'],
    ['数', '4'],
    ['null', 'null'],
  ])(
    '%s: saveProduct は書かずに INVALID。誤りの文言と場所は validation.md §2.7 と同じ',
    (_n, cell) => {
      const gas = setup((s) => patch(s.products, 2, { valuesText: cell }));
      const res = save(1, { name: 'エチオピア2' });
      expect(res).toMatchObject({
        ok: false,
        code: 'INVALID',
        errors: [
          {
            tab: '豆',
            places: [{ row: 2, rowId: beanId(1) }],
            column: '項目の値',
            message: '豆 2行目『エチオピア2』項目の値が JSON の形になっていません',
          },
        ],
      });
      expect(writes(gas)).toEqual([]);
      expect(gas.lockCalls).toEqual([]);
    },
  );

  it('文言の名前は、保存前のシートの豆の名前ではなく、保存しようとした名前でもなく、validateMenu の誤りと同じ', () => {
    setup(brokenBean);
    const res = save(1);
    expect((res as any).errors[0].message).toBe(
      '豆 2行目『エチオピア』項目の値が JSON の形になっていません',
    );
  });

  it('setProductFlags も同じ規則（validation.md §3）で止め、項目の値のセルはそのまま残る', () => {
    const gas = setup(brokenBean);
    const res = flags(1, { soldOut: true });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ column: '項目の値', places: [{ row: 2, rowId: beanId(1) }] }],
    });
    expect(text(gas, 1, '項目の値')).toBe(broken);
    expect(shown(gas, 1, '売り切れ')).toBe('FALSE');
    expect(writes(gas)).toEqual([]);
  });

  it('セルが空、または空白だけなら、{} として扱い、止めない', () => {
    const gas = setup((s) => patch(s.products, 2, { valuesText: '　 ' }));
    const res = save(1, { values: { [ITEM.roast]: 4, [ITEM.acid]: 3 } });
    expect(res.ok).toBe(true);
    expect(valuesInSheet(gas, 1)).toEqual({ [ITEM.roast]: 4, [ITEM.acid]: 3 });
  });
});
