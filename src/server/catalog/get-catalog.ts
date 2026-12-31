// getCatalog: 公開済みのメニュー（Catalog）を返す（docs/to-be/spec/loader.md §3.6）。
import type { Catalog } from '../../shared/types';
import { withLock } from '../../shared/lock';
import { upgradeCatalog } from '../../shared/catalog-upgrade';
import { putCatalogCache, readCatalogCache } from '../publish/cache';
import {
  putReceptionCache,
  readReceptionCache,
  readStoredReception,
  withReception,
} from '../publish/reception';
import { PUBLISHED_DATA_TAB } from '../sheets/schema';

type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;

/** `_公開データ` の A 列を上から最後の行まで読んでつなぐ。D1 など、ほかの列は読まない。 */
export function readPublishedJson(spreadsheet: Spreadsheet): string {
  const sheet = spreadsheet.getSheetByName(PUBLISHED_DATA_TAB);
  if (!sheet) throw new Error(`${PUBLISHED_DATA_TAB} is missing`);
  const last = sheet.getLastRow();
  if (last < 1) return '';
  return sheet
    .getRange(1, 1, last, 1)
    .getValues()
    .map((row) => String(row[0] ?? ''))
    .join('');
}

function readCache(): string | null {
  try {
    return readCatalogCache(CacheService.getScriptCache()!);
  } catch {
    return null;
  }
}

/** JSON を読んで、今の形式にする（§15.5）。変換できないときは、読んだ内容をそのまま返す。 */
export function upgradedCatalog(json: string): Catalog {
  const value = JSON.parse(json) as unknown;
  const result = upgradeCatalog(value);
  return (result.type === 'unsupported' ? value : result.catalog) as Catalog;
}
/** シートの JSON を Catalog にする。空は null（公開前） */
function parseCatalog(json: string): Catalog | null {
  return json === '' ? null : upgradedCatalog(json);
}

/** ロックを取らずに読む（キャッシュ、なければシート。キャッシュには置かない）。呼ぶ側がロックを持っていても入れ子にならない。公開前は null。受付の値は重ねない。 */
export function readCatalogWithoutLock(spreadsheet: Spreadsheet): Catalog | null {
  const cached = readCache();
  if (cached !== null) return upgradedCatalog(cached);
  return parseCatalog(readPublishedJson(spreadsheet));
}

/** 公開前（メニューのセルが空）は null。受付の値は、公開せずに反映した値を重ねる。 */
export function getCatalog(spreadsheet: Spreadsheet): Catalog | null {
  const cached = readCache();
  const reception = readReceptionCache();
  if (cached !== null && reception !== null) {
    return withReception(upgradedCatalog(cached), reception);
  }

  // 取れなければ、古い内容でキャッシュを上書きしないよう、置かずに読む
  const locked = withLock(LockService.getScriptLock(), 0, () => {
    const json = readPublishedJson(spreadsheet);
    if (json === '') return null;
    const catalog = upgradedCatalog(json);
    const stored = readStoredReception(spreadsheet);
    try {
      putCatalogCache(CacheService.getScriptCache()!, JSON.stringify(catalog), catalog.version);
    } catch {
      // 置けなくても、読んだ内容を返す
    }
    putReceptionCache(stored);
    return withReception(catalog, stored);
  });
  if (locked.ok) return locked.value;
  const catalog = parseCatalog(readPublishedJson(spreadsheet));
  return catalog && withReception(catalog, readStoredReception(spreadsheet));
}
