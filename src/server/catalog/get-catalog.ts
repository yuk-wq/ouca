// getCatalog: 公開済みのメニュー（Catalog）を返す（docs/to-be/spec/loader.md §3.6）。
import type { Catalog } from '../../shared/types';
import { withLock } from '../../shared/lock';
import { putCatalogCache, readCatalogCache } from '../publish/cache';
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

/** シートの JSON を Catalog にする。空は null（公開前） */
function parseCatalog(json: string): Catalog | null {
  return json === '' ? null : (JSON.parse(json) as Catalog);
}

/** ロックを取らずに読む（キャッシュ、なければシート。キャッシュには置かない）。呼ぶ側がロックを持っていても入れ子にならない。公開前は null。 */
export function readCatalogWithoutLock(spreadsheet: Spreadsheet): Catalog | null {
  const cached = readCache();
  if (cached !== null) return JSON.parse(cached) as Catalog;
  return parseCatalog(readPublishedJson(spreadsheet));
}

/** 公開前（メニューのセルが空）は null。 */
export function getCatalog(spreadsheet: Spreadsheet): Catalog | null {
  const cached = readCache();
  if (cached !== null) return JSON.parse(cached) as Catalog;

  // 取れなければ、古い内容でキャッシュを上書きしないよう、置かずに読む
  const locked = withLock(LockService.getScriptLock(), 0, () => {
    const json = readPublishedJson(spreadsheet);
    if (json === '') return null;
    const catalog = JSON.parse(json) as Catalog;
    try {
      putCatalogCache(CacheService.getScriptCache()!, json, catalog.version);
    } catch {
      // 置けなくても、読んだ内容を返す
    }
    return catalog;
  });
  if (locked.ok) return locked.value;
  return parseCatalog(readPublishedJson(spreadsheet));
}
