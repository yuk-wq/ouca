// getCatalog のテストが共有する補助（T4-3。#28）。`_公開データ` に、公開済みのメニューを置く。ダミーデータだけを使う。
import type { Gas } from '../fakes/gas';
import { installGas } from '../fakes/gas';
import { splitIntoCells } from '../../src/server/sheets/schema';
import { publishMenu } from '../../src/server/publish/publish';
import type { Catalog } from '../../src/shared/types';
import { bookWith, eightBeans, publishedMenuJson } from './publish-book';
import { ctxOf } from './sheet-book';

let sample: string | undefined;

/** 公開の処理が作った、本物の形の Catalog の JSON（8種類の豆）。 */
export function sampleCatalogJson(): string {
  if (sample === undefined) {
    const gas = bookWith(eightBeans());
    publishMenu(ctxOf());
    sample = publishedMenuJson(gas);
  }
  return sample;
}

/** 足したアイコンを含み、キャッシュの1つの値の上限（100KB）を超える Catalog の JSON。 */
export function bigCatalogJson(): string {
  const catalog = JSON.parse(sampleCatalogJson()) as Catalog;
  catalog.addedIcons = { 追加_大きい: `data:image/png;base64,${'A'.repeat(130000)}` };
  return JSON.stringify(catalog);
}

export const catalogOf = (json: string): Catalog => JSON.parse(json) as Catalog;

/** 通知先メールを入れた D1（公開中のサーバー用の設定）。お客さんに出さない値。 */
export const NOTIFY_EMAIL = 'notify-secret@example.com';

/** `_公開データ` を置く。メニューは splitIntoCells で分けて A 列に置き、B1 から D1 にメニューのバージョン、公開日時、サーバー用の設定を置く。 */
export function placePublished(gas: Gas, json: string): void {
  const catalog = catalogOf(json);
  const parts = splitIntoCells(json);
  const rows: unknown[][] = parts.map((p, i) =>
    i === 0
      ? [p, catalog.version, catalog.publishedAt, JSON.stringify({ notifyEmail: NOTIFY_EMAIL })]
      : [p],
  );
  gas.addTab('_公開データ', rows);
}

/** 空のテストダブルのスプレッドシートに `_公開データ` を置く。 */
export function gasWithPublished(json: string = sampleCatalogJson()): Gas {
  const gas = installGas();
  placePublished(gas, json);
  gas.resetRecords();
  return gas;
}
