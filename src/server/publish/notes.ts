// 誤りの場所に付けるセルのメモ（docs/to-be/spec/validation.md §1.5）。メモの置き場の計算と、消すメモの判断は純粋関数。
import { MENU_TABS, VALIDATED_TABS, findHeaderIndex } from '../sheets/schema';
import type { ValidatedTab, ValidationError } from '../../shared/types';

/** 公開が付けるメモの先頭。次の公開の前に、この文字で始まるメモだけを消す。 */
export const OUCA_NOTE_PREFIX = 'OUCA:';

/** 行と列はシートの番号（1 から数える）。 */
export type NoteCell = { tab: ValidatedTab; row: number; column: number; note: string };

/** 設定タブの誤りの column は設定名。メモは値のセルに付ける。 */
const SETTING_VALUE_HEADER = '値';

/**
 * 誤りから、メモを付けるセルを決める。headers は、タブごとの1行目の見出し。
 * `places` が空の誤り、`column` が null の誤り、見出しに列がない誤りには付けない。同じセルの誤りは、改行で1つにまとめる。
 */
export function planNotes(
  errors: readonly ValidationError[],
  headers: Partial<Record<ValidatedTab, readonly string[]>>,
): NoteCell[] {
  const cells = new Map<string, NoteCell & { messages: string[] }>();
  for (const error of errors) {
    if (error.column === null) continue;
    const header = error.tab === MENU_TABS.settings ? SETTING_VALUE_HEADER : error.column;
    const index = findHeaderIndex(headers[error.tab] ?? [], header);
    if (index < 0) continue;
    for (const place of error.places) {
      const key = `${error.tab}\t${place.row}\t${index}`;
      const cell = cells.get(key) ?? {
        tab: error.tab,
        row: place.row,
        column: index + 1,
        note: '',
        messages: [],
      };
      cell.messages.push(error.message);
      cells.set(key, cell);
    }
  }
  return [...cells.values()]
    .sort(
      (a, b) =>
        VALIDATED_TABS.indexOf(a.tab) - VALIDATED_TABS.indexOf(b.tab) ||
        a.row - b.row ||
        a.column - b.column,
    )
    .map(({ tab, row, column, messages }) => ({
      tab,
      row,
      column,
      note: `${OUCA_NOTE_PREFIX} ${messages.join('\n')}`,
    }));
}

/**
 * メモの2次元配列から、「OUCA:」で始まるメモを消す形にした配列を返す。消すセルとメモのないセル（空の文字）は null（setNotes は null でメモを消す）。
 * 消すメモがなければ null（何も書かない）。
 */
export function withoutOucaNotes(
  notes: readonly (readonly string[])[],
): (string | null)[][] | null {
  let changed = false;
  const next = notes.map((row) =>
    row.map((note) => {
      if (note.startsWith(OUCA_NOTE_PREFIX)) {
        changed = true;
        return null;
      }
      return note === '' ? null : note;
    }),
  );
  return changed ? next : null;
}
