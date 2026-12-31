// 変更点の計算（publishChanges）のテストで共有する補助。基準の下書き（eightBeans）に、編集を加えた公開中の内容と下書きを作る。ダミーデータだけを使う。
import { toRaw } from './menu-fixtures';
import { beanId, eightBeans } from './publish-book';
import type { PublishChanges } from '../../src/shared/admin-api';
import { buildCatalog } from '../../src/shared/menu/catalog';
import { readMenuSheets } from '../../src/shared/menu/read';
import type { MenuSheets } from '../../src/shared/menu/types';
import type { Catalog, PublishedServerSettings } from '../../src/shared/types';
import { publishChanges } from '../../src/server/admin/publish-changes';

export const META = { version: '20261219-093015-ab12', publishedAt: '2026-12-19T09:30:15+09:00' };
export const SETTINGS: PublishedServerSettings = { notifyEmail: 'owner-notify@example.com' };

export type Edit = (sheets: MenuSheets) => void;
export const none: Edit = () => {};

export const sheetsOf = (...edits: Edit[]): MenuSheets => {
  const sheets = eightBeans();
  for (const edit of edits) edit(sheets);
  return readMenuSheets(toRaw(sheets));
};
/** 編集を加えた入力から作る Catalog（検証の誤りがないこと） */
export const catalogOf = (edit: Edit = none, meta = META): Catalog =>
  buildCatalog(sheetsOf(edit), meta).catalog;

/** base を両方に当てた後、下書きにだけ edit を当てて、変更点を作る */
export function changesOf(edit: Edit, base: Edit = none): PublishChanges {
  const draft = sheetsOf(base, edit);
  return publishChanges(
    buildCatalog(sheetsOf(base), META),
    buildCatalog(draft, META),
    new Set(draft.products.rows.map((r) => r.id)),
  );
}

export const NO_CHANGES: PublishChanges = {
  firstPublish: false,
  count: 0,
  store: {
    accepting: null,
    closedMessage: null,
    notice: null,
    notifyEmail: null,
    settings: [],
    display: [],
  },
  categories: [],
  deliveries: [],
  orderChoices: [],
  options: [],
  iconImages: [],
  orderChanged: [],
  products: [],
  otherChanged: false,
};
export const STORE = NO_CHANGES.store;
/** 変わる欄だけを書いた、期待する変更点 */
export const only = (over: Partial<PublishChanges>): PublishChanges => ({ ...NO_CHANGES, ...over });
export const kenya = { id: beanId(4), name: 'ケニア' };
export const changedBean = {
  ...kenya,
  state: 'changed',
  soldOut: null,
  isNew: null,
  price: null,
  fields: [],
};
