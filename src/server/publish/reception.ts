// 公開中の受付の値の置き場（`_公開データ` の D1）、読み方、キャッシュ（#273。docs/to-be/spec/loader.md §3.6）。
// 公開しないで反映するので、メニュー全体の JSON（A列）とキャッシュと分けて持つ。
import { readSettings } from '../../shared/menu/read';
import { settingRowsByName } from '../../shared/menu/settings';
import type { SettingSheetRow, SheetRows } from '../../shared/menu/types';
import { RECEPTION_FIELDS } from '../../shared/reception';
import type { Catalog, Reception } from '../../shared/types';
import { readPublishedJson, upgradedCatalog } from '../catalog/get-catalog';
import { readSheetValues } from '../sheets/io';
import {
  MENU_TABS,
  PUBLISHED_DATA_CELLS,
  PUBLISHED_DATA_TAB,
  SETTING_ROWS,
} from '../sheets/schema';
import { CATALOG_CACHE } from './cache';

type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;

export const RECEPTION_CACHE_KEY = 'OUCA_M_RECEPTION';

// ---------------------------------------------------------------------------
// 純粋関数
// ---------------------------------------------------------------------------

/** 型の合う欄だけを拾う。欄の欠けで、ほかの欄（停止の値など）が失われないようにする */
function pickReception(value: unknown): Partial<Reception> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const v = value as Record<string, unknown>;
  return {
    ...(typeof v.accepting === 'boolean' ? { accepting: v.accepting } : {}),
    ...(typeof v.closedMessage === 'string' ? { closedMessage: v.closedMessage } : {}),
    ...(typeof v.notice === 'string' ? { notice: v.notice } : {}),
  };
}

/** JSON のオブジェクトとして読めなければ null */
function parseObject(text: string): object | null {
  try {
    const v: unknown = JSON.parse(text);
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

/** D1 の文字を読む。読めない内容（空、通知先メールだけの古い内容など）の欄は持たない。例外を出さない */
export const parseReception = (text: string): Partial<Reception> =>
  pickReception(parseObject(text));

const isComplete = (v: Partial<Reception>): v is Reception =>
  RECEPTION_FIELDS.every((field) => v[field] !== undefined);

/** メニューの受付の値を、公開せずに反映した値に置き換える */
export const withReception = (catalog: Catalog, reception: Partial<Reception>): Catalog => ({
  ...catalog,
  settings: { ...catalog.settings, ...reception },
});

export type SheetReception = {
  values: Reception;
  revisions: Record<keyof Reception, number>;
};

/** 設定タブの受付の3行。行がなければ false と ''、更新番号は 0 */
export function sheetReception(settings: SheetRows<SettingSheetRow>): SheetReception {
  const nameOf = (field: keyof Reception) => SETTING_ROWS.find((s) => s.field === field)!.name;
  const valueOf = (field: keyof Reception) => settingRowsByName(settings, nameOf(field))[0]?.value;
  const revisionOf = (field: keyof Reception) =>
    settings.rows.find((r) => r.name === nameOf(field))?.revision ?? 0;
  const textOf = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    values: {
      accepting: valueOf('accepting') === true,
      closedMessage: textOf(valueOf('closedMessage')),
      notice: textOf(valueOf('notice')),
    },
    revisions: {
      accepting: revisionOf('accepting'),
      closedMessage: revisionOf('closedMessage'),
      notice: revisionOf('notice'),
    },
  };
}

// ---------------------------------------------------------------------------
// シート
// ---------------------------------------------------------------------------

function publishedSheet(spreadsheet: Spreadsheet): GoogleAppsScript.Spreadsheet.Sheet {
  const sheet = spreadsheet.getSheetByName(PUBLISHED_DATA_TAB);
  if (!sheet) throw new Error(`${PUBLISHED_DATA_TAB} is missing`);
  return sheet;
}

export function readSheetReception(spreadsheet: Spreadsheet): SheetReception {
  const sheet = spreadsheet.getSheetByName(MENU_TABS.settings);
  if (!sheet) throw new Error(`${MENU_TABS.settings}タブがありません`);
  return sheetReception(readSettings(readSheetValues(sheet)));
}

/** D1 の値 */
export const readStoredReception = (spreadsheet: Spreadsheet): Partial<Reception> =>
  parseReception(
    String(
      publishedSheet(spreadsheet).getRange(PUBLISHED_DATA_CELLS.serverSettings).getValue() ?? '',
    ),
  );

/** 公開中のメニューの受付の値。読めない内容は、ないものとして扱う */
function publishedReception(spreadsheet: Spreadsheet): Partial<Reception> {
  try {
    return pickReception(upgradedCatalog(readPublishedJson(spreadsheet)).settings);
  } catch {
    return {};
  }
}

/**
 * 今アプリに出ている受付の値。公開前は null。欄ごとに、D1、公開中のメニュー、設定タブの順で読む。
 * D1 にそろっていれば、A列の全体は読まない。
 */
export function currentReception(spreadsheet: Spreadsheet): Reception | null {
  const [first = []] = publishedSheet(spreadsheet).getRange(1, 1, 1, 4).getValues();
  if (String(first[0] ?? '') === '') return null;
  const stored = parseReception(String(first[3] ?? ''));
  if (isComplete(stored)) return stored;
  const merged = { ...publishedReception(spreadsheet), ...stored };
  return isComplete(merged) ? merged : { ...readSheetReception(spreadsheet).values, ...merged };
}

// ---------------------------------------------------------------------------
// キャッシュ
// ---------------------------------------------------------------------------

/** ないか、読めなければ null */
export function readReceptionCache(): Partial<Reception> | null {
  try {
    const text = CacheService.getScriptCache()!.get(RECEPTION_CACHE_KEY);
    const value = text === null ? null : parseObject(text);
    return value === null ? null : pickReception(value);
  } catch {
    return null;
  }
}

/** 消せなくても続ける。注文は D1 をシートから読むので、古い値で注文を受けることはない */
export function removeReceptionCache(): void {
  try {
    CacheService.getScriptCache()!.remove(RECEPTION_CACHE_KEY);
  } catch {
    // 期限で消える
  }
}

/** 古い値を消してから置く。置けなければ（1つの値の上限を超える長い文など）、読む側がシートから読む */
export function putReceptionCache(values: Partial<Reception>): void {
  removeReceptionCache();
  try {
    CacheService.getScriptCache()!.put(
      RECEPTION_CACHE_KEY,
      JSON.stringify(values),
      CATALOG_CACHE.seconds,
    );
  } catch {
    // 読む側がシートから読む
  }
}
