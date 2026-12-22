// T4-8（#60）。豆の並び替えにおける空行・メモ行維持・書き込み呼び出し・空行判定（products.test.ts から分割）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Gas } from '../../../test/fakes/gas';
import {
  NAMES,
  PRODUCT_TAB,
  call,
  col,
  idsInSheet,
  recordingCtx,
  setup,
  targetsOf,
} from '../../../test/helpers/products-ops';
import { cellOf } from '../../../test/helpers/publish-book';
import { readMenuSheets } from '../../shared/menu/read';
import type { RawMenuSheets } from '../../shared/menu/types';
import { TABS, normalizeHeader } from '../sheets/schema';
import { isBlankRow, tabSpec } from './base';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('並び替えで、豆の行の間に空の行や、メモだけの行があるとき', () => {
  const memoCol = (gas: Gas) =>
    gas
      .tab(PRODUCT_TAB)!
      .displayRow(1, 30)
      .filter((h) => h !== '').length + 1;
  const idAt = (gas: Gas, row: number) => cellOf(gas, PRODUCT_TAB, row, col(gas, 'ID'));
  const reverseAll = () => {
    const before = targetsOf();
    const after = before.map((t) => t.id).reverse();
    return { before, after, res: () => call('reorderRows', { tab: '豆', before, after }) };
  };

  it('豆の行の途中に空の行が1行ある: 並び替えができ、空の行はその位置に残る', () => {
    const gas = setup((s) => {
      s.products.rowNumbers = s.products.rowNumbers.map((r) => (r >= 5 ? r + 1 : r));
    });
    const { after, res } = reverseAll();
    expect(res().ok).toBe(true);
    const ids = Array.from({ length: 9 }, (_, i) => idAt(gas, i + 2));
    expect(ids).toEqual([...after.slice(0, 3), '', ...after.slice(3)]);
  });

  it('豆の行の下にメモの列だけを書いた行がある: 並び替えができ、メモだけの行はその位置に残る', () => {
    const gas = setup();
    const sheet = SpreadsheetApp.getActive()!.getSheetByName(PRODUCT_TAB)!;
    const memo = memoCol(gas);
    sheet.getRange(1, memo).setValue('メモ');
    sheet.getRange(10, memo).setValue('下の方のメモ');
    NAMES.forEach((name, i) => sheet.getRange(i + 2, memo).setValue(`メモ:${name}`));
    const { after, res } = reverseAll();
    expect(res().ok).toBe(true);
    expect(idsInSheet(gas)).toEqual(after);
    expect(gas.tab(PRODUCT_TAB)!.display(10, memo)).toBe('下の方のメモ');
    expect(idAt(gas, 10)).toBe('');
    expect(gas.tab(PRODUCT_TAB)!.display(2, memo)).toBe('メモ:タンザニア');
  });

  it('豆の行の間に、メモだけの行がある: その行は動かさず、豆だけが並び替わる', () => {
    const gas = setup((s) => {
      s.products.rowNumbers = s.products.rowNumbers.map((r) => (r >= 5 ? r + 1 : r));
    });
    const sheet = SpreadsheetApp.getActive()!.getSheetByName(PRODUCT_TAB)!;
    const memo = memoCol(gas);
    sheet.getRange(1, memo).setValue('メモ');
    sheet.getRange(5, memo).setValue('途中のメモ');
    const { after, res } = reverseAll();
    expect(res().ok).toBe(true);
    expect(idAt(gas, 5)).toBe('');
    expect(gas.tab(PRODUCT_TAB)!.display(5, memo)).toBe('途中のメモ');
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

  it('式のあるセルが続く範囲ごとに setFormulasR1C1 でまとめて書き、セルごとには書かない', () => {
    const { memo } = withFormulas(8);
    const { ctx, calls } = recordingCtx();
    const before = targetsOf();
    call('reorderRows', { tab: '豆', before, after: before.map((t) => t.id).reverse() }, ctx);
    const formulaCalls = calls.filter((c) => c.method.startsWith('setFormula'));
    expect(formulaCalls.map((c) => c.method)).toEqual(['setFormulasR1C1']);
    expect(formulaCalls[0]).toMatchObject({ row: 2, col: memo, numRows: 8, numCols: 1 });
  });

  it('式のない範囲には、式を書かない（式のあるセルが2か所に分かれていれば2回）', () => {
    const { memo } = withFormulas(8);
    const sheet = SpreadsheetApp.getActive()!.getSheetByName(PRODUCT_TAB)!;
    sheet.getRange(5, memo).setValue('式でない値');
    const { ctx, calls } = recordingCtx();
    const before = targetsOf();
    const ids = before.map((t) => t.id);
    const after = [ids[1]!, ids[0]!, ids[2]!, ids[3]!, ...ids.slice(4)];
    call('reorderRows', { tab: '豆', before, after }, ctx);
    const formulaCalls = calls.filter((c) => c.method === 'setFormulasR1C1');
    expect(formulaCalls.map((c) => [c.row, c.numRows])).toEqual([
      [2, 3],
      [6, 4],
    ]);
  });

  it('setNotes に空の文字を渡さない（メモのないセルは null）', () => {
    withFormulas(2);
    const { ctx, calls } = recordingCtx();
    const before = targetsOf();
    call('reorderRows', { tab: '豆', before, after: before.map((t) => t.id).reverse() }, ctx);
    const notes = calls
      .filter((c) => c.method === 'setNotes')
      .flatMap((c) => (c.args[0] as unknown[][]).flat());
    expect(notes.length).toBeGreaterThan(0);
    expect(notes).not.toContain('');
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
