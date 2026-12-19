// 注文時の検証（validation.md §4。T3-1、#16）。純粋関数。

import { checkOrderLimits, isValidGramsStep } from './limits';
import { calcTotals, choicesFeeOf, shippingFor } from './pricing';
import type { Catalog, OrderRequest } from './types';

export type OrderFailure = {
  ok: false;
  code: 'CLOSED' | 'INVALID' | 'SOLD_OUT' | 'LIMIT';
  message: string;
  productIds?: string[];
};

export type ParseResult = { ok: true; order: OrderRequest } | OrderFailure;

export type ValidateResult =
  | {
      ok: true;
      /** 整えた後の注文（名前、備考、お気に入り、端末ID）。 */
      order: OrderRequest;
      subtotal: number;
      shipping: number;
      total: number;
      grams: number;
    }
  | OrderFailure;

const NAME_MAX = 30;
const NOTE_MAX = 500;
const FAVORITES_MAX = 50;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const CLOSED_MESSAGE =
  '現在、ご注文の受付を停止しています。再開まで、しばらくお待ちください。';

const fail = (
  code: OrderFailure['code'],
  message: string,
  productIds?: string[],
): OrderFailure => ({ ok: false, code, message, ...(productIds ? { productIds } : {}) });

const READ_ERROR = fail(
  'INVALID',
  '注文の内容を読み取れませんでした。ページを開き直して、もう一度注文してください。',
);

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** 読み取り。JSON の文字列か、取り出したオブジェクトを受け取る。読めなければ INVALID（読み取りの文言）。 */
export function parseOrder(input: unknown): ParseResult {
  let raw: unknown = input;
  if (typeof input === 'string') {
    try {
      raw = JSON.parse(input);
    } catch {
      return READ_ERROR;
    }
  }
  if (!isObject(raw)) return READ_ERROR;
  const strings = ['requestId', 'systemVersion', 'catalogVersion', 'name', 'delivery', 'note'];
  for (const k of strings) if (typeof raw[k] !== 'string') return READ_ERROR;
  if (!UUID_RE.test(raw.requestId as string)) return READ_ERROR;
  if (!Array.isArray(raw.lines) || !raw.lines.every(isObject)) return READ_ERROR;
  const order: OrderRequest = {
    requestId: raw.requestId as string,
    systemVersion: raw.systemVersion as string,
    catalogVersion: raw.catalogVersion as string,
    name: raw.name as string,
    delivery: raw.delivery as string,
    note: raw.note as string,
    lines: raw.lines.map((l) => ({
      productId: l.productId as string,
      grams: l.grams as number,
      // 型の確認は明細の検証が行う（validation.md §4.2）
      choices: l.choices as Record<string, string> | undefined,
    })),
    favorites: Array.isArray(raw.favorites) ? (raw.favorites as string[]) : [],
    deviceId: typeof raw.deviceId === 'string' ? raw.deviceId : '',
  };
  return { ok: true, order };
}

// 制御文字: U+0000〜U+001F、U+007F〜U+009F
const CONTROL_ALL = /[\u0000-\u001f\u007f-\u009f]/g;
const CONTROL_KEEP_LF = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * 明細の choices を検証する（validation.md §4.3 の行9）。省略はよい。メニューにない選択肢の名前、文字でない値、
 * その名前の候補にない値は誤り。通ったら、初期値から変えた候補だけを返す。
 */
function keptChoices(
  choices: unknown,
  orderChoices: Catalog['orderChoices'],
): Record<string, string> | null {
  if (choices === undefined) return {};
  if (!isPlainObject(choices)) return null;
  // 送られたキーをすべて調べる（メニューにない名前、文字でない値、候補にない値は誤り）
  for (const name of Object.keys(choices)) {
    const option = orderChoices.find((o) => o.name === name);
    const value = choices[name];
    if (!option || typeof value !== 'string') return null;
    if (!option.values.some((v) => v.value === value)) return null;
  }
  // 整えた choices は、お客さんが送った順ではなく、メニューの名前の並びで持つ
  const kept: Record<string, string> = {};
  for (const option of orderChoices) {
    const value = Object.prototype.hasOwnProperty.call(choices, option.name)
      ? choices[option.name]
      : undefined;
    if (typeof value === 'string' && value !== option.values[0]?.value) kept[option.name] = value;
  }
  return kept;
}

const countChars = (s: string) => Array.from(s).length;

/** 検証。読めた注文と公開中のメニューから、整えた注文と金額か、失敗の1件を返す。 */
export function validateOrder(order: OrderRequest, catalog: Catalog): ValidateResult {
  const { settings } = catalog;
  const limits = settings.limits;

  if (!settings.accepting) {
    return fail('CLOSED', CLOSED_MESSAGE);
  }

  const name = order.name.replace(CONTROL_ALL, '').trim();
  const note = order.note.replace(CONTROL_KEEP_LF, '');
  if (name === '') {
    return fail(
      'INVALID',
      'お名前が入力されていません。お名前を入力して、もう一度注文してください。',
    );
  }
  if (countChars(name) > NAME_MAX) {
    return fail('INVALID', 'お名前は30字までです。短くして、もう一度注文してください。');
  }
  if (countChars(note) > NOTE_MAX) {
    return fail('INVALID', '備考は500字までです。短くして、もう一度注文してください。');
  }
  if (order.lines.length === 0) {
    return fail('INVALID', '豆が選ばれていません。豆を選んで、もう一度注文してください。');
  }

  const byId = new Map(catalog.products.map((p) => [p.id, p]));
  if (order.lines.some((l) => typeof l.productId !== 'string' || !byId.has(l.productId))) {
    return fail(
      'INVALID',
      '選んだ豆の一部が、今は注文できません。ページを開き直して、豆を選び直してください。',
    );
  }
  if (new Set(order.lines.map((l) => l.productId)).size !== order.lines.length) {
    return fail(
      'INVALID',
      '同じ豆が重ねて選ばれています。1つにまとめて、もう一度注文してください。',
    );
  }
  if (order.lines.some((l) => typeof l.grams !== 'number' || !isValidGramsStep(limits, l.grams))) {
    return fail(
      'INVALID',
      `豆の量は${limits.minGrams}g以上、${limits.stepGrams}g刻みで選べます。量を選び直して、もう一度注文してください。`,
    );
  }
  const keptByLine: Record<string, string>[] = [];
  for (const l of order.lines) {
    const kept = keptChoices(l.choices, catalog.orderChoices);
    if (kept === null) {
      return fail(
        'INVALID',
        '選んだ選択肢の一部が、今は選べません。ページを開き直して、選択肢を選び直してください。',
      );
    }
    keptByLine.push(kept);
  }
  const delivery = catalog.deliveries.find((d) => d.name === order.delivery);
  if (!delivery) {
    return fail(
      'INVALID',
      '選んだ受け取り方法は、今は使えません。受け取り方法を選び直して、もう一度注文してください。',
    );
  }

  const soldOutIds = order.lines
    .filter((l) => byId.get(l.productId)!.soldOut)
    .map((l) => l.productId);
  if (soldOutIds.length > 0) {
    return fail(
      'SOLD_OUT',
      '売り切れの豆があります。その豆を外して、もう一度注文してください。',
      soldOutIds,
    );
  }

  const limit = checkOrderLimits(limits, order.lines);
  if (limit === 'maxTypes') {
    return fail(
      'LIMIT',
      `選べる豆は${limits.maxTypes}種類までです。種類を減らして、もう一度注文してください。`,
    );
  }
  if (limit === 'maxGramsPerItem') {
    return fail(
      'LIMIT',
      `1種類の量は${limits.maxGramsPerItem}gまでです。量を減らして、もう一度注文してください。`,
    );
  }
  if (limit === 'maxTotalGrams') {
    return fail(
      'LIMIT',
      `合計は${limits.maxTotalGrams}gまでです。量を減らして、もう一度注文してください。`,
    );
  }

  const priced = order.lines.map((l, i) => ({
    price100g: byId.get(l.productId)!.price100g,
    grams: l.grams,
    choicesFee: choicesFeeOf(catalog.orderChoices, keptByLine[i]),
  }));
  // 送料無料の判定には、選択肢の料金を含めた豆代を使う
  const totals = calcTotals(priced, shippingFor(delivery, calcTotals(priced, 0).subtotal));
  const favorites = [...new Set(order.favorites)]
    .filter((id) => typeof id === 'string' && byId.has(id))
    .slice(0, FAVORITES_MAX);
  return {
    ok: true,
    order: {
      ...order,
      lines: order.lines.map((l, i) => ({ ...l, choices: keptByLine[i] ?? {} })),
      name,
      note,
      favorites,
      deviceId: UUID_RE.test(order.deviceId) ? order.deviceId : '',
    },
    subtotal: totals.subtotal,
    shipping: totals.shipping,
    total: totals.total,
    grams: totals.grams,
  };
}
