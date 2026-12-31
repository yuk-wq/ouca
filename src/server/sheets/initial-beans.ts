// 豆の表の初期データ（設計書 §8。現行のメニュー）。元は _work/raw/getMenuData_2026-11-21.json で、一致はテストが確認する。
// タグは、現行の自由記述のタグの語のうち、初期の候補に当たる語だけを持つ（docs/to-be/spec/data-model.md §7）。
// 項目の値は、項目の ID が初期設定のときに振られるので、項目名ごとの値で持つ。
export type InitialBean = {
  name: string;
  category: string;
  /** 選択式の項目「タグ」の値。初期の候補（schema.ts の INITIAL_ROWS.options）の順。 */
  tags: readonly string[];
  description: string;
  isNew: boolean;
  scales: { roast: number; sweet: number; acid: number; body: number; aroma: number };
};

export const INITIAL_BEANS: readonly InitialBean[] = [
  {
    name: 'エチオピア イルガチェフェ ウォッシュド',
    category: 'STANDARD',
    tags: [],
    description:
      'オレンジを思わせる明るい柑橘の酸味に紫蘇のような爽やかさが重なる。余韻には心地よい甘みが広がる、デイリーに楽しみたい一杯。',
    isNew: false,
    scales: { roast: 3, sweet: 3, acid: 4, body: 3, aroma: 3 },
  },
  {
    name: 'インド × ブラジル ブレンド',
    category: 'STANDARD',
    tags: ['チョコ'],
    description:
      'ダークチョコのような濃厚なコクと、まろやかな甘み。アナエロビック・ハニー製法という希少な製法で仕上げた、個性豊かなインド産ロブスタを使用。ロブスタ特有の香りは穏やかで、深煎りならではのほろ苦さと厚みのあるボディを楽しめます。',
    isNew: false,
    scales: { roast: 6, sweet: 3, acid: 1, body: 5, aroma: 2 },
  },
  {
    name: 'エチオピア イルガチェフェ ハルスケ ナチュラル',
    category: 'STANDARD',
    tags: ['ベリー', 'フローラル'],
    description:
      'やわらかなフローラルに、ベリーやゆずのやさしい酸味。後半はキャラメルのような甘みが広がる、ほっこり落ち着く一杯。',
    isNew: false,
    scales: { roast: 4, sweet: 4, acid: 3, body: 3, aroma: 4 },
  },
  {
    name: 'ブラジル ビスタアレグレ農園 ナチュラル',
    category: 'STANDARD',
    tags: ['はちみつ'],
    description:
      'ほろ苦さの中に、はちみつのような甘みとやさしい果実味。自然と共に育ったナチュラルならではの柔らかな余韻が続きます。',
    isNew: true,
    scales: { roast: 6, sweet: 3, acid: 2, body: 5, aroma: 3 },
  },
  {
    name: 'エチオピア イルガチェフェ チェルベサ ナチュラル',
    category: 'SPECIAL',
    tags: [],
    description:
      'ベリーの華やかな果実味に、グレープフルーツのようなジューシーな酸。バニラビーンズを思わせるやわらかな甘みが、心地よく続きます。標高1,900〜2,200mの高地で、農薬・化学肥料に頼らず育った在来種。なめらかな口当たりと、酸と甘さの美しいバランスを楽しめる、最上級グレードの特別なナチュラルです。',
    isNew: false,
    scales: { roast: 3, sweet: 3, acid: 5, body: 3, aroma: 5 },
  },
  {
    name: 'ケニア キリニャガ マルキア ウォッシュ AA',
    category: 'SPECIAL',
    tags: [],
    description:
      '熟したチェリーのような果実味に、フルーツトマトを思わせるやさしい甘さ。中煎りで甘さが豊かに引き出され、厚みのある飲みごたえ。「マルキア」とはスワヒリ語で「女王」の意味。豊かな甘さと優雅な香りで厳選された、その名にふさわしい一杯。',
    isNew: true,
    scales: { roast: 3, sweet: 4, acid: 4, body: 3, aroma: 5 },
  },
  {
    name: 'エチオピア デカフェ',
    category: 'DECAF カフェインレス',
    tags: [],
    description:
      'みかんのようなやさしい酸味と甘み。冷めるにつれて、ベリーやピーチのような果実感が広がります。フルーティーさを楽しめる貴重なデカフェ。',
    isNew: false,
    scales: { roast: 3, sweet: 2, acid: 4, body: 1, aroma: 3 },
  },
  {
    name: 'ブラジル デカフェ',
    category: 'DECAF カフェインレス',
    tags: ['ナッツ', 'やきいも'],
    description:
      'ナッツの香ばしさに、焼きさつまいものような甘さとビターチョコのほのかな苦み。デカフェ特有のクセも少なく、ほっこりと飲めます。酸味が苦手な方におすすめです。',
    isNew: false,
    scales: { roast: 5, sweet: 2, acid: 1, body: 4, aroma: 2 },
  },
];
