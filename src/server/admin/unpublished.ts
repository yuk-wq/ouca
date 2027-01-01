// 公開中の内容と下書きを読み、未公開の変更を比べる入力を作る（docs/to-be/spec/admin-api.md §2、§5.2、§5.3）。ホーム、豆の一覧、変更内容の確認が使う。
import type { UnpublishedState } from '../../shared/admin-api';
import { upgradeCatalog } from '../../shared/catalog-upgrade';
import { buildCatalog } from '../../shared/menu/catalog';
import type { MenuSheets } from '../../shared/menu/types';
import { validateMenu } from '../../shared/menu/validate';
import type { Catalog } from '../../shared/types';
import { readPublishedJson } from '../catalog/get-catalog';
import { PUBLISHED_DATA_CELLS, PUBLISHED_DATA_TAB } from '../sheets/schema';
import { UNREADABLE, unpublishedState, type Draft, type Published } from './publish-changes';

type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;

/** 公開中のメニュー。`_公開データ` の A 列を、キャッシュでなくシートから読む。公開前は null。 */
export function readPublished(spreadsheet: Spreadsheet): Published {
  const json = readPublishedJson(spreadsheet);
  if (json === '') return null;
  try {
    const result = upgradeCatalog(JSON.parse(json));
    return result.type === 'unsupported' ? UNREADABLE : (result.catalog as unknown as Catalog);
  } catch {
    return UNREADABLE;
  }
}

/** 公開中のメニューが読めないときの最終公開日時（C1）。日時の形でなければ null。 */
export function readPublishedAt(spreadsheet: Spreadsheet): string | null {
  const cell = spreadsheet
    .getSheetByName(PUBLISHED_DATA_TAB)!
    .getRange(PUBLISHED_DATA_CELLS.publishedAt)
    .getValue();
  const text = String(cell ?? '');
  return /^\d{4}-\d{2}-\d{2}T/.test(text) ? text : null;
}

/** ID を振った後の下書きから、公開中の内容と比べる内容を作る。検証の誤りがあれば null */
export function draftOf(sheets: MenuSheets): Draft | null {
  if (validateMenu(sheets).length > 0) return null;
  return {
    // バージョンと公開日時は比べない
    catalog: buildCatalog(sheets, { version: 'draft', publishedAt: '' }),
    productIds: new Set(sheets.products.rows.map((r) => r.id)),
  };
}

export const unpublishedStateOf = (
  spreadsheet: Spreadsheet,
  draft: ReturnType<typeof draftOf>,
): UnpublishedState => unpublishedState(readPublished(spreadsheet), draft);
