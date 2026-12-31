// 受付日時の文字の読み取り（docs/to-be/spec/admin-api.md §5.6）。注文の一覧とダッシュボードで同じ規則を使う。

const LEADING_DATE = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/;

/**
 * 受付日時の文字の時刻。年月日（4桁の年、「-」か「/」区切り）で始まらない文字は読めないとして NaN。
 * Date.parse だけでは「12/3」や「きのう 3」が 2001 年の日時になる
 */
export function receivedMs(text: string): number {
  const s = text.trim();
  return LEADING_DATE.test(s) ? Date.parse(s) : NaN;
}

/** 受付日時の文字にある年月日（YYYY-MM-DD）。読めなければ null */
export function receivedDate(text: string): string | null {
  const m = LEADING_DATE.exec(text.trim());
  if (!m || Number.isNaN(receivedMs(text))) return null;
  const [, y, month = '', day = ''] = m;
  return `${y}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}
