// T4-10（#161）。保存先の行が見つからない・重複・入力の形の検証（categories-ops.test.ts から分割）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CATEGORY_TAB,
  DELIVERY_TAB,
  NOT_FOUND,
  call,
  categories,
  categoryFields,
  col,
  deliveries,
  setup,
  shown,
  writtenTabs,
} from '../../../test/helpers/categories-ops';
import { CATEGORY, DELIVERY, patch } from '../../../test/helpers/menu-fixtures';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('シナリオ: 保存先のカテゴリの行が0行か2行以上なら、保存せずに知らせる', () => {
  it('0行: places が空で column が null の INVALID。書かず、ロックも取らない', () => {
    const gas = setup();
    const res = call('saveCategory', {
      id: 'c99999999',
      revision: 0,
      fields: categoryFields(CATEGORY.special),
    });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: 'カテゴリ', places: [], column: null, message: NOT_FOUND('カテゴリ') }],
    });
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });

  it('2行以上: 重なっている行（タブと行番号）をすべて知らせ、書かない', () => {
    const gas = setup((s) => patch(s.categories, 4, { id: CATEGORY.standard }));
    const res = call('saveCategory', {
      id: CATEGORY.standard,
      revision: 0,
      fields: categoryFields(CATEGORY.special),
    });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: 'カテゴリ',
          places: [
            { row: 2, rowId: CATEGORY.standard },
            { row: 4, rowId: CATEGORY.standard },
          ],
          column: 'ID',
          message:
            '保存できませんでした。カテゴリ 2行目と4行目の ID が重なっています。PC でスプレッドシートの「非表示のシートを表示」からカテゴリタブを開き、増えた方の行の ID を消してから、もう一度操作してください。',
        },
      ],
    });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('受け取り方法も同じ。0行は受け取り方法タブ、2行以上は受け取り方法の重なった行を知らせる', () => {
    const gas = setup((s) => patch(s.deliveries, 3, { id: DELIVERY.hand }));
    const fields = {
      name: '郵送',
      fee: 300,
      freeShippingFrom: null,
      description: '',
      enabled: true,
    };
    expect(call('saveDelivery', { id: 'd99999999', revision: 0, fields })).toMatchObject({
      code: 'INVALID',
      errors: [
        { tab: '受け取り方法', places: [], column: null, message: NOT_FOUND('受け取り方法') },
      ],
    });
    expect(call('saveDelivery', { id: DELIVERY.hand, revision: 0, fields })).toMatchObject({
      code: 'INVALID',
      errors: [
        {
          tab: '受け取り方法',
          places: [
            { row: 2, rowId: DELIVERY.hand },
            { row: 3, rowId: DELIVERY.hand },
          ],
          column: 'ID',
          message:
            '保存できませんでした。受け取り方法 2行目と3行目の ID が重なっています。PC でスプレッドシートの「非表示のシートを表示」から受け取り方法タブを開き、増えた方の行の ID を消してから、もう一度操作してください。',
        },
      ],
    });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('検証の後でロックを取る前に別の処理が行を複写していたら、ロックの中の確認で見つけて書かない', () => {
    const gas = setup();
    const fields = categoryFields(CATEGORY.special, { price100g: 777 });
    const lock = LockService.getScriptLock();
    const real = lock.tryLock.bind(lock);
    vi.spyOn(lock, 'tryLock').mockImplementation((ms: number) => {
      const sheet = SpreadsheetApp.getActive()!.getSheetByName(CATEGORY_TAB)!;
      sheet.getRange(5, col(gas, CATEGORY_TAB, 'ID')).setValue(CATEGORY.special);
      sheet.getRange(5, col(gas, CATEGORY_TAB, '名前')).setValue('複写');
      return real(ms);
    });
    vi.spyOn(LockService, 'getScriptLock').mockReturnValue(lock);
    gas.resetRecords();
    const res = call('saveCategory', { id: CATEGORY.special, revision: 0, fields });
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    expect(shown(gas, CATEGORY_TAB, 3, '100g価格')).toBe('600');
  });
});

describe('入力の形（admin(ctx, request) の args）', () => {
  const catFields = {
    name: 'X',
    price100g: 100,
    decaf: false,
    icon: '',
    description: '',
    discontinued: false,
  };
  const delFields = { name: 'X', fee: 100, freeShippingFrom: null, description: '', enabled: true };

  it.each<[string, unknown]>([
    ['args がない', undefined],
    ['fields がない', { id: CATEGORY.special, revision: 0 }],
    ['fields が null', { id: CATEGORY.special, revision: 0, fields: null }],
    ['id だけ null', { id: null, revision: 0, fields: catFields }],
    ['revision だけ null', { id: CATEGORY.special, revision: null, fields: catFields }],
    ['revision が文字', { id: CATEGORY.special, revision: '0', fields: catFields }],
    ['revision が負', { id: CATEGORY.special, revision: -1, fields: catFields }],
    ['id が数', { id: 5, revision: 0, fields: catFields }],
    ['名前が文字でない', { id: CATEGORY.special, revision: 0, fields: { ...catFields, name: 5 } }],
    [
      '価格が文字',
      { id: CATEGORY.special, revision: 0, fields: { ...catFields, price100g: '100' } },
    ],
    ['価格が NaN', { id: CATEGORY.special, revision: 0, fields: { ...catFields, price100g: NaN } }],
    [
      'デカフェが文字',
      { id: CATEGORY.special, revision: 0, fields: { ...catFields, decaf: 'yes' } },
    ],
    [
      '取扱終了がない',
      { id: CATEGORY.special, revision: 0, fields: { ...catFields, discontinued: undefined } },
    ],
  ])('saveCategory: %s は、書かずに BAD_REQUEST', (_name, args) => {
    const gas = setup();
    expect(call('saveCategory', args)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });

  it.each<[string, unknown]>([
    ['args がない', undefined],
    ['fields がない', { id: DELIVERY.post, revision: 0 }],
    ['id だけ null', { id: null, revision: 0, fields: delFields }],
    ['料金が文字', { id: DELIVERY.post, revision: 0, fields: { ...delFields, fee: '100' } }],
    [
      '送料無料になる豆代が文字',
      { id: DELIVERY.post, revision: 0, fields: { ...delFields, freeShippingFrom: '3000' } },
    ],
    [
      '送料無料になる豆代が NaN',
      { id: DELIVERY.post, revision: 0, fields: { ...delFields, freeShippingFrom: NaN } },
    ],
    [
      '送料無料になる豆代が無限大',
      { id: DELIVERY.post, revision: 0, fields: { ...delFields, freeShippingFrom: Infinity } },
    ],
    [
      '送料無料になる豆代の欄がない',
      {
        id: DELIVERY.post,
        revision: 0,
        fields: { name: 'X', fee: 1, description: '', enabled: true },
      },
    ],
    ['有効が文字', { id: DELIVERY.post, revision: 0, fields: { ...delFields, enabled: 'TRUE' } }],
  ])('saveDelivery: %s は、書かずに BAD_REQUEST', (_name, args) => {
    const gas = setup();
    expect(call('saveDelivery', args)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });

  it('料金が null（空）の保存は形として受け、料金が空の誤り（INVALID）にする', () => {
    setup();
    expect(
      call('saveDelivery', { id: DELIVERY.post, revision: 0, fields: { ...delFields, fee: null } }),
    ).toMatchObject({ code: 'INVALID' });
  });

  it('reorderRows の tab がカテゴリ、受け取り方法のときの before、after の形の誤りは BAD_REQUEST', () => {
    const gas = setup();
    for (const tab of [CATEGORY_TAB, DELIVERY_TAB]) {
      const rows = tab === CATEGORY_TAB ? categories() : deliveries();
      const same = rows.map((r) => ({ id: r.id, revision: r.revision }));
      // 形が正しければ、このタブは受け付ける（タブの名前で BAD_REQUEST になっているのではない）
      expect(call('reorderRows', { tab, before: same, after: same.map((t) => t.id) }).ok).toBe(
        true,
      );
      for (const args of [
        { tab, before: 'x', after: [] },
        { tab, before: [{ id: 'x' }], after: ['x'] },
        { tab, before: [{ id: 'x', revision: 0 }], after: 'x' },
        { tab, before: [{ id: 'x', revision: 0 }], after: [1] },
      ]) {
        expect(call('reorderRows', args)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
      }
    }
    expect(writtenTabs(gas)).toEqual([CATEGORY_TAB, DELIVERY_TAB].sort());
  });
});
