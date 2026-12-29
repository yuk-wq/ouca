// #232。分けて入れた公開データと履歴が、先頭の文字が = や + でも、元どおりに読める。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Gas } from '../../../test/fakes/gas';
import {
  CLOCK_PUBLISHED_AT,
  CLOCK_VERSION,
  HISTORY,
  PUBLISHED_DATA,
  bookWith,
  eightBeans,
  historyContentJson,
  publishedMenuJson,
} from '../../../test/helpers/publish-book';
import { publish, sheetsWithSecondCellStart } from '../../../test/helpers/publish-ops';
import { ctxOf, seedRandom } from '../../../test/helpers/sheet-book';
import { buildCatalog } from '../../shared/menu/catalog';
import { CATALOG_UPGRADES } from '../../shared/catalog-upgrade';
import { readPublishedJson } from '../catalog/get-catalog';
import { inputText } from '../sheets/io';
import { CELL_LIMITS, splitIntoCells } from '../sheets/schema';
import { republish } from '../system-update';

beforeEach(() => seedRandom());
afterEach(() => {
  for (const key of Object.keys(CATALOG_UPGRADES)) delete CATALOG_UPGRADES[Number(key)];
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const NAME =
  'シナリオアウトライン: 分かれたセルが数式になり得る文字で始まっても、公開した内容が変わらない';
const published = () => SpreadsheetApp.getActive()!.getSheetByName(PUBLISHED_DATA)!;
const expectedJson = (sheets: ReturnType<typeof eightBeans>) =>
  JSON.stringify(
    buildCatalog(sheets, { version: CLOCK_VERSION, publishedAt: CLOCK_PUBLISHED_AT }).catalog,
  );

/** A 列のセルに数式がなく、つなぐと expected と同じで、2つ目のセルが char で始まる */
function expectPlainColumn(gas: Gas, char: string, expected: string): void {
  const tab = gas.tab(PUBLISHED_DATA)!;
  expect(tab.lastRow()).toBeGreaterThan(1);
  for (let r = 1; r <= tab.lastRow(); r++) expect(tab.formula(r, 1), `A${r}`).toBe('');
  expect(tab.display(2, 1).startsWith(char)).toBe(true);
  expect(publishedMenuJson(gas)).toBe(expected);
  expect(readPublishedJson(SpreadsheetApp.getActive()!)).toBe(expected);
}

describe(NAME, () => {
  it.each(['=', '+'])(`${NAME}（%s で、メニューを公開）`, (char) => {
    const sheets = sheetsWithSecondCellStart(char);
    const expected = expectedJson(sheets);
    const gas = bookWith(sheets);
    publish();
    expect(expected.charAt(CELL_LIMITS.chunkChars)).toBe(char);
    expectPlainColumn(gas, char, expected);
  });

  it(`${NAME}（= で、システムを更新した後の公開データの書き直し）`, () => {
    CATALOG_UPGRADES[0] = (c) => ({ ...c, schemaVersion: 1 });
    const sheets = sheetsWithSecondCellStart('=');
    const gas = bookWith(sheets);
    // 前回公開した形式 0 の内容を、直す前と同じ ' なしの書き方でなく、数式にならない書き方で置く
    const old = JSON.stringify({ ...JSON.parse(expectedJson(sheets)), schemaVersion: 0 });
    const parts = splitIntoCells(old);
    expect(parts[1]!.startsWith('=')).toBe(true);
    published()
      .getRange(1, 1, parts.length, 1)
      .setValues(parts.map((p) => [inputText(p)]));
    expect(republish(ctxOf())).toBe('done');
    expectPlainColumn(gas, '=', JSON.stringify({ ...JSON.parse(old), schemaVersion: 1 }));
  });
});

describe('シナリオ: 公開の履歴の分かれた内容も元どおりに読める', () => {
  it('2つ目のセルが = で始まるとき、_公開の履歴 の内容の列に数式がなく、つなぐと元の JSON と同じになる', () => {
    const sheets = sheetsWithSecondCellStart('=');
    const expected = expectedJson(sheets);
    const gas = bookWith(sheets);
    publish();
    const tab = gas.tab(HISTORY)!;
    for (let c = 4; c <= 5; c++) expect(tab.formula(2, c), `列${c}`).toBe('');
    expect(tab.display(2, 5).startsWith('=')).toBe(true);
    expect(historyContentJson(gas, 2)).toBe(expected);
  });
});

describe('直す前に公開したデータを、直した後のコードで読める（#232）', () => {
  it("先頭に ' を付けずに書いた1つのセルの公開データを読める", () => {
    const gas = bookWith(eightBeans());
    published().getRange(1, 1).setValue('{"a":1}');
    expect(readPublishedJson(SpreadsheetApp.getActive()!)).toBe('{"a":1}');
    expect(gas.tab(PUBLISHED_DATA)!.formula(1, 1)).toBe('');
  });

  it("先頭に ' を付けずに書いた、数字で始まる分かれたセルの公開データを読める", () => {
    bookWith(eightBeans());
    const parts = ['{"a":"', '12345', '67890"}'];
    published()
      .getRange(1, 1, 3, 1)
      .setValues(parts.map((p) => [p]));
    expect(readPublishedJson(SpreadsheetApp.getActive()!)).toBe(parts.join(''));
  });
});
