// `_公開データ` の A 列の書き方（公開と、システムを更新の republish が共有する）。docs/to-be/spec/loader.md §15.5、§15.9。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Gas } from '../../../test/fakes/gas';
import {
  CLOCK,
  PUBLISHED_DATA,
  bookWith,
  cellOf,
  eightBeans,
  publishedMenuJson,
} from '../../../test/helpers/publish-book';
import { ctxOf, seedRandom } from '../../../test/helpers/sheet-book';
import { CATALOG_UPGRADES } from '../../shared/catalog-upgrade';
import type { Catalog } from '../../shared/types';
import { CELL_LIMITS, splitIntoCells } from '../sheets/schema';
import { republish } from '../system-update';
import { publishMenu } from './publish';

const upgrade0to1 = (c: Record<string, unknown>) => ({ ...c, schemaVersion: 1 });

beforeEach(() => seedRandom());
afterEach(() => {
  for (const key of Object.keys(CATALOG_UPGRADES)) delete CATALOG_UPGRADES[Number(key)];
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const sheetOf = () => SpreadsheetApp.getActive()!.getSheetByName(PUBLISHED_DATA)!;

/** 公開した後、A 列を、指定の文字列（形式 0 の公開データ）に置き直す。複数のセルに分ける */
function publishedAs(
  gas: Gas,
  change: (c: Record<string, unknown>) => Record<string, unknown>,
): string {
  const next = JSON.stringify(
    change({ ...(JSON.parse(publishedMenuJson(gas)) as Record<string, unknown>) }),
  );
  const sheet = sheetOf();
  const cells = splitIntoCells(next);
  sheet.getRange(1, 1, Math.max(sheet.getLastRow(), cells.length), 1).clearContent();
  sheet.getRange(1, 1, cells.length, 1).setValues(cells.map((c) => [c]));
  gas.resetRecords();
  return next;
}
const column = (gas: Gas) =>
  Array.from({ length: sheetOf().getLastRow() }, (_, i) => cellOf(gas, PUBLISHED_DATA, i + 1, 1));

describe('シナリオ: メニューの公開のやり直しは、前回公開した内容を新しい形式に作り直して行う', () => {
  const NAME = 'シナリオ: メニューの公開のやり直しは、前回公開した内容を新しい形式に作り直して行う';

  it(`${NAME}（A 列に書く setValues が例外のとき、A 列に前回の内容がそのまま残り、読める）`, () => {
    CATALOG_UPGRADES[0] = upgrade0to1;
    const gas = bookWith(eightBeans(), { history: [], errorLog: [] });
    publishMenu(ctxOf(), CLOCK);
    const old = publishedAs(gas, (c) => ({ ...c, schemaVersion: 0 }));
    const sheet = sheetOf();
    const realGetRange = sheet.getRange.bind(sheet);
    vi.spyOn(sheet, 'getRange').mockImplementation(((...args: number[]) => {
      const range = realGetRange(...(args as [number, number, number, number]));
      if (args[1] === 1 && args[3] === 1) {
        vi.spyOn(range, 'setValues').mockImplementation(() => {
          throw new Error('Service error: Spreadsheets');
        });
      }
      return range;
    }) as typeof sheet.getRange);
    try {
      republish(ctxOf());
    } catch {
      // 例外になることは確かめない。A 列が残ることだけを確かめる
    }
    expect(column(gas).join('')).toBe(old);
    expect((JSON.parse(column(gas).join('')) as Catalog).version).toBeTruthy();
  });

  it(`${NAME}（複数のセルから1つに短くなったとき、余りのセルが空になり、A 列をつないだ文字列が新しい内容だけになる）`, () => {
    CATALOG_UPGRADES[0] = (c) => ({ ...c, schemaVersion: 1, padding: undefined });
    const gas = bookWith(eightBeans(), { history: [], errorLog: [] });
    publishMenu(ctxOf(), CLOCK);
    publishedAs(gas, (c) => ({
      ...c,
      schemaVersion: 0,
      padding: 'x'.repeat(CELL_LIMITS.maxChars * 2),
    }));
    expect(column(gas).length).toBeGreaterThan(2);
    expect(republish(ctxOf())).toBe('done');
    const joined = column(gas).join('');
    expect(joined).toBe(publishedMenuJson(gas));
    expect(joined).not.toContain('xxxx');
    expect(cellOf(gas, PUBLISHED_DATA, 2, 1)).toBe('');
    expect(cellOf(gas, PUBLISHED_DATA, 3, 1)).toBe('');
  });

  it(`${NAME}（セルの数が増えて行が足りないとき、行が足され、書いたセルの書式が文字列になる）`, () => {
    CATALOG_UPGRADES[0] = (c) => ({
      ...c,
      schemaVersion: 1,
      padding: 'y'.repeat(CELL_LIMITS.maxChars * 3),
    });
    const gas = bookWith(eightBeans(), { history: [], errorLog: [] });
    publishMenu(ctxOf(), CLOCK);
    publishedAs(gas, (c) => ({ ...c, schemaVersion: 0 }));
    const sheet = sheetOf();
    sheet.deleteRows(2, sheet.getMaxRows() - 1);
    expect(sheet.getMaxRows()).toBe(1);
    expect(republish(ctxOf())).toBe('done');
    expect(sheet.getMaxRows()).toBeGreaterThanOrEqual(4);
    expect(column(gas).join('')).toContain('yyyy');
    for (let row = 1; row <= 4; row++) {
      expect(sheet.getRange(row, 1).getNumberFormat()).toBe('@');
    }
  });
});
