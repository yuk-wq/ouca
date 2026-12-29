// 通知メールの件名と本文、送信の失敗の理由（docs/to-be/spec/validation.md §6.1、§6.2）。純粋関数。
import type { OrderLineRow, OrderRow } from '../../shared/types';
import { choicesLabel } from './rows';

const yen = (n: number): string => `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}円`;

/** `2026-11-21T09:30:00+09:00` を `2026/11/21 09:30` にする（受付日時は日本時間で書いてある） */
const dateTimeOf = (iso: string): string =>
  `${iso.slice(0, 10).replace(/-/g, '/')} ${iso.slice(11, 16)}`;

export function buildNotifyMail(
  order: OrderRow,
  lines: readonly OrderLineRow[],
): { subject: string; body: string } {
  const details = lines.map(
    (l) =>
      `・${l.productName} ${l.grams}g${choicesLabel(l.choices)}${l.choicesFee > 0 ? ` 選択肢の料金 ${yen(l.choicesFee)}` : ''}`,
  );
  const body = [
    '新しい注文が入りました。',
    '',
    `受付番号: ${order.orderNo}`,
    `受け付けた日時: ${dateTimeOf(order.receivedAt)}`,
    `名前: ${order.name}`,
    `受け取り方法: ${order.delivery}`,
    '',
    '明細',
    ...details,
    '',
    `合計の量: ${order.grams}g`,
    `豆代: ${yen(order.subtotal)}`,
    `送料: ${yen(order.shipping)}`,
    `合計: ${yen(order.total)}`,
    ...(order.note === '' ? [] : ['', '備考', order.note]),
  ].join('\n');
  return { subject: `新しい注文 ${order.orderNo} ${order.name}`, body };
}

/** 宛先1つの形。空白と2つ目の @ を含まず、@ の後ろに点で区切ったドメインがある */
const ADDRESS = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

/** 通知先メールの形式が正しいか。`sendEmail` はカンマで区切った複数の宛先を受け取るので、それぞれを確認する */
export function isMailAddressValid(to: string): boolean {
  return to.split(',').every((part) => ADDRESS.test(part.trim()));
}

/**
 * 送信に失敗したときの、`_記録` に書く理由の文（validation.md §6.2）。例外の文は言語で変わり得るので使わない。
 * 宛先の形式を先に確認し、正しければ残りの送信数（`MailApp.getRemainingDailyQuota` の値）が宛先の数より少ないかで上限を見分ける。
 * 残りの送信数が読めなければ、そのほかとする。理由の文に宛先は含めない
 */
export function classifyMailFailure(to: string, remainingQuota: () => number): string {
  if (!isMailAddressValid(to)) return '宛先の形式が正しくない';
  try {
    // 上限は相手の数で数える（資料 quotas-email-recipients）
    if (remainingQuota() < to.split(',').length) return '1日の送信数の上限に達した';
  } catch {
    // 読めなければ、上限かどうか分からない
  }
  return 'そのほかの原因で送信できなかった';
}
