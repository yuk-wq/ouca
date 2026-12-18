// 現行メニューを表す、シートの入力（セルの表示の文字の配列）。T3-3 後半（#18）の通しのテストが使う。
// オーナーがシートに入れる形で、mock/catalog.json を見ながら手で書いた（機械的には作らない）。
// - 項目の値は、項目の ID のキーの JSON
// - 豆と項目の ID は入れてある。カテゴリ、受け取り方法、区分け、絞り込み、並べ替えの ID は空（ID の採番が振る）
// - 豆の 100g 価格は空（カテゴリの価格になる）
// ダミーデータだけを使う。
import type { RawMenuSheets } from '../../src/shared/menu/types';
import { headerRowOf, rawRowOf } from '../helpers/menu-fixtures';

const ITEM_ID = {
  roast: 'i1r2s3t4d',
  sweet: 'i2s3w4e5t',
  acid: 'i3a4c5i6d',
  body: 'i4b5o6d7y',
  aroma: 'i5a6r7o8m',
  taste: 'i6t7s8t9e',
} as const;

/** 豆の値（項目の ID のキーの JSON）。 */
const values = (
  roast: number,
  sweet: number,
  acid: number,
  body: number,
  aroma: number,
  taste: string[],
): string =>
  JSON.stringify({
    [ITEM_ID.roast]: roast,
    [ITEM_ID.sweet]: sweet,
    [ITEM_ID.acid]: acid,
    [ITEM_ID.body]: body,
    [ITEM_ID.aroma]: aroma,
    [ITEM_ID.taste]: taste,
  });

type BeanInput = {
  id: string;
  category: string;
  name: string;
  isNew?: boolean;
  emoji: string;
  tags: string;
  description: string;
  values: string;
};

const bean = (b: BeanInput): unknown[] =>
  rawRowOf('products', {
    id: b.id,
    visible: 'TRUE',
    discontinued: 'FALSE',
    soldOut: 'FALSE',
    isNew: b.isNew ? 'TRUE' : 'FALSE',
    category: b.category,
    name: b.name,
    icon: '',
    emoji: b.emoji,
    tags: b.tags,
    description: b.description,
    price100g: '',
    values: b.values,
    revision: '2',
  });

const beans: BeanInput[] = [
  {
    id: 'b7k2m9q4x',
    category: 'STANDARD',
    name: 'エチオピア イルガチェフェ ウォッシュド',
    emoji: '🍊',
    tags: '柑橘・爽やか・甘い余韻',
    description:
      'オレンジを思わせる明るい柑橘の酸味に紫蘇のような爽やかさが重なる。余韻には心地よい甘みが広がる、デイリーに楽しみたい一杯。',
    values: values(3, 3, 4, 3, 3, ['柑橘']),
  },
  {
    id: 'b3n8w1c5d',
    category: 'STANDARD',
    name: 'インド × ブラジル ブレンド',
    emoji: '🍫',
    tags: 'ダークチョコ・濃厚・ほろ苦',
    description:
      'ダークチョコのような濃厚なコクと、まろやかな甘み。アナエロビック・ハニー製法という希少な製法で仕上げた、個性豊かなインド産ロブスタを使用。ロブスタ特有の香りは穏やかで、深煎りならではのほろ苦さと厚みのあるボディを楽しめます。',
    values: values(6, 3, 1, 5, 2, ['チョコ・ナッツ']),
  },
  {
    id: 'b9x4t6h2j',
    category: 'STANDARD',
    name: 'エチオピア イルガチェフェ ハルスケ ナチュラル',
    emoji: '🍒',
    tags: 'フローラル・ベリー・キャラメル',
    description:
      'やわらかなフローラルに、ベリーやゆずのやさしい酸味。後半はキャラメルのような甘みが広がる、ほっこり落ち着く一杯。',
    values: values(4, 4, 3, 3, 4, ['フローラル', 'フルーティー', 'はちみつ・キャラメル']),
  },
  {
    id: 'bq5r7v0za',
    category: 'STANDARD',
    name: 'ブラジル ビスタアレグレ農園 ナチュラル',
    isNew: true,
    emoji: '🍯',
    tags: 'はちみつ・ほろ苦・やさしい果実味',
    description:
      'ほろ苦さの中に、はちみつのような甘みとやさしい果実味。自然と共に育ったナチュラルならではの柔らかな余韻が続きます。',
    values: values(6, 3, 2, 5, 3, ['はちみつ・キャラメル', 'フルーティー']),
  },
  {
    id: 'b2d6f8g1m',
    category: 'SPECIAL',
    name: 'エチオピア イルガチェフェ チェルベサ ナチュラル',
    emoji: '🫐',
    tags: 'グレープフルーツ・ジューシー・バニラ',
    description:
      'ベリーの華やかな果実味に、グレープフルーツのようなジューシーな酸。バニラビーンズを思わせるやわらかな甘みが、心地よく続きます。標高1,900〜2,200mの高地で、農薬・化学肥料に頼らず育った在来種。なめらかな口当たりと、酸と甘さの美しいバランスを楽しめる、最上級グレードの特別なナチュラルです。',
    values: values(3, 3, 5, 3, 5, ['柑橘', 'フルーティー']),
  },
  {
    id: 'bk4p9s3ye',
    category: 'SPECIAL',
    name: 'ケニア キリニャガ マルキア ウォッシュ AA',
    isNew: true,
    emoji: '🍅',
    tags: 'チェリー・トマトの甘さ・厚みのある飲みごたえ',
    description:
      '熟したチェリーのような果実味に、フルーツトマトを思わせるやさしい甘さ。中煎りで甘さが豊かに引き出され、厚みのある飲みごたえ。「マルキア」とはスワヒリ語で「女王」の意味。豊かな甘さと優雅な香りで厳選された、その名にふさわしい一杯。',
    values: values(3, 4, 4, 3, 5, ['フルーティー']),
  },
  {
    id: 'b8h1j5l7n',
    category: 'DECAF カフェインレス',
    name: 'エチオピア デカフェ',
    emoji: '🍊',
    tags: 'みかん・フルーティー',
    description:
      'みかんのようなやさしい酸味と甘み。冷めるにつれて、ベリーやピーチのような果実感が広がります。フルーティーさを楽しめる貴重なデカフェ。',
    values: values(3, 2, 4, 1, 3, ['柑橘', 'フルーティー']),
  },
  {
    id: 'bw0e3u6ct',
    category: 'DECAF カフェインレス',
    name: 'ブラジル デカフェ',
    emoji: '🍠',
    tags: 'ナッツ・焼き芋・酸味控えめ',
    description:
      'ナッツの香ばしさに、焼きさつまいものような甘さとビターチョコのほのかな苦み。デカフェ特有のクセも少なく、ほっこりと飲めます。酸味が苦手な方におすすめです。',
    values: values(5, 2, 1, 4, 2, ['チョコ・ナッツ']),
  },
];

const category = (name: string, price: string, decaf: boolean): unknown[] =>
  rawRowOf('categories', {
    name,
    price100g: price,
    decaf: decaf ? 'TRUE' : 'FALSE',
    discontinued: 'FALSE',
    revision: '1',
  });

const delivery = (name: string, fee: string, description: string): unknown[] =>
  rawRowOf('deliveries', { name, fee, description, enabled: 'TRUE', revision: '1' });

const scaleItem = (
  id: string,
  name: string,
  levels: string,
  endLow: string,
  endHigh: string,
  display: string,
  group: string,
  onCard: boolean,
): unknown[] =>
  rawRowOf('items', {
    id,
    name,
    kind: '段階評価',
    levels,
    endLow,
    endHigh,
    display,
    group,
    onCard: onCard ? 'TRUE' : 'FALSE',
    onDetail: 'TRUE',
    revision: '1',
  });

const band = (name: string, from: string, to: string): unknown[] =>
  rawRowOf('bands', { item: '焙煎度', name, from, to, revision: '1' });

const filter = (label: string, target: string): unknown[] =>
  rawRowOf('filters', { label, target, enabled: 'TRUE', revision: '1' });

const sort = (label: string, target: string, direction: string): unknown[] =>
  rawRowOf('sorts', { label, target, direction, enabled: 'TRUE', revision: '1' });

const text = (place: string, body: string): unknown[] =>
  rawRowOf('texts', { place, text: body, revision: '1' });

const setting = (name: string, value: string): unknown[] =>
  rawRowOf('settings', { name, value, revision: '1' });

/** 現行メニューを表す、タブごとのセルの表示の文字の配列。呼ぶたびに新しい配列を返す。 */
export function currentMenuRaw(): RawMenuSheets {
  return {
    products: [headerRowOf('products'), ...beans.map(bean)],
    orderChoices: [headerRowOf('orderChoices')],
    addedIcons: [headerRowOf('addedIcons')],
    settings: [
      headerRowOf('settings'),
      setting('受付中', 'TRUE'),
      setting(
        '受付停止の文言',
        '現在、ご注文の受付を停止しています。再開まで、しばらくお待ちください。',
      ),
      setting('お知らせ', ''),
      setting('案内文', '豆は注文を受けてから焙煎します。お届けまで数日いただきます。'),
      setting('種類数の上限', '3'),
      setting('合計の上限g', '450'),
      setting('1種類の最小g', '100'),
      setting('1種類の上限g', '300'),
      setting('刻みg', '50'),
      setting('1杯あたりg', '15'),
      setting('お気に入りを使う', 'TRUE'),
      setting('集計の期間', '全期間'),
      setting('通知先メール', ''),
    ],
    categories: [
      headerRowOf('categories'),
      category('STANDARD', '500', false),
      category('SPECIAL', '600', false),
      category('DECAF カフェインレス', '650', true),
    ],
    deliveries: [
      headerRowOf('deliveries'),
      delivery('手渡し', '0', ''),
      delivery('郵送', '300', '住所はLINEで伺います'),
    ],
    items: [
      headerRowOf('items'),
      scaleItem(ITEM_ID.roast, '焙煎度', '7', '浅', '深', 'ドット', '', true),
      scaleItem(ITEM_ID.sweet, '甘味', '5', '弱', '強', '豆アイコン', '味のバランス', false),
      scaleItem(ITEM_ID.acid, '酸味', '5', '弱', '強', '豆アイコン', '味のバランス', false),
      scaleItem(ITEM_ID.body, 'コク', '5', '弱', '強', '豆アイコン', '味のバランス', false),
      scaleItem(ITEM_ID.aroma, '香り', '5', '弱', '強', '豆アイコン', '味のバランス', false),
      rawRowOf('items', {
        id: ITEM_ID.taste,
        name: '味わい',
        kind: '選択式（複数選択）',
        display: 'チップ',
        onCard: 'FALSE',
        onDetail: 'TRUE',
        revision: '1',
      }),
    ],
    // 1行目が項目名、2行目が更新番号、3行目から下が候補
    options: [
      ['味わい'],
      ['1'],
      ['フルーティー'],
      ['柑橘'],
      ['フローラル'],
      ['チョコ・ナッツ'],
      ['はちみつ・キャラメル'],
    ],
    bands: [
      headerRowOf('bands'),
      band('浅め', '1', '2'),
      band('中', '3', '4'),
      band('深め', '5', '7'),
    ],
    filters: [
      headerRowOf('filters'),
      filter('デカフェのみ', 'デカフェ'),
      filter('お気に入り', 'お気に入り'),
      filter('焙煎度', '焙煎度'),
      filter('味のバランス', '味のバランス'),
      filter('味わい', '味わい'),
    ],
    sorts: [
      headerRowOf('sorts'),
      sort('おすすめ順', 'おすすめ順', ''),
      sort('浅煎りから', '焙煎度', '小さい順'),
      sort('深煎りから', '焙煎度', '大きい順'),
    ],
    texts: [
      headerRowOf('texts'),
      text('見出し', 'COFFEE MENU'),
      text('タグライン', '丁寧に焙煎した、豆のある暮らし'),
      text('注文フォームの見出し', 'ご注文はこちら'),
      text('注文ボタン', 'この内容で注文する'),
      text('完了の文', '内容を確認したら、LINEで連絡します。'),
    ],
  };
}
