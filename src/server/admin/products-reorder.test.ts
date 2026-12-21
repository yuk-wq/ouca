// T4-8（#60）。豆の並び替え・競合検知・重複ID・空行/メモ行維持・書き込み呼び出し・空行判定（products.test.ts から分割）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Gas } from '../../../test/fakes/gas';
import { patch } from '../../../test/helpers/menu-fixtures';
import {
  NAMES,
  PRODUCT_TAB,
  V,
  call,
  col,
  fieldsOf,
  flags,
  idsInSheet,
  productsOf,
  setup,
  shown,
  targetsOf,
  text,
  writes,
} from '../../../test/helpers/products-ops';
import { beanId, cellOf } from '../../../test/helpers/publish-book';
import { ctxOf } from '../../../test/helpers/sheet-book';
import type { ModuleContext } from '../../loader/contract';
import type { RowTarget } from '../../shared/admin-api';
import { readMenuSheets } from '../../shared/menu/read';
import type { RawMenuSheets } from '../../shared/menu/types';
import { TABS, normalizeHeader } from '../sheets/schema';
import { isBlankRow, tabSpec } from './base';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function recordingCtx() {
  type Rec = {
    method: string;
    row: number;
    col: number;
    numRows: number;
    numCols: number;
    args: unknown[];
  };
  const calls: Rec[] = [];
  const real = ctxOf(V);
  const ctx = {
    ...real,
    spreadsheet: new Proxy(real.spreadsheet, {
      get(target, prop) {
        const value = Reflect.get(target, prop, target);
        if (prop !== 'getSheetByName')
          return typeof value === 'function' ? value.bind(target) : value;
        return (name: string) => {
          const sheet = target.getSheetByName(name);
          if (!sheet) return sheet;
          return new Proxy(sheet, {
            get(s, p) {
              const v = Reflect.get(s, p, s);
              if (p !== 'getRange') return typeof v === 'function' ? v.bind(s) : v;
              return (...a: number[]) => {
                const range = (v as (...x: unknown[]) => object).apply(s, a);
                const [row = 1, col = 1, numRows = 1, numCols = 1] = a;
                return new Proxy(range, {
                  get(r, q) {
                    const rv = Reflect.get(r, q, r);
                    if (typeof rv !== 'function') return rv;
                    return (...args: unknown[]) => {
                      calls.push({ method: String(q), row, col, numRows, numCols, args });
                      return rv.apply(r, args);
                    };
                  },
                });
              };
            },
          });
        };
      },
    }),
  } as ModuleContext;
  return { ctx, calls };
}

describe('シナリオ: 並び替えは、全行の ID の並びと各行の更新番号がすべて一致するときだけ行う', () => {
  it('並びと更新番号が今のシートと一致していれば、豆の行が並び替わり、各行の更新番号は上がらない', () => {
    const gas = setup((s) => {
      patch(s.products, 4, { revision: 5 });
      patch(s.products, 9, { discontinued: true, visible: false, revision: 2 });
    });
    const before = targetsOf();
    const after = before.map((t) => t.id).reverse();
    const res = call('reorderRows', { tab: '豆', before, after });
    expect(res).toEqual({ ok: true, data: { order: after } });
    expect(idsInSheet(gas)).toEqual(after);
    for (const [i, t] of before.slice().reverse().entries()) {
      const n = Number(t.id.slice(1));
      expect(shown(gas, i + 1, '更新番号'), t.id).toBe(String(t.revision));
      expect(text(gas, i + 1, '名前')).toBe(NAMES[n - 1]);
    }
    expect(shown(gas, 1, '取扱終了')).toBe('TRUE');
  });

  it('オーナーが豆タブに足した列の、数式（相対参照）、数、真偽、= で始まる文字、背景色、ノートも、豆と一緒に動く', () => {
    const gas = setup();
    const sheet = SpreadsheetApp.getActive()!.getSheetByName(PRODUCT_TAB)!;
    const first = sheet.getLastColumn() + 1;
    ['式', '数', '真偽', '文字', '色'].forEach((h, i) => sheet.getRange(1, first + i).setValue(h));
    NAMES.forEach((name, i) => {
      const r = i + 2;
      sheet.getRange(r, first).setFormula(`=C${r}`);
      sheet.getRange(r, first + 1).setValue((i + 1) * 10);
      sheet.getRange(r, first + 2).setValue(i % 2 === 0);
      sheet.getRange(r, first + 3).setValue(`'=文字${name}`);
      sheet
        .getRange(r, first + 4)
        .setBackground(`#0${i + 1}0000`)
        .setNotes([[`ノート${name}`]]);
    });
    const before = targetsOf();
    const after = before.map((t) => t.id).reverse();
    gas.resetRecords();
    expect(call('reorderRows', { tab: '豆', before, after }).ok).toBe(true);
    const tab = gas.tab(PRODUCT_TAB)!;
    for (const [i, id] of after.entries()) {
      const n = Number(id.slice(1));
      const r = i + 2;
      expect(text(gas, i + 1, '名前')).toBe(NAMES[n - 1]);
      expect(tab.formula(r, first), id).toBe(`=C${r}`);
      expect(tab.value(r, first + 1)).toBe(n * 10);
      expect(tab.value(r, first + 2)).toBe((n - 1) % 2 === 0);
      expect(tab.value(r, first + 3)).toBe(`=文字${NAMES[n - 1]}`);
      expect(tab.formula(r, first + 3)).toBe('');
      expect(tab.background(r, first + 4)).toBe(`#0${n}0000`);
      expect(tab.note(r, first + 4)).toBe(`ノート${NAMES[n - 1]}`);
    }
  });

  it('並び替えの呼び出しの数は少なく、価格の書式を保ち、別の画面からも新しい並びで読める', () => {
    const gas = setup();
    const priceCol = col(gas, '100g価格');
    const sheet = SpreadsheetApp.getActive()!.getSheetByName(PRODUCT_TAB)!;
    sheet.getRange(2, priceCol).setValue(1200).setNumberFormat('#,##0');
    const before = targetsOf();
    const after = before.map((t) => t.id).reverse();
    gas.resetRecords();
    expect(call('reorderRows', { tab: '豆', before, after }).ok).toBe(true);
    expect(gas.sheetWrites.length).toBeLessThanOrEqual(5);
    expect(gas.tab(PRODUCT_TAB)!.value(9, priceCol)).toBe(1200);
    expect(productsOf().map((p) => p.id)).toEqual(after);
  });

  it('after が before の ID と同じ集合でない、または対象外の tab は BAD_REQUEST で書かない', () => {
    const gas = setup();
    const before = targetsOf();
    const ids = before.map((t) => t.id);
    for (const after of [
      ids.slice(1),
      [...ids.slice(1), 'b99999999'],
      [...ids.slice(1), ids[1]!],
    ]) {
      expect(call('reorderRows', { tab: '豆', before, after })).toMatchObject({
        ok: false,
        code: 'BAD_REQUEST',
      });
    }
    for (const tab of ['設定', '選択肢', '文言', '知らないタブ']) {
      expect(call('reorderRows', { tab, before: [], after: [] })).toMatchObject({
        ok: false,
        code: 'BAD_REQUEST',
      });
    }
    expect(writes(gas)).toEqual([]);
  });
});

describe('シナリオ: 並び替えで、先に別の保存があったことを見分けて拒否する', () => {
  const reversed = (ts: RowTarget[]) => ts.map((t) => t.id).reverse();

  it('読んだ後に別の画面が保存・追加・並び替え・直接並べ替えをしたら CONFLICT で書かない', () => {
    const gas = setup();
    const before = targetsOf();
    flags(3, { soldOut: true });
    gas.resetRecords();
    expect(call('reorderRows', { tab: '豆', before, after: reversed(before) })).toMatchObject({
      ok: false,
      code: 'CONFLICT',
      currentRevisions: { [beanId(3)]: 1 },
    });
    expect(writes(gas)).toEqual([]);
    expect(idsInSheet(gas)).toEqual(before.map((t) => t.id));

    const gas2 = setup();
    const before2 = targetsOf();
    expect(
      call('saveProduct', {
        id: null,
        revision: null,
        fields: fieldsOf(beanId(1), { name: '新しい豆' }),
      }).ok,
    ).toBe(true);
    gas2.resetRecords();
    expect(
      call('reorderRows', { tab: '豆', before: before2, after: reversed(before2) }),
    ).toMatchObject({ ok: false, code: 'CONFLICT' });

    const gas3 = setup();
    const before3 = targetsOf();
    const first = reversed(before3);
    expect(call('reorderRows', { tab: '豆', before: before3, after: first }).ok).toBe(true);
    gas3.resetRecords();
    expect(
      call('reorderRows', { tab: '豆', before: before3, after: [...first].reverse() }),
    ).toMatchObject({ ok: false, code: 'CONFLICT' });

    const gas4 = setup();
    const before4 = targetsOf();
    const swapped = [before4[1]!, before4[0]!, ...before4.slice(2)];
    expect(
      call('reorderRows', { tab: '豆', before: swapped, after: reversed(swapped) }),
    ).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(writes(gas4)).toEqual([]);
  });
});

describe('並び替えで、今の豆タブに ID の重なった行があるとき', () => {
  it('INVALID で、重なった行の番号を知らせ、並び替えない', () => {
    const gas = setup((s) => patch(s.products, 6, { id: beanId(1) }));
    const before = targetsOf();
    const res = call('reorderRows', {
      tab: '豆',
      before,
      after: before.map((t) => t.id).reverse(),
    });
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
            '保存できませんでした。豆 2行目と6行目の ID が重なっています。複写して増えた方の行の ID を消してから、もう一度操作してください。',
        },
      ],
    });
    expect(writes(gas)).toEqual([]);
  });
});

describe('並び替えで、豆の行の間に空の行や、メモだけの行があるとき', () => {
  const memoCol = (gas: Gas) =>
    gas
      .tab(PRODUCT_TAB)!
      .displayRow(1, 40)
      .filter((h) => h !== '').length + 1;
  const idAt = (gas: Gas, row: number) => cellOf(gas, PRODUCT_TAB, row, col(gas, 'ID'));
  const reverseAll = () => {
    const before = targetsOf();
    const after = before.map((t) => t.id).reverse();
    return { before, after, res: () => call('reorderRows', { tab: '豆', before, after }) };
  };

  it('途中の空行、下のメモ行、途中のメモ行はその位置に残り、豆だけが並び替わる', () => {
    const gas = setup((s) => {
      s.products.rowNumbers = s.products.rowNumbers.map((r) => (r >= 5 ? r + 1 : r));
    });
    const sheet = SpreadsheetApp.getActive()!.getSheetByName(PRODUCT_TAB)!;
    const memo = memoCol(gas);
    sheet.getRange(1, memo).setValue('メモ');
    sheet.getRange(5, memo).setValue('途中のメモ');
    sheet.getRange(11, memo).setValue('下の方のメモ');
    const { after, res } = reverseAll();
    expect(res().ok).toBe(true);
    expect(idAt(gas, 5)).toBe('');
    expect(gas.tab(PRODUCT_TAB)!.display(5, memo)).toBe('途中のメモ');
    expect(idAt(gas, 11)).toBe('');
    expect(gas.tab(PRODUCT_TAB)!.display(11, memo)).toBe('下の方のメモ');
    expect([2, 3, 4, 6, 7, 8, 9, 10].map((r) => idAt(gas, r))).toEqual(after);
  });
});

describe('並び替えの書き込みの呼び出し', () => {
  function withFormulas(n: number) {
    const gas = setup();
    const sheet = SpreadsheetApp.getActive()!.getSheetByName(PRODUCT_TAB)!;
    const memo = sheet.getLastColumn() + 1;
    sheet.getRange(1, memo).setValue('式');
    for (let r = 2; r < 2 + n; r++) sheet.getRange(r, memo).setFormula(`=C${r}`);
    return { gas, memo };
  }

  it('式のあるセルが続く範囲ごとに setFormulasR1C1 でまとめて書き、式のない範囲には書かず、setNotes に空文字を渡さない', () => {
    const { memo } = withFormulas(8);
    const { ctx, calls } = recordingCtx();
    const before = targetsOf();
    call('reorderRows', { tab: '豆', before, after: before.map((t) => t.id).reverse() }, ctx);
    const formulaCalls = calls.filter((c) => c.method.startsWith('setFormula'));
    expect(formulaCalls.map((c) => c.method)).toEqual(['setFormulasR1C1']);
    expect(formulaCalls[0]).toMatchObject({ row: 2, col: memo, numRows: 8, numCols: 1 });
    const notes = calls
      .filter((c) => c.method === 'setNotes')
      .flatMap((c) => (c.args[0] as unknown[][]).flat());
    expect(notes.length).toBeGreaterThan(0);
    expect(notes).not.toContain('');

    const { memo: memo2 } = withFormulas(8);
    SpreadsheetApp.getActive()!
      .getSheetByName(PRODUCT_TAB)!
      .getRange(5, memo2)
      .setValue('式でない値');
    const rec2 = recordingCtx();
    const before2 = targetsOf();
    const ids = before2.map((t) => t.id);
    const after2 = [ids[1]!, ids[0]!, ids[2]!, ids[3]!, ...ids.slice(4)];
    call('reorderRows', { tab: '豆', before: before2, after: after2 }, rec2.ctx);
    expect(
      rec2.calls.filter((c) => c.method === 'setFormulasR1C1').map((c) => [c.row, c.numRows]),
    ).toEqual([
      [2, 3],
      [6, 4],
    ]);
  });
});

describe('空の行の判定（並び替えが同じ位置に残す行）', () => {
  const gapped = () =>
    setup((s) => {
      s.products.rowNumbers = s.products.rowNumbers.map((r) => (r >= 5 ? r + 1 : r));
    });
  const put = (row: number, col: number, value: unknown) =>
    SpreadsheetApp.getActive()!.getSheetByName(PRODUCT_TAB)!.getRange(row, col).setValue(value);
  const cases: [string, (gas: Gas) => void][] = [
    [
      'チェックボックスがオフ（false / FALSE）',
      (gas) => {
        for (const h of ['表示', '売り切れ', 'NEW', '取扱終了']) put(5, col(gas, h), false);
      },
    ],
    ['名前に空白（全角を含む）だけ', (gas) => put(5, col(gas, '名前'), ' \u3000 ')],
    ['更新番号の列にだけ数が残っている', (gas) => put(5, col(gas, '更新番号'), 7)],
  ];

  it.each(cases)('%s: 並び替えができ、その行は同じ位置に残る', (_name, fill) => {
    const gas = gapped();
    fill(gas);
    const snapshot = gas.tab(PRODUCT_TAB)!.displayRow(5, 20);
    const before = targetsOf();
    const after = before.map((t) => t.id).reverse();
    expect(call('reorderRows', { tab: '豆', before, after }).ok).toBe(true);
    const idAt = (r: number) => cellOf(gas, PRODUCT_TAB, r, col(gas, 'ID'));
    expect([2, 3, 4, 6, 7, 8, 9, 10].map(idAt)).toEqual(after);
    expect(idAt(5)).toBe('');
    expect(gas.tab(PRODUCT_TAB)!.displayRow(5, 20)).toEqual(snapshot);
  });

  it('readMenuSheets の空の行の判定と base.ts の isBlankRow の結果が一致する', () => {
    const def = TABS.find((t) => t.name === PRODUCT_TAB)!;
    const headers = [...def.columns.map((c) => c.header), 'メモ'];
    const blank = headers.map(() => '');
    const withCell = (header: string, value: string) =>
      blank.map((v, i) => (headers[i] === header ? value : v));
    const rows: string[][] = [
      blank,
      withCell('表示', 'FALSE'),
      withCell('表示', 'TRUE'),
      withCell('取扱終了', 'FALSE'),
      withCell('売り切れ', 'true'),
      withCell('NEW', ' TRUE '),
      withCell('名前', ' \u3000 '),
      withCell('名前', '豆'),
      withCell('更新番号', '5'),
      withCell('ID', 'b00000001'),
      withCell('100g価格', '0'),
      withCell('項目の値', '{}'),
      withCell('メモ', 'メモだけ'),
      withCell('メモ', ''),
    ];
    const raw = { products: [headers, ...rows] } as unknown as RawMenuSheets;
    const filled = new Set(readMenuSheets(raw).products.rowNumbers);
    const spec = tabSpec(PRODUCT_TAB);
    rows.forEach((cells, i) => {
      const record = Object.fromEntries(
        headers.map((h, c) => [normalizeHeader(h), cells[c] ?? '']),
      );
      expect(!isBlankRow(record, spec), cells.join('|')).toBe(filled.has(i + 2));
    });
    expect(filled.size).toBeGreaterThan(0);
    expect(filled.size).toBeLessThan(rows.length);
  });
});
