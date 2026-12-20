// システムを更新の、モジュールの2つの欄 align と republish（docs/to-be/spec/loader.md §15.5）。
// どちらもローダーのロックの中で呼ばれる。LockService は使わず、flush もローダーが呼ぶ。
import type { AlignOutcome, ModuleContext, RepublishOutcome } from '../loader/contract';
import { upgradeCatalog } from '../shared/catalog-upgrade';
import type { Catalog } from '../shared/types';
import { readPublishedJson } from './catalog/get-catalog';
import { CATALOG_CACHE, putCatalogCache } from './publish/cache';
import { NEEDS_REPUBLISH_PROPERTY } from './publish/needs-republish';
import { formatPublishedAt } from './publish/version';
import { alignSheets } from './sheets/align';
import { PUBLISHED_DATA_TAB, TABS, splitIntoCells, type TabDef } from './sheets/schema';

/**
 * 「列と行の追加」。定義に合わせる処理 alignSheets を呼ぶ（`_コード` は対象にしない）。
 * 判定に含むタブが1つもないときは、alignSheets が空のスプレッドシートとして作ってしまうので、作らずに止める。
 * options.defs は、新しいバージョンの定義を差し込むテスト用。
 */
export function align(
  ctx: ModuleContext,
  options: { defs?: readonly TabDef[] } = {},
): AlignOutcome {
  const defs = options.defs ?? TABS;
  const names = ctx.spreadsheet.getSheets().map((sheet) => sheet.getName());
  const checked = defs.filter((def) => def.inSetupCheck).map((def) => def.name as string);
  if (!checked.some((name) => names.includes(name))) return { type: 'stopped', missing: checked };
  return alignSheets(ctx.spreadsheet, { defs, random: Math.random });
}

/** 見出しを先に消し、断片を置き、最後に見出しを置く（§3.6）。置くのに失敗しても続ける。 */
function replaceCatalogCache(json: string, catalogVersion: string): void {
  try {
    const cache = CacheService.getScriptCache()!;
    cache.remove(CATALOG_CACHE.headKey);
    putCatalogCache(cache, json, catalogVersion);
  } catch {
    // キャッシュにないときは、読む側がシートから読む
  }
}

/** 作り直せないとき。キャッシュの見出しを消し、記録に日時を書く（4）。 */
function needsRepublish(): RepublishOutcome {
  try {
    CacheService.getScriptCache()!.remove(CATALOG_CACHE.headKey);
  } catch {
    // 消せなくても記録は書く
  }
  PropertiesService.getScriptProperties().setProperty(
    NEEDS_REPUBLISH_PROPERTY,
    formatPublishedAt(new Date()),
  );
  return 'needsRepublish';
}

/**
 * 「メニューの公開のやり直し」。シートの下書きからは作らず、`_公開データ` の公開した内容を読んで行う。
 * サーバーだけが使う設定（D1）は変換せず、書き直さない。
 */
export function republish(ctx: ModuleContext): RepublishOutcome {
  const properties = PropertiesService.getScriptProperties();
  // 1: A 列をつないだ文字列。空なら notPublished
  const json = readPublishedJson(ctx.spreadsheet);
  if (json === '') return 'notPublished';
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return needsRepublish();
  }
  const upgraded = upgradeCatalog(parsed);
  // 4: 今のコードより新しい、整数でない、変換の表にない、変換が例外
  if (upgraded.type === 'unsupported') return needsRepublish();
  const catalogVersion = (upgraded.catalog as unknown as Catalog).version;
  if (upgraded.type === 'current') {
    // 2: 今と同じ形式。書き換えず、キャッシュを置き直す
    replaceCatalogCache(json, catalogVersion);
  } else {
    // 3: 古い形式。A 列だけを書き直す（B1、C1、D1 と、Catalog の version、publishedAt は変えない。_公開の履歴 にも足さない）
    const next = JSON.stringify(upgraded.catalog);
    const sheet = ctx.spreadsheet.getSheetByName(PUBLISHED_DATA_TAB)!;
    const cells = splitIntoCells(next);
    sheet.getRange(1, 1, Math.max(sheet.getLastRow(), cells.length), 1).clearContent();
    sheet.getRange(1, 1, cells.length, 1).setValues(cells.map((cell) => [cell]));
    replaceCatalogCache(next, catalogVersion);
  }
  properties.deleteProperty(NEEDS_REPUBLISH_PROPERTY);
  return 'done';
}
