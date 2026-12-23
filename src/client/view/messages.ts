// 文言タブにない固定の文言（T5-2、#34。app-screens.md §7）。仮のもので、T7-4（#43）で決める。
import type { Catalog } from '../../shared/types';
import type { UnavailableReason } from '../../shared/limits';
import type { MenuChange } from '../domain/menu-update';

export const yen = (amount: number): string => `¥${amount.toLocaleString('ja-JP')}`;

type Limits = Catalog['settings']['limits'];

export const MESSAGES = {
  version: 'システムのバージョン',
  notice: 'お知らせ',
  guide: 'ご注文の前に',
  filter: '絞り込み',
  clearFilter: '絞り込みを解除',
  noMatch: '条件に合う豆は0件です',
  noProducts: '今は注文できる豆がありません',
  sort: '並べ替え',
  soldOut: '売り切れ',
  isNew: 'NEW',
  badges: 'バッジ',
  defaultIcon: '既定のアイコン',
  favorite: 'お気に入り',
  chooseGrams: '量を選ぶ',
  details: '詳しく見る',
  grams: '量',
  unselect: '選ぶのをやめる',
  close: '閉じる',
  yes: 'あり',
  no: 'なし',
  total: '合計',
  pickPrompt: '豆を選んでください',
  full: '上限いっぱいです',
  toOrder: '注文へ進む',
  sending: '注文を送っています',
  lines: '注文の内容',
  change: '変更',
  remove: '外す',
  name: 'お名前',
  delivery: '受け取り方法',
  note: '備考',
  toMenu: 'メニューに戻る',
  done: 'ご注文を受け付けました',
  reload: 'ページを開き直す',
  unknown:
    '注文が届いたか確認できませんでした。通信状態を確認し、内容を変えずにもう一度注文ボタンを押してください。先の注文が届いていても、二重に注文されることはありません。',
  notSent: '注文を送れませんでした。しばらくしてから、もう一度お試しください。',
  menuChanged: 'メニューが更新されました。内容を確認して、もう一度注文してください。',
} as const;

export const selectedGrams = (grams: number) => `${grams}g を選択中`;
export const price100g = (price: number) => `100g ${yen(price)}`;
export const favoriteLabel = (name: string) => `${MESSAGES.favorite}（${name}）`;
export const filterLabel = (chosen: string[]) =>
  chosen.length > 0 ? `${MESSAGES.filter}（${chosen.join('、')}）` : MESSAGES.filter;
export const choiceLabel = (value: string, fee: number) =>
  fee > 0 ? `${value}（+${yen(fee)}）` : value;
export const deliveryLabel = (name: string, fee: number) => `${name}（${yen(fee)}）`;
export const subtotal = (amount: number) => `小計 ${yen(amount)}`;

export const scaleLabel = (
  name: string,
  levels: number,
  value: number | null,
  [low, high]: [string, string],
) =>
  value === null
    ? `${name}: ${levels}段階（値なし）`
    : `${name}: ${levels}段階中${value}（${low}から${high}）`;

export const unavailableReason: Record<UnavailableReason, (limits: Limits) => string> = {
  soldOut: () => '売り切れです',
  maxTypes: (l) => `選べるのは${l.maxTypes}種類までです。ほかの豆を外すと選べます`,
  maxTotalGrams: (l) => `合計${l.maxTotalGrams}gまでのため選べない量があります`,
};

export const amounts = (types: number, grams: number) => `${types}種類・${grams}g`;
export const beansFee = (amount: number) => `豆代 ${yen(amount)}`;
export const shipping = (amount: number) => `送料 ${yen(amount)}`;
export const total = (amount: number) => `${MESSAGES.total} ${yen(amount)}`;
export const allowance = (types: number, grams: number) =>
  `あと${types}種類、${grams}gまで選べます`;
export const perHundredGrams = (amount: number) => `送料込みの100gあたり約${yen(amount)}`;
export const freeShipping = (remaining: number) => `あと${yen(remaining)}で送料無料になります`;

export const orderNo = (value: string) => `受付番号: ${value}`;
export const doneTotal = (amount: number) => `合計金額 ${yen(amount)}`;
export const doneGrams = (grams: number) => `合計の量 ${grams}g`;

export const soldOutNames = (names: string[]) => `売り切れの豆: ${names.join('、')}`;

/** メニューが新しくなって外したものと変えたもの。catalog は新しいメニュー。 */
export function menuChange(change: MenuChange, catalog: Catalog): string {
  switch (change.type) {
    case 'soldOut':
      return `売り切れになったため外しました: ${change.names.join('、')}`;
    case 'missing':
      return `メニューからなくなったため外しました: ${change.names.join('、')}`;
    case 'limits': {
      const l = catalog.settings.limits;
      return `注文できる量が変わったため（${l.maxTypes}種類まで、合計${l.maxTotalGrams}gまで、1種類${l.maxGramsPerItem}gまで）、選んだ豆をすべて外しました。もう一度選んでください。`;
    }
    case 'choices':
      return `「${change.names.join('」「')}」の選択肢が変わったため、初めの候補に戻しました`;
    case 'delivery':
      return `受け取り方法が使えなくなったため、「${catalog.deliveries[0]?.name ?? ''}」にしました`;
  }
}
