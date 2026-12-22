// T4-13（#164）。注文時の選択肢の操作（getOrderChoices、saveOrderChoice、reorderRows）とモジュールの操作一覧。
// 足したアイコンのテストは added-icons-save.test.ts、added-icons-rename-delete.test.ts に分けている。
// テストダブルの違い得る点: 先頭が ' の文字を、テストダブルは ' を除いて残す（本物は未確認）。本物の確認は U-4（#73）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ORDER_CHOICE, patch } from '../../../test/helpers/menu-fixtures';
import {
  CHOICE_TAB,
  ID_PATTERN,
  NOT_FOUND,
  call,
  choiceFields,
  choices,
  lastRow,
  newChoice,
  raw,
  saveChoice,
  setup,
  shown,
  writes,
  writtenTabs,
} from '../../../test/helpers/order-choices-icons';
import { MODULE_OPS, type RowTarget, type SaveRowData } from '../../shared/admin-api';
import * as mod from '../module';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('シナリオ: 注文時の選択肢の行を、受け取り方法と同じ形で読み書きする', () => {
  it('新しい行（id と revision が null）を足すと、行の ID が振られ、更新番号が 1 になり、末尾の行に書かれる。数は数、有効は真偽で書かれ、rewrittenTabs は空', () => {
    const gas = setup();
    const res = newChoice();
    expect(res).toMatchObject({ ok: true, data: { revision: 1, rewrittenTabs: [] } });
    const id = (res as { data: SaveRowData }).data.id;
    expect(id).toMatch(ID_PATTERN('o'));
    expect(shown(gas, CHOICE_TAB, 5, 'ID')).toBe(id);
    expect(shown(gas, CHOICE_TAB, 5, '選択肢の名前')).toBe('挽き方');
    expect(shown(gas, CHOICE_TAB, 5, '候補')).toBe('粗挽き');
    expect(raw(gas, CHOICE_TAB, 5, '料金')).toBe(30);
    expect(raw(gas, CHOICE_TAB, 5, '有効')).toBe(true);
    expect(shown(gas, CHOICE_TAB, 5, '更新番号')).toBe('1');
    expect(lastRow(gas, CHOICE_TAB)).toBe(5);
  });

  it('料金が null（無料）の行は、空のセルで書かれる（0 とは別）', () => {
    const gas = setup();
    expect(newChoice({ fee: null }).ok).toBe(true);
    expect(raw(gas, CHOICE_TAB, 5, '料金') ?? '').toBe('');
  });

  it('既存の行を直すと、その行だけが書き換わり、更新番号が 1 増える。有効を外す保存もできる', () => {
    const gas = setup();
    const res = saveChoice(ORDER_CHOICE.medium, { value: '中細挽き', fee: 80, enabled: false });
    expect(res).toEqual({
      ok: true,
      data: { id: ORDER_CHOICE.medium, revision: 1, rewrittenTabs: [] },
    });
    expect(shown(gas, CHOICE_TAB, 3, '候補')).toBe('中細挽き');
    expect(raw(gas, CHOICE_TAB, 3, '料金')).toBe(80);
    expect(raw(gas, CHOICE_TAB, 3, '有効')).toBe(false);
    expect(shown(gas, CHOICE_TAB, 3, '更新番号')).toBe('1');
    expect(shown(gas, CHOICE_TAB, 2, '候補')).toBe('豆のまま');
    expect(shown(gas, CHOICE_TAB, 2, '更新番号')).toBe('0');
    expect(writtenTabs(gas)).toEqual([CHOICE_TAB]);
  });

  it('getOrderChoices は全行を行の順に、無効の行も含めて返す', () => {
    setup();
    expect(choices().map((c) => [c.id, c.value, c.fee, c.enabled])).toEqual([
      [ORDER_CHOICE.plain, '豆のまま', null, true],
      [ORDER_CHOICE.medium, '中挽き', 50, true],
      [ORDER_CHOICE.fine, '細挽き', 50, false],
    ]);
  });

  it('getOrderChoices は、ID が空の行に ID を振り（短いロックの中で書く）、振った ID を返す', () => {
    const gas = setup((s) => patch(s.orderChoices, 3, { id: '' }));
    const rows = choices();
    expect(rows[1]!.id).toMatch(ID_PATTERN('o'));
    expect(shown(gas, CHOICE_TAB, 3, 'ID')).toBe(rows[1]!.id);
    expect(gas.lockCalls.length).toBeGreaterThan(0);
  });

  it('getOrderChoices は、空の ID がなければロックを取らず、何も書かない', () => {
    const gas = setup();
    expect(choices()).toHaveLength(3);
    expect(gas.lockCalls).toEqual([]);
    expect(gas.sheetWrites).toEqual([]);
  });

  it('getOrderChoices は、空の ID があってロックが取れなければ BUSY', () => {
    const gas = setup((s) => patch(s.orderChoices, 3, { id: '' }));
    gas.config.lockAcquired = false;
    expect(call('getOrderChoices', {})).toMatchObject({ ok: false, code: 'BUSY' });
  });

  it('料金が -1 の保存は、保存する行の誤りで INVALID にし、何も書かず、ロックも取らない', () => {
    const gas = setup();
    const res = saveChoice(ORDER_CHOICE.medium, { fee: -1 });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        { tab: CHOICE_TAB, column: '料金', places: [{ row: 3, rowId: ORDER_CHOICE.medium }] },
      ],
    });
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });

  it('料金が 0 の保存は保存できる（境界）', () => {
    const gas = setup();
    expect(saveChoice(ORDER_CHOICE.medium, { fee: 0 }).ok).toBe(true);
    expect(raw(gas, CHOICE_TAB, 3, '料金')).toBe(0);
  });

  it('同じ選択肢の名前の中で候補が重なる保存は、新しい行の ID の誤りで INVALID にする', () => {
    const gas = setup();
    const res = newChoice({ value: '中挽き' });
    expect(res).toMatchObject({ ok: false, code: 'INVALID', errors: [{ tab: CHOICE_TAB }] });
    const rowId = (res as { errors: { places: { rowId: string }[] }[] }).errors[0]!.places[0]!
      .rowId;
    expect(rowId).toMatch(ID_PATTERN('o'));
    expect(gas.sheetWrites).toEqual([]);
  });

  it('保存する行に関わらない前からの誤り（ほかの行の候補の重なり）は、保存を止めない', () => {
    setup((s) => patch(s.orderChoices, 4, { value: '中挽き' }));
    expect(saveChoice(ORDER_CHOICE.plain, { value: '豆のまま', fee: null }).ok).toBe(true);
  });

  it('読んだ後に別の保存があれば、保存せず CONFLICT で、今の更新番号を行の ID を鍵にして返す', () => {
    const gas = setup((s) => patch(s.orderChoices, 3, { revision: 4 }));
    const res = saveChoice(ORDER_CHOICE.medium, { fee: 999 }, 3);
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect((res as { currentRevisions: unknown }).currentRevisions).toEqual({
      [ORDER_CHOICE.medium]: 4,
    });
    expect(writes(gas)).toEqual([]);
  });

  it('ロックが取れなければ、保存も並び替えも、何も書かずに BUSY', () => {
    const gas = setup();
    const targets = choices().map((c) => ({ id: c.id, revision: c.revision }));
    gas.config.lockAcquired = false;
    for (const res of [
      saveChoice(ORDER_CHOICE.medium),
      newChoice(),
      call('reorderRows', {
        tab: CHOICE_TAB,
        before: targets,
        after: targets.map((t) => t.id).reverse(),
      }),
    ]) {
      expect(res).toMatchObject({ ok: false, code: 'BUSY' });
    }
    expect(writes(gas)).toEqual([]);
  });

  it('保存先の行が0行なら INVALID（places は空、column は null）で書かない', () => {
    const gas = setup();
    expect(saveChoice('o0000000z')).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: CHOICE_TAB, places: [], column: null, message: NOT_FOUND(CHOICE_TAB) }],
    });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('保存先の行が2行以上なら INVALID（重なる行すべて、column は ID）で書かない', () => {
    const gas = setup((s) => patch(s.orderChoices, 3, { id: ORDER_CHOICE.plain }));
    expect(saveChoice(ORDER_CHOICE.plain)).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: CHOICE_TAB,
          places: [
            { row: 2, rowId: ORDER_CHOICE.plain },
            { row: 3, rowId: ORDER_CHOICE.plain },
          ],
          column: 'ID',
          message:
            '保存できませんでした。注文時の選択肢 2行目と3行目の ID が重なっています。PC でスプレッドシートの「非表示のシートを表示」から注文時の選択肢タブを開き、増えた方の行の ID を消してから、もう一度操作してください。',
        },
      ],
    });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('fields の形の誤り（型の違いと欠け）は BAD_REQUEST で、何も書かない', () => {
    const gas = setup();
    const bad = [
      { name: 1, value: 'a', fee: 0, enabled: true },
      { name: 'a', value: 1, fee: 0, enabled: true },
      { name: 'a', value: 'b', fee: '30', enabled: true },
      { name: 'a', value: 'b', fee: 0, enabled: 'yes' },
      { name: 'a', value: 'b', fee: 0 },
      null,
      'x',
    ];
    for (const fields of bad) {
      expect(call('saveOrderChoice', { id: null, revision: null, fields })).toMatchObject({
        ok: false,
        code: 'BAD_REQUEST',
      });
    }
    expect(call('saveOrderChoice', null)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(
      call('saveOrderChoice', { id: null, revision: 0, fields: choiceFields() }),
    ).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(
      call('saveOrderChoice', { id: ORDER_CHOICE.plain, revision: null, fields: choiceFields() }),
    ).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(gas.sheetWrites).toEqual([]);
  });

  describe('並び替え', () => {
    const targetsOf = (rows: { id: string; revision: number }[]): RowTarget[] =>
      rows.map((r) => ({ id: r.id, revision: r.revision }));

    it('注文時の選択肢を、全行の ID の並びと更新番号がすべて一致するときだけ並び替え、更新番号は上げない', () => {
      const gas = setup((s) => patch(s.orderChoices, 3, { revision: 5 }));
      const before = targetsOf(choices());
      const after = before.map((t) => t.id).reverse();
      expect(call('reorderRows', { tab: CHOICE_TAB, before, after })).toEqual({
        ok: true,
        data: { order: after },
      });
      expect([2, 3, 4].map((r) => shown(gas, CHOICE_TAB, r, 'ID'))).toEqual(after);
      expect(shown(gas, CHOICE_TAB, 3, '更新番号')).toBe('5');
      expect(writtenTabs(gas)).toEqual([CHOICE_TAB]);
    });

    it('更新番号が違えば CONFLICT で、並びを変えない', () => {
      const gas = setup((s) => patch(s.orderChoices, 3, { revision: 5 }));
      const before = targetsOf(choices()).map((t) =>
        t.id === ORDER_CHOICE.medium ? { ...t, revision: 4 } : t,
      );
      const res = call('reorderRows', {
        tab: CHOICE_TAB,
        before,
        after: before.map((t) => t.id).reverse(),
      });
      expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
      expect([2, 3, 4].map((r) => shown(gas, CHOICE_TAB, r, 'ID'))).toEqual([
        ORDER_CHOICE.plain,
        ORDER_CHOICE.medium,
        ORDER_CHOICE.fine,
      ]);
    });
  });
});

describe('モジュールの操作の一覧', () => {
  it('adminOps に、このタスクの5つの操作があり、どれも操作の一覧 MODULE_OPS にある', () => {
    for (const op of [
      'getOrderChoices',
      'saveOrderChoice',
      'listAddedIcons',
      'saveAddedIcon',
      'deleteAddedIcon',
    ]) {
      expect(mod.adminOps).toContain(op);
      expect(MODULE_OPS as readonly string[]).toContain(op);
    }
  });

  it('注文時の選択肢の行を消す操作は、adminOps にない', () => {
    expect(mod.adminOps.some((o) => /^delete.*OrderChoice/.test(o))).toBe(false);
  });
});
