// 受付の値（受付中、受付停止の文言、お知らせ）の欄名、D1 に置く JSON、字数の上限（#273）。純粋関数。
import { CELL_LIMITS, MENU_TABS, SETTING_ROWS } from '../server/sheets/schema';
import type { Reception, ValidationError } from './types';

export const RECEPTION_FIELDS = [
  'accepting',
  'closedMessage',
  'notice',
] as const satisfies readonly (keyof Reception)[];

export const isReceptionField = (key: string): key is keyof Reception =>
  (RECEPTION_FIELDS as readonly string[]).includes(key);

export const receptionJson = ({ accepting, closedMessage, notice }: Reception): string =>
  JSON.stringify({ accepting, closedMessage, notice });

/** D1 の1セルに入る長さか */
export const receptionFits = (values: Reception): boolean =>
  receptionJson(values).length <= CELL_LIMITS.maxChars;

const nameOf = (field: keyof Reception): string =>
  SETTING_ROWS.find((s) => s.field === field)!.name;

/** 長すぎる誤り（validation.md §2.11） */
export function receptionTooLongError(closedRow: number, noticeRow: number): ValidationError {
  const closed = nameOf('closedMessage');
  return {
    tab: MENU_TABS.settings,
    places: [closedRow, noticeRow].sort((a, b) => a - b).map((row) => ({ row, rowId: null })),
    column: closed,
    setting: 'closedMessage',
    message: `${MENU_TABS.settings} ${closedRow}行目『${closed}』と${noticeRow}行目『${nameOf('notice')}』の文が長すぎます。短くしてください`,
    target: '受付の停止・再開',
    content:
      '停止中の画面に出す文と注文アプリ上部に出す案内が長すぎます。短くしてから、もう一度反映してください',
  };
}
