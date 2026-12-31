// T4-8（#60）。更新番号競合・ロックと再読込・0行/2行以上・空更新番号・入力形・保存前検証（products.test.ts から分割）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ITEM, patch } from '../../../test/helpers/menu-fixtures';
import {
  ID_PATTERN,
  PRODUCT_TAB,
  V,
  call,
  col,
  fieldsOf,
  flags,
  productsOf,
  rawCell,
  rowOfBean,
  save,
  setup,
  shown,
  targetsOf,
  text,
  writes,
} from '../../../test/helpers/products-ops';
import { beanId, cellOf } from '../../../test/helpers/publish-book';
import { ctxOf } from '../../../test/helpers/sheet-book';
import type { ModuleContext } from '../../loader/contract';
import type { SaveRowData } from '../../shared/admin-api';
import type { MenuSheets } from '../../shared/menu/types';
import type { ProductRow } from '../../shared/types';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('シナリオ: 読んだ後に別の保存があれば、保存せずに知らせる', () => {
  it('読んだときの更新番号が3で、シートの更新番号が4なら、CONFLICT で今の更新番号を返し、書かない', () => {
    const gas = setup((s) => patch(s.products, 2, { revision: 4 }));
    const res = flags(1, { soldOut: true }, 3);
    expect(res).toMatchObject({
      ok: false,
      code: 'CONFLICT',
      currentRevisions: { [beanId(1)]: 4 },
    });
    expect(writes(gas)).toEqual([]);
    expect(shown(gas, 1, '売り切れ')).toBe('FALSE');
  });

  it('saveProduct も同じ。更新番号が同じなら保存でき、更新番号は 4 になる', () => {
    const gas = setup((s) => patch(s.products, 2, { revision: 3 }));
    expect(save(1, { name: 'エチオピア2' }, 2)).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(save(1, { name: 'エチオピア2' }, 3)).toMatchObject({ ok: true, data: { revision: 4 } });
    expect(shown(gas, 1, '更新番号')).toBe('4');
  });
});

describe('シナリオ: 保存は、ロックを取り、更新番号を読み直して比べ、書いてからロックを外す', () => {
  it('検証の読み取りはロックの外、ロックを取った後に更新番号を読み直し、書き、flush してからロックを外す', () => {
    const gas = setup();
    expect(flags(1, { soldOut: true }).ok).toBe(true);
    const ev = gas.events;
    const lockAt = ev.indexOf('lock:tryLock');
    const releaseAt = ev.indexOf('lock:releaseLock');
    const firstRead = ev.indexOf('read:豆');
    const writeAt = ev.map((e, i) => (e.startsWith('sheet:豆:set') ? i : -1)).filter((i) => i >= 0);
    const flushAt = ev.indexOf('flush');
    expect(firstRead).toBeGreaterThanOrEqual(0);
    expect(firstRead).toBeLessThan(lockAt);
    expect(ev.slice(lockAt, writeAt[0]).includes('read:豆')).toBe(true);
    expect(writeAt.every((i) => i > lockAt && i < flushAt)).toBe(true);
    expect(flushAt).toBeLessThan(releaseAt);
    expect(ev.filter((e) => e === 'lock:tryLock')).toHaveLength(1);
    expect(
      ev.slice(releaseAt + 1).filter((e) => e.startsWith('sheet:') && e.includes(':set')),
    ).toEqual([]);
  });

  it('書く途中で例外になっても、ロックを外す前に flush が呼ばれ、例外は呼び出し元へ伝わる（FAILED にするのはローダー）', () => {
    const gas = setup();
    const real = ctxOf(V);
    const failing = {
      ...real,
      spreadsheet: new Proxy(real.spreadsheet, {
        get(target, prop, receiver) {
          const value = Reflect.get(target, prop, receiver);
          if (prop !== 'getSheetByName')
            return typeof value === 'function' ? value.bind(target) : value;
          return (name: string) => {
            const sheet = target.getSheetByName(name);
            if (!sheet) return sheet;
            return new Proxy(sheet, {
              get(s, p) {
                const v = Reflect.get(s, p, s);
                if (p !== 'getRange') return typeof v === 'function' ? v.bind(s) : v;
                return (...a: unknown[]) =>
                  new Proxy((v as (...x: unknown[]) => object).apply(s, a), {
                    get(r, q) {
                      const rv = Reflect.get(r, q, r);
                      if (typeof q === 'string' && q.startsWith('set')) {
                        return () => {
                          throw new Error('write failed');
                        };
                      }
                      return typeof rv === 'function' ? rv.bind(r) : rv;
                    },
                  });
              },
            });
          };
        },
      }),
    } as ModuleContext;
    expect(() =>
      call('setProductFlags', { id: beanId(1), revision: 0, flags: { soldOut: true } }, failing),
    ).toThrow('write failed');
    const ev = gas.events;
    expect(ev.indexOf('lock:tryLock')).toBeGreaterThanOrEqual(0);
    expect(ev.indexOf('flush')).toBeGreaterThan(ev.indexOf('lock:tryLock'));
    expect(ev.indexOf('flush')).toBeLessThan(ev.indexOf('lock:releaseLock'));
  });

  it('検証で止まる保存は、ロックを取らない（検証はロックの外）', () => {
    const gas = setup();
    expect(save(1, { name: '' })).toMatchObject({ code: 'INVALID' });
    expect(gas.lockCalls).toEqual([]);
  });

  it('返り値は JSON にできる（どの操作も、成功と拒否の両方）', () => {
    setup();
    const results = [
      call('listProducts', {}),
      flags(1, { soldOut: true }),
      flags(1, { soldOut: true }, 0),
      save(2),
      call('reorderRows', {
        tab: '豆',
        before: targetsOf(),
        after: targetsOf()
          .map((t) => t.id)
          .reverse(),
      }),
      call('reorderRows', { tab: '豆', before: [], after: ['x'] }),
    ];
    for (const r of results) {
      const json = JSON.stringify(r);
      expect(typeof json).toBe('string');
      expect(JSON.parse(json)).toEqual(r);
    }
  });
});

describe('シナリオ: ロックが取れなければ保存せず、拒否する', () => {
  it('別の処理がロックを持っていると、BUSY で拒否し、何も書かない', () => {
    const gas = setup();
    const target = fieldsOf(beanId(1));
    const created = { ...target, name: '新しい豆' };
    gas.config.lockAcquired = false;
    for (const res of [
      call('saveProduct', { id: beanId(1), revision: 0, fields: target }),
      call('saveProduct', { id: null, revision: null, fields: created }),
      call('setProductFlags', { id: beanId(1), revision: 0, flags: { soldOut: true } }),
      call('reorderRows', {
        tab: '豆',
        before: targetsOf(),
        after: targetsOf()
          .map((t) => t.id)
          .reverse(),
      }),
    ]) {
      expect(res).toMatchObject({ ok: false, code: 'BUSY' });
    }
    expect(writes(gas)).toEqual([]);
  });
});

describe('シナリオ: 保存先の豆の行が0行か2行以上なら、保存せずに知らせる', () => {
  it('0行: places が空で column が null の INVALID。書かず、ロックも取らない', () => {
    const gas = setup();
    const fields = fieldsOf(beanId(1));
    const res = call('saveProduct', { id: 'b99999999', revision: 0, fields });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: '豆',
          places: [],
          column: null,
          message:
            '保存できませんでした。保存先の行が豆タブに見つかりません。画面を再読み込みして、もう一度操作してください。',
        },
      ],
    });
    expect(
      call('setProductFlags', { id: 'b99999999', revision: 0, flags: { soldOut: true } }),
    ).toMatchObject({
      code: 'INVALID',
    });
    expect(writes(gas)).toEqual([]);
  });

  it('2行以上: 重なっている行（タブと行番号）をすべて知らせる', () => {
    const gas = setup((s) => patch(s.products, 6, { id: beanId(1) }));
    const res = call('setProductFlags', { id: beanId(1), revision: 0, flags: { soldOut: true } });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: '豆',
          places: [
            { row: 2, rowId: beanId(1) },
            { row: 6, rowId: beanId(1) },
          ],
          column: 'ID',
          message:
            '保存できませんでした。豆 2行目と6行目の ID が重なっています。増えた方の行の ID を消してから、もう一度操作してください。',
        },
      ],
    });
    expect(writes(gas)).toEqual([]);
  });

  // #176
  it('シナリオ: 普段見えるタブでは、タブを開く案内を足さない', () => {
    const gas = setup((s) => patch(s.products, 6, { id: beanId(1) }));
    const res = call('saveProduct', { id: beanId(1), revision: 0, fields: fieldsOf(beanId(1)) });
    expect(res).toEqual({
      ok: false,
      code: 'INVALID',
      detail: 'validation failed',
      errors: [
        {
          tab: '豆',
          places: [
            { row: 2, rowId: beanId(1) },
            { row: 6, rowId: beanId(1) },
          ],
          column: 'ID',
          message:
            '保存できませんでした。豆 2行目と6行目の ID が重なっています。増えた方の行の ID を消してから、もう一度操作してください。',
          target: '豆の追加・編集',
          content:
            '保存できませんでした。豆 2行目と6行目の ID が重なっています。増えた方の行の ID を消してから、もう一度操作してください。',
        },
      ],
    });
    expect(writes(gas)).toEqual([]);
  });

  it('ロックの中の確認でも見る: 検証の後でロックを取る前に別の処理が行を複写していたら、書かない', () => {
    const gas = setup();
    const target = fieldsOf(beanId(1));
    const lock = LockService.getScriptLock();
    const real = lock.tryLock.bind(lock);
    vi.spyOn(lock, 'tryLock').mockImplementation((ms: number) => {
      const sheet = SpreadsheetApp.getActive()!.getSheetByName(PRODUCT_TAB)!;
      sheet.getRange(10, col(gas, 'ID')).setValue(beanId(1));
      return real(ms);
    });
    vi.spyOn(LockService, 'getScriptLock').mockReturnValue(lock);
    gas.resetRecords();
    const res = call('saveProduct', { id: beanId(1), revision: 0, fields: target });
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    expect(shown(gas, 1, '更新番号')).toBe('0');
  });
});

describe('シナリオ: シートで直接足した行の空欄の更新番号は 0 として読み、保存で 1 になる', () => {
  it('更新番号が空欄の豆は、更新番号 0 で返り、0 つきで保存すると更新番号は 1 になる', () => {
    const gas = setup();
    SpreadsheetApp.getActive()!
      .getSheetByName(PRODUCT_TAB)!
      .getRange(rowOfBean(1), col(gas, '更新番号'))
      .setValue('');
    expect(productsOf()[0]!.revision).toBe(0);
    const res = save(1, { name: '直した名前' }, 0);
    expect(res).toMatchObject({ ok: true, data: { id: beanId(1), revision: 1 } });
    expect(shown(gas, 1, '更新番号')).toBe('1');
  });
});

describe('入力の形（admin(ctx, request) の args）', () => {
  it('更新番号と ID の形が違う保存は、書かずに BAD_REQUEST を返す', () => {
    const gas = setup();
    const fields = fieldsOf(beanId(1));
    for (const args of [
      { id: beanId(1), revision: null, fields },
      { id: null, revision: 0, fields },
      { id: beanId(1), revision: '0', fields },
      { id: beanId(1), revision: 0 },
      { id: beanId(1), revision: 0, fields: null },
    ]) {
      expect(call('saveProduct', args)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    }
    expect(
      call('setProductFlags', { id: beanId(1), revision: 0, flags: { soldOut: 'yes' } }),
    ).toMatchObject({
      ok: false,
      code: 'BAD_REQUEST',
    });
    expect(writes(gas)).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });
});

describe('setProductFlags で変える欄が1つもないとき', () => {
  it.each([{}, { unknown: true }])('flags が %o なら BAD_REQUEST で、書かない', (flagsArg) => {
    const gas = setup();
    expect(call('setProductFlags', { id: beanId(1), revision: 0, flags: flagsArg })).toMatchObject({
      ok: false,
      code: 'BAD_REQUEST',
    });
    expect(writes(gas)).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });
});

describe('保存前の検証は、保存する行に関わる誤りだけで止める（validation.md §3 の例の表）', () => {
  const emptyRoast = (n: number) => (s: MenuSheets) =>
    patch(s.products, n + 1, { valuesText: JSON.stringify({ [ITEM.acid]: 3 }) });

  it('豆の売り切れだけを切り替える。同じ豆に、前からある焙煎度の空欄がある: 保存しない', () => {
    const gas = setup(emptyRoast(4));
    const res = flags(4, { soldOut: true });
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    expect((res as any).errors.map((e: any) => e.message)).toEqual([
      '豆 5行目『ケニア』焙煎度が空です',
    ]);
    expect(writes(gas)).toEqual([]);
  });

  it('豆の売り切れだけを切り替える。ほかの豆の焙煎度が空: 保存する', () => {
    const gas = setup(emptyRoast(2));
    expect(flags(4, { soldOut: true })).toMatchObject({ ok: true, data: { revision: 1 } });
    expect(rawCell(gas, 4, '売り切れ')).toBe(true);
  });

  it('最後の表示中の豆の表示をオフにする: 保存する（タブ全体の誤りでは止めない）', () => {
    const gas = setup((s) => s.products.rows.forEach((r, i) => (r.visible = i === 0)));
    expect(flags(1, { visible: false })).toMatchObject({ ok: true });
    expect(shown(gas, 1, '表示')).toBe('FALSE');
  });

  it('焙煎度が levels + 1（8）なら保存しない。levels ちょうど（7）なら保存する', () => {
    const gas = setup();
    const over = save(1, { values: { [ITEM.roast]: 8 } });
    expect(over).toMatchObject({ ok: false, code: 'INVALID' });
    expect((over as any).errors[0].message).toBe(
      '豆 2行目『エチオピア』焙煎度が1〜7の整数ではありません',
    );
    expect(writes(gas)).toEqual([]);
    expect(save(1, { values: { [ITEM.roast]: 7 } })).toMatchObject({ ok: true });
  });
});

describe('ロックを取る直前に、別の処理がシートを書き換えた場合', () => {
  const interruptLock = (before: () => void) => {
    const lock = LockService.getScriptLock();
    const real = lock.tryLock.bind(lock);
    vi.spyOn(lock, 'tryLock').mockImplementation((ms: number) => {
      before();
      return real(ms);
    });
    vi.spyOn(LockService, 'getScriptLock').mockReturnValue(lock);
  };

  it('作られる新しい豆の ID の行を別の処理が足していたら、重ならない ID で書き、足された行は変えない', () => {
    const gas = setup();
    const fields = fieldsOf(beanId(1), { name: '新しい豆' });
    const taken = 'b0000000z';
    const first = [0, 0, 0, 0, 0, 0, 0, 35.5 / 36];
    let calls = 0;
    vi.spyOn(Math, 'random').mockImplementation(() => first[calls++] ?? 0.5);
    interruptLock(() => {
      const sheet = SpreadsheetApp.getActive()!.getSheetByName(PRODUCT_TAB)!;
      sheet.getRange(10, col(gas, 'ID')).setValue(taken);
      sheet.getRange(10, col(gas, '名前')).setValue('別の処理の豆');
    });
    const res = call('saveProduct', { id: null, revision: null, fields });
    expect(res.ok).toBe(true);
    const id = (res as { data: SaveRowData }).data.id;
    expect(id).not.toBe(taken);
    expect(id).toMatch(ID_PATTERN('b'));
    expect(cellOf(gas, PRODUCT_TAB, 10, col(gas, 'ID'))).toBe(taken);
    expect(cellOf(gas, PRODUCT_TAB, 10, col(gas, '名前'))).toBe('別の処理の豆');
    expect(cellOf(gas, PRODUCT_TAB, 11, col(gas, 'ID'))).toBe(id);
    expect(text(gas, 10, '名前')).toBe('新しい豆');
  });

  it('空の ID を別の処理が振っていたら、ロックの中で読み直して、その ID を変えない', () => {
    const gas = setup((s) => patch(s.products, 4, { id: '' }));
    const given = 'b0000zzzz';
    interruptLock(() => {
      SpreadsheetApp.getActive()!
        .getSheetByName(PRODUCT_TAB)!
        .getRange(4, col(gas, 'ID'))
        .setValue(given);
    });
    gas.resetRecords();
    const res = call('listProducts', {});
    expect((res as { data: { products: ProductRow[] } }).data.products[2]!.id).toBe(given);
    expect(cellOf(gas, PRODUCT_TAB, 4, col(gas, 'ID'))).toBe(given);
    expect(gas.writtenValues.filter((w) => w.tab === PRODUCT_TAB && w.row === 4)).toHaveLength(1);
  });
});
