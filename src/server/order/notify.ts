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

/** 送信の例外から、`_記録` に書く、プログラムが決めた理由の文を返す。例外の文とメールアドレスは含めない */
export function classifyMailFailure(error: unknown): string {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (/too many times for one day/i.test(message)) return '1日の送信数の上限に達した';
  if (/invalid email/i.test(message)) return '宛先の形式が正しくない';
  return 'そのほかの原因で送信できなかった';
}
