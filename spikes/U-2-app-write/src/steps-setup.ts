// A1〜A5（初期設定の結果と、定義に合わせる処理）。
import { readCellPointer, inspectSlot } from '../../../src/loader/bundle-store';
import { encodePointer, parsePointer, parseSlotHeader } from '../../../src/loader/codec';
import { ACTIVE_BUNDLE_PROPERTY, createRun, readProps } from '../../../src/loader/runtime';
import {
  CODE_TAB,
  DASHBOARD_TAB,
  ERROR_LOG_TAB,
  TABS,
  type TabName,
} from '../../../src/server/sheets/schema';
import { book, callAdmin, columnOf, columnValues, flush, sheetOf, type Sheet } from './gas';
import {
  changedTabs,
  judgeA1,
  judgeA2,
  judgeA3,
  judgeA4,
  judgeA5,
  type TabLook,
} from './judge-setup';
import type { Judgement } from './judgement';

export function lookOf(name: TabName): TabLook {
  const sheet = book().getSheetByName(name);
  if (!sheet) {
    const none = { exists: false, hidden: false, color: null };
    return { name, ...none, sheetProtections: [], rangeProtections: [] };
  }
  const protections = (type: GoogleAppsScript.Spreadsheet.ProtectionType) =>
    sheet.getProtections(type).map((p) => p.isWarningOnly());
  return {
    name,
    exists: true,
    hidden: sheet.isSheetHidden(),
    color: sheet.getTabColor(),
    sheetProtections: protections(SpreadsheetApp.ProtectionType.SHEET),
    rangeProtections: protections(SpreadsheetApp.ProtectionType.RANGE),
  };
}

export function stepA1(): Judgement {
  return judgeA1({
    tabs: TABS.map((t) => lookOf(t.name)),
    hasDefaultSheet: book().getSheetByName('シート1') !== null,
  });
}

export function stepA2(): Judgement {
  const header = parseSlotHeader(sheetOf(CODE_TAB).getRange(1, 1).getValue());
  const property = parsePointer(readProps()[ACTIVE_BUNDLE_PROPERTY]);
  const cell = readCellPointer(book());
  const reply = callAdmin<{ activeSlot: string }>({ op: 'getSystemVersion', args: {} });
  return judgeA2({
    slotReadable: inspectSlot(book(), 'A') !== null,
    propertyPointer: property && encodePointer(property),
    cellPointer: cell && encodePointer(cell),
    activeSlot: reply.ok ? reply.data?.activeSlot : reply.code,
    files: (header?.files ?? []).map((f) => ({ name: f.name, chars: f.length })),
  });
}

const chartTitles = (): string[] =>
  sheetOf(DASHBOARD_TAB)
    .getCharts()
    .map((c) => String(c.getOptions().get('title')));

export const stepA3 = (): Judgement => judgeA3(chartTitles());

export function stepA4(): Judgement {
  const values = columnValues('豆', 'visible');
  const sheet = sheetOf('豆');
  const displays =
    values.length === 0
      ? []
      : sheet.getRange(2, columnOf('豆', 'visible'), values.length, 1).getDisplayValues();
  return judgeA4(
    values.map((value, i) => ({ value, display: displays[i]?.[0] ?? '' })),
    sheet.getLastRow(),
  );
}

const allValues = (sheet: Sheet): string => {
  const rows = sheet.getLastRow();
  const columns = sheet.getLastColumn();
  return JSON.stringify(
    rows > 0 && columns > 0 ? sheet.getRange(1, 1, rows, columns).getValues() : [],
  );
};

const snapshot = (): Record<string, string> =>
  Object.fromEntries(
    book()
      .getSheets()
      .filter((s) => s.getName() !== ERROR_LOG_TAB)
      .map((s) => [s.getName(), allValues(s)]),
  );

export function stepA5(): Judgement {
  const before = snapshot();
  const log = book().getSheetByName(ERROR_LOG_TAB);
  if (log) book().deleteSheet(log);
  const beans = sheetOf('豆');
  const column = columnOf('豆', 'category');
  beans.getRange(2, column, beans.getMaxRows() - 1, 1).clearDataValidations();
  const dashboard = sheetOf(DASHBOARD_TAB);
  const chart = dashboard.getCharts()[0];
  if (chart) dashboard.removeChart(chart);
  flush();

  const props = readProps();
  const run = createRun(props, book(), parsePointer(props[ACTIVE_BUNDLE_PROPERTY])!);
  run.method('setup')(run.ctx());
  flush();

  const rule = beans.getRange(2, column).getDataValidation();
  return judgeA5({
    log: lookOf(ERROR_LOG_TAB),
    validation: rule && {
      type: String(rule.getCriteriaType()),
      allowInvalid: rule.getAllowInvalid(),
    },
    chartTitles: chartTitles(),
    changed: changedTabs(before, snapshot()),
  });
}
