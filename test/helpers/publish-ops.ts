// publish 系のテスト（src/server/publish/publish.test.ts ほか）で共有するヘルパー。
import {
  CLOCK,
  CLOCK_PUBLISHED_AT,
  CLOCK_VERSION,
  eightBeans,
  publishedMenuJson,
} from './publish-book';
import { patch, toRaw } from './menu-fixtures';
import { ctxOf } from './sheet-book';
import type { Gas } from '../fakes/gas';
import { buildCatalog } from '../../src/shared/menu/catalog';
import { readMenuSheets } from '../../src/shared/menu/read';
import type { MenuSheets } from '../../src/shared/menu/types';
import { validateMenu } from '../../src/shared/menu/validate';
import type { Catalog } from '../../src/shared/types';
import { ID_FORMAT, ID_PREFIXES, type IdTab } from '../../src/server/sheets/schema';
import { publishMenu } from '../../src/server/publish/publish';

export const ss = () => SpreadsheetApp.getActive()!;
export const publish = (clock = CLOCK) => publishMenu(ctxOf(), clock);
export const expectedErrors = (sheets: MenuSheets) => validateMenu(readMenuSheets(toRaw(sheets)));
export const catalogOf = (gas: Gas): Catalog => JSON.parse(publishedMenuJson(gas)) as Catalog;
export const idPattern = (tab: IdTab) =>
  new RegExp(`^${ID_PREFIXES[tab]}[${ID_FORMAT.bodyChars}]{${ID_FORMAT.bodyLength}}$`);
export const lines = (alert: string | undefined) => (alert ?? '').split('\n');
export const indexesOf = (events: string[], prefix: string) =>
  events.map((e, i) => (e.startsWith(prefix) ? i : -1)).filter((i) => i >= 0);

/** 公開する Catalog の JSON が、ちょうど length 字になるように、1つの豆の説明に字を足した入力。 */
export function sheetsWithJsonLength(length: number, base: MenuSheets = eightBeans()): MenuSheets {
  const meta = { version: CLOCK_VERSION, publishedAt: CLOCK_PUBLISHED_AT };
  const plain = JSON.stringify(buildCatalog(base, meta).catalog).length;
  if (length < plain) throw new Error('基準の JSON より短くできない');
  patch(base.products, 2, { description: 'あ'.repeat(length - plain) });
  return base;
}

export const emptyBeanId = (sheets: MenuSheets, rows: number[]) => {
  for (const row of rows) patch(sheets.products, row, { id: '' });
  return sheets;
};
