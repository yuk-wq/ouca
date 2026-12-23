// 準備、メニュー 2〜6。
import { historyRow } from '../../../src/server/publish/history';
import { CATALOG_CACHE } from '../../../src/server/publish/cache';
import { ensureRows } from '../../../src/server/publish/publish';
import { readPublishedJson } from '../../../src/server/catalog/get-catalog';
import {
  ORDERS_TAB,
  ORDER_LINES_TAB,
  PUBLISH_HISTORY,
  PUBLISH_HISTORY_TAB,
  TABS,
  historyHeaders,
} from '../../../src/server/sheets/schema';
import { SCHEMA_VERSION, type ProductRow } from '../../../src/shared/types';
import { DUMMY_ICONS } from './data';
import {
  book,
  callAdmin,
  catalogReply,
  columnOf,
  columnValues,
  dataRows,
  flush,
  publish,
  settingCell,
  sheetOf,
  toast,
} from './gas';
import { judgeD1 } from './judge-order';
import { judgeB1 } from './judge-publish';
import type { Judgement } from './judgement';
import { RESULT_TAB, writeResult } from './results';
import { runSteps, type Step } from './runner';
import { TOASTS } from './texts';

declare function installTestBundle(): void;

const TRIGGER_HANDLER = 'u2OnOpen_';
const PROPERTY_PREFIX = 'OUCA_';

/** 1つの確認を行い、結果を書く。例外は NG と例外の種類にする */
function record(step: Step): void {
  runSteps({
    steps: [step],
    done: new Set(),
    now: () => Date.now(),
    record: (s, judgement) => writeResult(s.id, s.title, judgement),
  });
}

function removeTriggers(): void {
  for (const trigger of ScriptApp.getProjectTriggers()) {
    if (trigger.getHandlerFunction() === TRIGGER_HANDLER) ScriptApp.deleteTrigger(trigger);
  }
}

export function prepare(): void {
  const spreadsheet = book();
  // すべてのタブは消せないので、空のタブを先に足す
  if (!spreadsheet.getSheetByName('シート1')) spreadsheet.insertSheet('シート1', 0);
  const names: string[] = [...TABS.map((t) => t.name), RESULT_TAB];
  for (const sheet of spreadsheet.getSheets()) {
    if (names.includes(sheet.getName())) spreadsheet.deleteSheet(sheet);
  }
  const properties = PropertiesService.getScriptProperties();
  for (const key of Object.keys(properties.getProperties())) {
    if (key.startsWith(PROPERTY_PREFIX)) properties.deleteProperty(key);
  }
  CacheService.getScriptCache()!.remove(CATALOG_CACHE.headKey);
  installTestBundle();
  removeTriggers();
  ScriptApp.newTrigger(TRIGGER_HANDLER).forSpreadsheet(spreadsheet).onOpen().create();
  flush();
  toast(TOASTS.prepared);
  console.log(`u2Prepare: ${TOASTS.prepared}`);
}

function stepB1(): Judgement {
  const cell = sheetOf('豆').getRange(2, columnOf('豆', 'price100g'));
  const id = String(columnValues('豆', 'id')[0]);
  const { data: catalog, systemVersion } = catalogReply();
  const admin = callAdmin<{ products: ProductRow[] }>({
    op: 'listProducts',
    systemVersion,
    args: {},
  });
  return judgeB1({
    value: cell.getValue(),
    display: cell.getDisplayValues()[0]?.[0] ?? '',
    publishedPrice: catalog?.products.find((p) => p.id === id)?.price100g,
    adminPrice: admin.data?.products.find((p) => p.id === id)?.price100g,
  });
}

export function publishClosed(): void {
  record({ id: 'B1', title: '桁区切りの価格', run: stepB1 });
  settingCell('受付中').setValue(false);
  flush();
  publish();
}

export function publishFresh(): void {
  settingCell('受付中').setValue(true);
  flush();
  CacheService.getScriptCache()!.remove(CATALOG_CACHE.headKey);
  publish();
}

function stepD1(): Judgement {
  const orderNos = columnValues(ORDERS_TAB, 'orderNo').map(String);
  const requestIds = columnValues(ORDERS_TAB, 'requestId').map(String);
  const names = columnValues(ORDERS_TAB, 'name').map(String);
  return judgeD1({
    orders: orderNos.map((orderNo, i) => ({
      orderNo,
      requestId: requestIds[i] ?? '',
      name: names[i] ?? '',
    })),
    lineOrderNos: columnValues(ORDER_LINES_TAB, 'orderNo').map(String),
  });
}

export function checkOrders(): void {
  record({ id: 'D1', title: '注文の記録の重複', run: stepD1 });
  toast(TOASTS.ordersChecked);
}

/** 1回の書き込みの行の数 */
const HISTORY_CHUNK = 5;

function stepGrowHistory(): Judgement {
  const sheet = sheetOf(PUBLISH_HISTORY_TAB);
  const published = readPublishedJson(book());
  const menu = published === '' ? {} : (JSON.parse(published) as object);
  const content = JSON.stringify({ ...menu, addedIcons: DUMMY_ICONS });
  const rows = Array.from({ length: PUBLISH_HISTORY.keep }, (_, i) =>
    historyRow({
      publishedAt: '2026-01-01T00:00:00+09:00',
      schemaVersion: SCHEMA_VERSION,
      catalogVersion: `u2-grow-${i + 1}`,
      content,
    }),
  );
  const width = rows[0]!.length;
  sheet.getRange(1, 1, 1, width).setValues([historyHeaders(width - 3)]);
  ensureRows(sheet, 1 + rows.length);
  for (let at = 0; at < rows.length; at += HISTORY_CHUNK) {
    const chunk = rows.slice(at, at + HISTORY_CHUNK);
    const range = sheet.getRange(2 + at, 1, chunk.length, width);
    range.setNumberFormat('@');
    range.setValues(chunk);
    flush();
  }
  return { verdict: '記録', actual: `${rows.length}行、内容 ${content.length}字` };
}

export function growHistory(): void {
  record({ id: 'メニュー5', title: '公開の履歴を大きくする', run: stepGrowHistory });
  toast(TOASTS.historyGrown);
}

export function cleanUp(): void {
  removeTriggers();
  const count = dataRows(PUBLISH_HISTORY_TAB);
  if (count > 0) sheetOf(PUBLISH_HISTORY_TAB).deleteRows(2, count);
  toast(TOASTS.cleanedUp);
}
