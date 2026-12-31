// 公開中の内容と下書きを読み、未公開の変更を比べる入力を作る（docs/to-be/spec/admin-api.md §2、§5.2、§5.3）。ホーム、豆の一覧、変更内容の確認が使う。
import type { UnpublishedState } from '../../shared/admin-api';
import { buildCatalog } from '../../shared/menu/catalog';
import type { MenuSheets } from '../../shared/menu/types';
import { validateMenu } from '../../shared/menu/validate';
import type { PublishedServerSettings } from '../../shared/types';
import { readPublishedJson, upgradedCatalog } from '../catalog/get-catalog';
import { PUBLISHED_DATA_CELLS, PUBLISHED_DATA_TAB } from '../sheets/schema';
import { unpublishedState, type DraftContent, type PublishedContent } from './publish-changes';

type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;

/**
 * 公開中の内容。`_公開データ` の A 列と D1 を、キャッシュでなくシートから読む。公開前は null。
 * D1 が空か、JSON として読めないときは serverSettings を null にする（例外にしない）。
 */
export function readPublished(spreadsheet: Spreadsheet): PublishedContent | null {
  const json = readPublishedJson(spreadsheet);
  if (json === '') return null;
  const catalog = upgradedCatalog(json);
  const cell = spreadsheet
    .getSheetByName(PUBLISHED_DATA_TAB)!
    .getRange(PUBLISHED_DATA_CELLS.serverSettings)
    .getValue();
  try {
    const settings = JSON.parse(String(cell)) as Partial<PublishedServerSettings> | null;
    const ok = typeof settings?.notifyEmail === 'string';
    return { catalog, serverSettings: ok ? (settings as PublishedServerSettings) : null };
  } catch {
    return { catalog, serverSettings: null };
  }
}

/** ID を振った後の下書きから、公開中の内容と比べる内容を作る。検証の誤りがあれば null */
export function draftOf(
  sheets: MenuSheets,
): (DraftContent & { productIds: ReadonlySet<string> }) | null {
  if (validateMenu(sheets).length > 0) return null;
  return {
    // バージョンと公開日時は比べない
    ...buildCatalog(sheets, { version: 'draft', publishedAt: '' }),
    productIds: new Set(sheets.products.rows.map((r) => r.id)),
  };
}

export const unpublishedStateOf = (
  spreadsheet: Spreadsheet,
  draft: ReturnType<typeof draftOf>,
): UnpublishedState => unpublishedState(readPublished(spreadsheet), draft);
