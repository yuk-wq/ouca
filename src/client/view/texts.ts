// 文言タブの既定の文言と受付停止の既定の文言（docs/to-be/spec/validation.md §7）。
import type { Catalog } from '../../shared/types';

export const DEFAULT_TEXTS: Readonly<Record<string, string>> = {
  見出し: 'COFFEE MENU',
  タグライン: '丁寧に焙煎した、豆のある暮らし',
  注文フォームの見出し: 'ご注文はこちら',
  注文ボタン: 'この内容で注文する',
  完了の文: '内容を確認したら、LINEで連絡します。',
};

export const DEFAULT_CLOSED_MESSAGE =
  '現在、ご注文の受付を停止しています。再開まで、しばらくお待ちください。';

export function resolveText(texts: Catalog['texts'], place: string): string {
  const value = texts[place];
  if (typeof value === 'string' && value.trim() !== '') {
    return value;
  }
  return DEFAULT_TEXTS[place] ?? '';
}

export function resolveClosedMessage(closedMessage: string): string {
  return closedMessage.trim() !== '' ? closedMessage : DEFAULT_CLOSED_MESSAGE;
}
