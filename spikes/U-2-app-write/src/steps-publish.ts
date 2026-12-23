// A6（公開と誤りのメモ）と A7（長いメニューと足したアイコン）。
import { CATALOG_CACHE } from '../../../src/server/publish/cache';
import { inputText } from '../../../src/server/sheets/io';
import {
  MENU_TABS,
  PUBLISHED_DATA_CELLS,
  PUBLISHED_DATA_TAB,
  PUBLISH_HISTORY_TAB,
} from '../../../src/server/sheets/schema';
import { DUMMY_ICONS, LONG_DESCRIPTIONS } from './data';
import {
  catalogReply,
  columnOf,
  columnValues,
  dataRows,
  flush,
  publish,
  restore,
  sheetOf,
} from './gas';
import { judgeA6, judgeA7, type NoteAt, type SplitObservation } from './judge-publish';
import type { Judgement } from './judgement';

const OWN_NOTE = 'U-2 の確認のメモ';

/** 検証する12のタブの、すべてのメモ */
function validatedNotes(): NoteAt[] {
  return Object.entries(MENU_TABS)
    .filter(([key]) => key !== 'customers')
    .flatMap(([, tab]) => {
      const sheet = sheetOf(tab);
      const rows = sheet.getLastRow();
      if (rows < 1) return [];
      const notes = sheet.getRange(1, 1, rows, sheet.getMaxColumns()).getNotes();
      return notes.flatMap((line, r) =>
        line.flatMap((note, c) => (note ? [{ tab, row: r + 1, column: c + 1, note }] : [])),
      );
    });
}

/** `_公開データ` の A〜D 列の全部 */
function publishedData(): string {
  const sheet = sheetOf(PUBLISHED_DATA_TAB);
  return JSON.stringify(sheet.getRange(1, 1, Math.max(sheet.getLastRow(), 1), 4).getValues());
}

const setNote = (range: GoogleAppsScript.Spreadsheet.Range, note: string): void => {
  // null でメモを消す
  range.setNotes([[note === '' ? null : note]] as string[][]);
};

export function stepA6(): Judgement {
  const roast = columnValues('項目', 'name').indexOf('焙煎度');
  const roastId = String(columnValues('項目', 'id')[roast]);
  const beans = sheetOf('豆');
  const valuesColumn = columnOf('豆', 'values');
  const descriptionColumn = columnOf('豆', 'description');
  const valuesCell = beans.getRange(3, valuesColumn);
  const ownCell = beans.getRange(2, descriptionColumn);
  const savedValues = valuesCell.getValue();
  const savedNote = ownCell.getNotes()[0]?.[0] ?? '';
  const historyBefore = dataRows(PUBLISH_HISTORY_TAB);
  try {
    const firstPublished = publish();
    const dataCells = (
      sheetOf(PUBLISHED_DATA_TAB).getRange(1, 1, 1, 4).getDisplayValues()[0] ?? []
    ).map(String);
    const historyAfterFirst = dataRows(PUBLISH_HISTORY_TAB);

    setNote(ownCell, OWN_NOTE);
    const values = JSON.parse(String(savedValues)) as Record<string, unknown>;
    delete values[roastId];
    valuesCell.setValue(JSON.stringify(values));
    flush();
    const dataBeforeSecond = publishedData();
    publish();
    const dataAfterSecond = publishedData();
    const historyAfterSecond = dataRows(PUBLISH_HISTORY_TAB);
    const secondNotes = validatedNotes();

    restore(valuesCell, savedValues);
    flush();
    const thirdPublished = publish();
    return judgeA6({
      dataCells,
      firstPublished,
      historyBefore,
      historyAfterFirst,
      dataBeforeSecond,
      dataAfterSecond,
      historyAfterSecond,
      secondNotes,
      errorCell: { tab: '豆', row: 3, column: valuesColumn },
      ownNote: { tab: '豆', row: 2, column: descriptionColumn, note: OWN_NOTE },
      thirdPublished,
      thirdNotes: validatedNotes(),
    });
  } finally {
    restore(valuesCell, savedValues);
    setNote(ownCell, savedNote);
    flush();
  }
}

/** `_公開データ` の A 列と、履歴の最後の行の内容の列の、空でないセル */
function observeSplit(
  descriptions: Record<string, string>,
  icons: Record<string, string>,
): SplitObservation {
  const cellsOf = (range: GoogleAppsScript.Spreadsheet.Range) => {
    const values = range.getValues().flat() as unknown[];
    const formulas = range.getFormulas().flat();
    const used = values.map((v, i) => v !== '' || formulas[i] !== '');
    return {
      values: values.filter((_, i) => used[i]),
      formulas: formulas.filter((_, i) => used[i]),
    };
  };
  const data = sheetOf(PUBLISHED_DATA_TAB);
  const history = sheetOf(PUBLISH_HISTORY_TAB);
  const menu = cellsOf(data.getRange(1, 1, data.getLastRow(), 1));
  // 内容の列は D から右
  const row = cellsOf(history.getRange(history.getLastRow(), 4, 1, history.getLastColumn() - 3));
  return {
    cells: menu.values,
    formulas: menu.formulas,
    historyCells: row.values,
    historyFormulas: row.formulas,
    version: String(data.getRange(PUBLISHED_DATA_CELLS.version).getValue()),
    descriptions,
    icons,
  };
}

/** アイコンタブに、ダミーの足したアイコンがなければ足す */
function addIcons(): void {
  const names = columnValues('アイコン', 'name').map(String);
  const sheet = sheetOf('アイコン');
  for (const [name, image] of Object.entries(DUMMY_ICONS)) {
    if (names.includes(name)) continue;
    const row = sheet.getLastRow() + 1;
    sheet.getRange(row, columnOf('アイコン', 'name')).setValue(inputText(name));
    sheet.getRange(row, columnOf('アイコン', 'image')).setValue(inputText(image));
    sheet.getRange(row, columnOf('アイコン', 'revision')).setValue(0);
  }
}

export function stepA7(): Judgement {
  const beans = sheetOf('豆');
  const names = Object.keys(DUMMY_ICONS);
  const descriptions = LONG_DESCRIPTIONS.map((_, i) =>
    beans.getRange(2 + i, columnOf('豆', 'description')),
  );
  const icons = names.map((_, i) => beans.getRange(2 + i, columnOf('豆', 'icon')));
  const savedDescriptions = descriptions.map((r) => r.getValue());
  const savedIcons = icons.map((r) => r.getValue());
  const restoreDescriptions = () =>
    descriptions.forEach((r, i) => restore(r, savedDescriptions[i]));
  let iconsPublished = false;
  try {
    descriptions.forEach((r, i) => r.setValue(inputText(LONG_DESCRIPTIONS[i]!)));
    flush();
    publish();
    const ids = columnValues('豆', 'id').map(String);
    const first = observeSplit(
      Object.fromEntries(LONG_DESCRIPTIONS.map((d, i) => [ids[i]!, d])),
      {},
    );
    restoreDescriptions();

    addIcons();
    // 豆のアイコンの欄は候補だけを受け取るので、候補を先に反映する
    flush();
    icons.forEach((r, i) => r.setValue(names[i]));
    flush();
    iconsPublished = publish();
    const second = observeSplit({}, DUMMY_ICONS);

    const cache = CacheService.getScriptCache()!;
    cache.remove(CATALOG_CACHE.headKey);
    const firstReply = catalogReply();
    const head = cache.get(CATALOG_CACHE.headKey);
    const secondReply = catalogReply();
    const found = Object.keys(firstReply.data?.addedIcons ?? {});
    return judgeA7({
      first,
      second,
      cache: {
        firstOk: firstReply.ok,
        secondOk: secondReply.ok,
        parts: head ? (JSON.parse(head) as { count: number }).count : null,
        same: JSON.stringify(firstReply.data) === JSON.stringify(secondReply.data),
        icons: names.filter((n) => found.includes(n)).length,
        expectedIcons: names.length,
      },
    });
  } finally {
    restoreDescriptions();
    // 公開できたら、web-check が大きいメニューの時間を測れるように、豆のアイコンを残す
    if (!iconsPublished) icons.forEach((r, i) => restore(r, savedIcons[i]));
    flush();
  }
}
