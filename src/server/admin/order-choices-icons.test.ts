// T4-13（#164）。注文時の選択肢の操作（getOrderChoices、reorderRows）とモジュールの操作一覧。
// 足したアイコンのテストは added-icons-save.test.ts、added-icons-rename-delete.test.ts に分けている。
// テストダブルの違い得る点: 先頭が ' の文字を、テストダブルは ' を除いて残す（本物は未確認）。本物の確認は U-4（#73）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ORDER_CHOICE, patch } from '../../../test/helpers/menu-fixtures';
import {
  CHOICE_TAB,
  ID_PATTERN,
  call,
  choices,
  setup,
  shown,
  writes,
  writtenTabs,
} from '../../../test/helpers/order-choices-icons';
import { MODULE_OPS, type RowTarget } from '../../shared/admin-api';
import * as mod from '../module';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('注文時の選択肢の読み出しと並び替え（保存は order-choices-save.test.ts）', () => {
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

  it('ロックが取れなければ、並び替えは何も書かずに BUSY', () => {
    const gas = setup();
    const targets = choices().map((c) => ({ id: c.id, revision: c.revision }));
    gas.config.lockAcquired = false;
    const res = call('reorderRows', {
      tab: CHOICE_TAB,
      before: targets,
      after: targets.map((t) => t.id).reverse(),
    });
    expect(res).toMatchObject({ ok: false, code: 'BUSY' });
    expect(writes(gas)).toEqual([]);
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
      'saveOrderChoices',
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
