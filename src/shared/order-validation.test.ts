import { describe, expect, it } from 'vitest';
import {
  A,
  B,
  C,
  D,
  S,
  T,
  UUID,
  lines,
  makeCatalog,
  makeChoicesCatalog,
  makeOrder,
} from '../../test/helpers/order-fixtures';
import { parseOrder, validateOrder } from './order-validation';
import type { Catalog, OrderRequest } from './types';

// validation.md §4.3 の文言（お客さんに見える文なので、ここで1か所だけ値を書く）
const MSG = {
  closed: '現在、ご注文の受付を停止しています。再開まで、しばらくお待ちください。',
  nameEmpty: 'お名前が入力されていません。お名前を入力して、もう一度注文してください。',
  nameLong: 'お名前は30字までです。短くして、もう一度注文してください。',
  noteLong: '備考は500字までです。短くして、もう一度注文してください。',
  noLines: '豆が選ばれていません。豆を選んで、もう一度注文してください。',
  badProduct: '選んだ豆の一部が、今は注文できません。ページを開き直して、豆を選び直してください。',
  dup: '同じ豆が重ねて選ばれています。1つにまとめて、もう一度注文してください。',
  grams: '豆の量は100g以上、50g刻みで選べます。量を選び直して、もう一度注文してください。',
  delivery:
    '選んだ受け取り方法は、今は使えません。受け取り方法を選び直して、もう一度注文してください。',
  soldOut: '売り切れの豆があります。その豆を外して、もう一度注文してください。',
  types: '選べる豆は3種類までです。種類を減らして、もう一度注文してください。',
  perItem: '1種類の量は300gまでです。量を減らして、もう一度注文してください。',
  total: '合計は450gまでです。量を減らして、もう一度注文してください。',
  read: '注文の内容を読み取れませんでした。ページを開き直して、もう一度注文してください。',
  choice: '選んだ選択肢の一部が、今は選べません。ページを開き直して、選択肢を選び直してください。',
};

const catalog = makeCatalog();
const fail = (code: string, message: string, productIds?: string[]) => ({
  ok: false,
  code,
  message,
  ...(productIds ? { productIds } : {}),
});

describe('シナリオ: 注文時の検証は、検証規則の仕様の例と境界のとおりに結果を返す: validateOrder: validation.md §4.4 の表（判定）', () => {
  type Row = [string, OrderRequest, Catalog, ReturnType<typeof fail> | 'ok'];
  const cat = catalog;
  const hiddenId = 'b0hidden00'; // 公開中のメニューにない豆
  const rows: Row[] = [
    ['受付中がオフ', makeOrder(), makeCatalog({ accepting: false }), fail('CLOSED', MSG.closed)],
    [
      '受付中がオフで名前も空（CLOSED が先）',
      makeOrder({ name: '' }),
      makeCatalog({ accepting: false }),
      fail('CLOSED', MSG.closed),
    ],
    ['名前が空', makeOrder({ name: '' }), cat, fail('INVALID', MSG.nameEmpty)],
    ['名前が全角の空白だけ', makeOrder({ name: '　　　' }), cat, fail('INVALID', MSG.nameEmpty)],
    ['名前が1字（境界）', makeOrder({ name: 'あ' }), cat, 'ok'],
    ['名前が30字（境界）', makeOrder({ name: 'あ'.repeat(30) }), cat, 'ok'],
    ['名前が31字', makeOrder({ name: 'あ'.repeat(31) }), cat, fail('INVALID', MSG.nameLong)],
    [
      '名前が前後に全角の空白を付けた30字',
      makeOrder({ name: `　${'あ'.repeat(30)}　` }),
      cat,
      'ok',
    ],
    ['名前が絵文字30個', makeOrder({ name: '😀'.repeat(30) }), cat, 'ok'],
    ['名前が絵文字31個', makeOrder({ name: '😀'.repeat(31) }), cat, fail('INVALID', MSG.nameLong)],
    [
      '名前が30字と途中の改行1つ',
      makeOrder({ name: `${'あ'.repeat(15)}\n${'あ'.repeat(15)}` }),
      cat,
      'ok',
    ],
    ['備考が500字（境界）', makeOrder({ note: 'あ'.repeat(500) }), cat, 'ok'],
    ['備考が501字', makeOrder({ note: 'あ'.repeat(501) }), cat, fail('INVALID', MSG.noteLong)],
    ['備考が500字で改行3つ', makeOrder({ note: `${'あ'.repeat(497)}\n\n\n` }), cat, 'ok'],
    ['備考が500字と制御文字1つ', makeOrder({ note: `${'あ'.repeat(500)}\u0007` }), cat, 'ok'],
    ['備考が空', makeOrder({ note: '' }), cat, 'ok'],
    ['明細が0件', makeOrder({ lines: [] }), cat, fail('INVALID', MSG.noLines)],
    [
      '明細に存在しない豆の ID',
      makeOrder({ lines: lines(['b0nothing0', 100]) }),
      cat,
      fail('INVALID', MSG.badProduct),
    ],
    [
      '明細に、公開中にない（非表示の）豆の ID',
      makeOrder({ lines: lines([hiddenId, 100]) }),
      cat,
      fail('INVALID', MSG.badProduct),
    ],
    [
      '明細に豆 A が2件',
      makeOrder({ lines: lines([A, 100], [A, 100]) }),
      cat,
      fail('INVALID', MSG.dup),
    ],
    ['豆 A が 100g（最小）', makeOrder({ lines: lines([A, 100]) }), cat, 'ok'],
    ['豆 A が 150g（刻み）', makeOrder({ lines: lines([A, 150]) }), cat, 'ok'],
    ['豆 A が 300g（1種類の上限ちょうど）', makeOrder({ lines: lines([A, 300]) }), cat, 'ok'],
    [
      '豆 A が 50g（最小未満）',
      makeOrder({ lines: lines([A, 50]) }),
      cat,
      fail('INVALID', MSG.grams),
    ],
    ['豆 A が 0g', makeOrder({ lines: lines([A, 0]) }), cat, fail('INVALID', MSG.grams)],
    [
      '豆 A が 125g（刻みに合わない）',
      makeOrder({ lines: lines([A, 125]) }),
      cat,
      fail('INVALID', MSG.grams),
    ],
    [
      '豆 A が 150.5g（整数でない）',
      makeOrder({ lines: lines([A, 150.5]) }),
      cat,
      fail('INVALID', MSG.grams),
    ],
    [
      '豆 A の量が文字列 "100"',
      makeOrder({ lines: [{ productId: A, grams: '100' as unknown as number }] }),
      cat,
      fail('INVALID', MSG.grams),
    ],
    [
      '受け取り方法が「お届け」（ない）',
      makeOrder({ delivery: 'お届け' }),
      cat,
      fail('INVALID', MSG.delivery),
    ],
    ['受け取り方法が空', makeOrder({ delivery: '' }), cat, fail('INVALID', MSG.delivery)],
    [
      '受け取り方法が、無効にした「郵送」（公開中のメニューにない）',
      makeOrder({ delivery: '郵送' }),
      {
        ...makeCatalog(),
        deliveries: [
          { id: 'd00000001', name: '手渡し', fee: 0, freeShippingFrom: null, description: '' },
        ],
      },
      fail('INVALID', MSG.delivery),
    ],
    ['豆 S 100g', makeOrder({ lines: lines([S, 100]) }), cat, fail('SOLD_OUT', MSG.soldOut, [S])],
    [
      '豆 S と売り切れの豆 T（明細の順）',
      makeOrder({ lines: lines([T, 100], [S, 100]) }),
      cat,
      fail('SOLD_OUT', MSG.soldOut, [T, S]),
    ],
    [
      '豆 S 100g で名前が空（INVALID が先）',
      makeOrder({ name: '', lines: lines([S, 100]) }),
      cat,
      fail('INVALID', MSG.nameEmpty),
    ],
    [
      '豆 S と A、B、C 各 100g（SOLD_OUT が LIMIT より先）',
      makeOrder({ lines: lines([S, 100], [A, 100], [B, 100], [C, 100]) }),
      cat,
      fail('SOLD_OUT', MSG.soldOut, [S]),
    ],
    [
      'A、B、C 各 100g（種類数の上限ちょうど）',
      makeOrder({ lines: lines([A, 100], [B, 100], [C, 100]) }),
      cat,
      'ok',
    ],
    [
      'A、B、C、D 各 100g（4種類）',
      makeOrder({ lines: lines([A, 100], [B, 100], [C, 100], [D, 100]) }),
      cat,
      fail('LIMIT', MSG.types),
    ],
    ['A 300g（1種類の上限ちょうど）', makeOrder({ lines: lines([A, 300]) }), cat, 'ok'],
    ['A 350g', makeOrder({ lines: lines([A, 350]) }), cat, fail('LIMIT', MSG.perItem)],
    [
      'A、B、C 各 150g（合計 450g、境界）',
      makeOrder({ lines: lines([A, 150], [B, 150], [C, 150]) }),
      cat,
      'ok',
    ],
    [
      'A 200g、B 200g、C 150g（合計 550g）',
      makeOrder({ lines: lines([A, 200], [B, 200], [C, 150]) }),
      cat,
      fail('LIMIT', MSG.total),
    ],
    [
      'A 200g、B 150g、C 150g（合計 500g）',
      makeOrder({ lines: lines([A, 200], [B, 150], [C, 150]) }),
      cat,
      fail('LIMIT', MSG.total),
    ],
    [
      'A 350g、B、C、D 各 100g（種類数が先）',
      makeOrder({ lines: lines([A, 350], [B, 100], [C, 100], [D, 100]) }),
      cat,
      fail('LIMIT', MSG.types),
    ],
    [
      '量が不正な明細と合計の上限超過（INVALID が先）',
      makeOrder({ lines: lines([A, 125], [B, 300], [C, 300]) }),
      cat,
      fail('INVALID', MSG.grams),
    ],
  ];

  it.each(rows)('%s', (_name, order, cat2, expected) => {
    const r = validateOrder(order, cat2);
    if (expected === 'ok') expect(r.ok).toBe(true);
    else expect(r).toEqual(expected);
  });

  it('シナリオ: 受付中かどうかは、公開中のメニューの値で判定する: 公開中の受付中がオン、設定タブの下書きの受付中がオフでも、CLOSED を返さない（公開中の値だけを見る）', () => {
    // Catalog は公開中の値だけを持つので、受付中がオンの Catalog なら通る
    expect(validateOrder(makeOrder(), makeCatalog({ accepting: true })).ok).toBe(true);
  });

  it('文言の {minGrams} などは、公開中の上限の値で埋める', () => {
    const c = makeCatalog();
    c.settings.limits = {
      maxTypes: 2,
      maxTotalGrams: 700,
      minGrams: 200,
      maxGramsPerItem: 500,
      stepGrams: 100,
    };
    expect(validateOrder(makeOrder({ lines: lines([A, 100]) }), c)).toMatchObject({
      message: '豆の量は200g以上、100g刻みで選べます。量を選び直して、もう一度注文してください。',
    });
    expect(
      validateOrder(makeOrder({ lines: lines([A, 200], [B, 200], [C, 200]) }), c),
    ).toMatchObject({
      message: '選べる豆は2種類までです。種類を減らして、もう一度注文してください。',
    });
    expect(validateOrder(makeOrder({ lines: lines([A, 600]) }), c)).toMatchObject({
      message: '1種類の量は500gまでです。量を減らして、もう一度注文してください。',
    });
    expect(validateOrder(makeOrder({ lines: lines([A, 500], [B, 300]) }), c)).toMatchObject({
      message: '合計は700gまでです。量を減らして、もう一度注文してください。',
    });
  });
});

describe('シナリオ: 注文が通ると、整えた注文と金額を返す: validateOrder: 整えた注文と金額', () => {
  it('通ると、前後の全角の空白を除いた名前と、豆代、送料、合計、合計 g を返す', () => {
    const r = validateOrder(
      makeOrder({ name: '　テスト太郎　', delivery: '郵送', lines: lines([A, 200]) }),
      catalog,
    );
    expect(r).toMatchObject({ ok: true, subtotal: 1000, shipping: 300, total: 1300, grams: 200 });
    if (r.ok) expect(r.order.name).toBe('テスト太郎');
  });

  it('名前の制御文字と改行を取り除く', () => {
    const r = validateOrder(makeOrder({ name: 'テス\nト\t太\u0000郎' }), catalog);
    if (r.ok) expect(r.order.name).toBe('テスト太郎');
    else expect.fail('通るはず');
  });

  it('備考は、改行を残し、制御文字だけを取り除き、前後の空白は取り除かない', () => {
    const r = validateOrder(makeOrder({ note: ' a\nb\u0007c　' }), catalog);
    if (r.ok) expect(r.order.note).toBe(' a\nbc　');
    else expect.fail('通るはず');
  });

  it('お気に入りは、公開中の豆の ID だけを残し、50件に切り詰める。端末ID が UUID の形でなければ空にする', () => {
    const many = Array.from({ length: 51 }, (_, i) => `b${String(i).padStart(8, '0')}`);
    const r = validateOrder(
      makeOrder({ favorites: [A, 'b0nothing0', ...many], deviceId: 'not-a-uuid' }),
      catalog,
    );
    if (!r.ok) return expect.fail('通るはず');
    expect(r.order.deviceId).toBe('');
    expect(r.order.favorites).toEqual([A]);
  });

  it('お気に入りが公開中の豆だけで51件を超えるときは50件にする', () => {
    const c = makeCatalog();
    const base = c.products[0]!;
    const extra = Array.from({ length: 60 }, (_, i) => ({
      ...base,
      id: `x${String(i).padStart(8, '0')}`,
    }));
    c.products.push(...extra);
    const r = validateOrder(makeOrder({ favorites: extra.map((p) => p.id) }), c);
    if (r.ok) expect(r.order.favorites).toHaveLength(50);
    else expect.fail('通るはず');
  });

  it('お気に入りに同じ ID が重なるときは、最初の1つだけを残す', () => {
    const r = validateOrder(makeOrder({ favorites: [A, B, A, B, C] }), catalog);
    if (r.ok) expect(r.order.favorites).toEqual([A, B, C]);
    else expect.fail('通るはず');
  });

  it('お気に入りは、重なりを除いた後で50件に切り詰める', () => {
    const c = makeCatalog();
    const base = c.products[0]!;
    const extra = Array.from({ length: 60 }, (_, i) => ({
      ...base,
      id: `y${String(i).padStart(8, '0')}`,
    }));
    c.products.push(...extra);
    const favs = [...extra.slice(0, 40), ...extra.slice(0, 40), ...extra.slice(40)].map(
      (p) => p.id,
    );
    const r = validateOrder(makeOrder({ favorites: favs }), c);
    if (r.ok) expect(r.order.favorites).toEqual(extra.slice(0, 50).map((p) => p.id));
    else expect.fail('通るはず');
  });

  it('UUID の形の端末ID は残す', () => {
    const r = validateOrder(makeOrder({ deviceId: UUID }), catalog);
    if (r.ok) expect(r.order.deviceId).toBe(UUID);
    else expect.fail('通るはず');
  });
});

describe('シナリオ: 判定の順は、受付停止、入力の誤り、売り切れ、上限の順である: validateOrder: 判定の順（CLOSED、INVALID、SOLD_OUT、LIMIT）', () => {
  it('受付中がオフ、名前が空、売り切れの豆、種類数の超過があるとき、受付中をオン、名前を入れる、S を外す、の順に CLOSED、INVALID、SOLD_OUT、LIMIT', () => {
    const five = lines([S, 100], [A, 100], [B, 100], [C, 100], [D, 100]);
    const code = (o: OrderRequest, c: Catalog) => {
      const r = validateOrder(o, c);
      return r.ok ? 'ok' : r.code;
    };
    expect(code(makeOrder({ name: '', lines: five }), makeCatalog({ accepting: false }))).toBe(
      'CLOSED',
    );
    expect(code(makeOrder({ name: '', lines: five }), makeCatalog())).toBe('INVALID');
    expect(code(makeOrder({ lines: five }), makeCatalog())).toBe('SOLD_OUT');
    expect(
      code(makeOrder({ lines: lines([A, 100], [B, 100], [C, 100], [D, 100]) }), makeCatalog()),
    ).toBe('LIMIT');
  });

  it('INVALID の中の順: 公開中にない豆と受け取り方法がない注文は、豆の文言（行6）', () => {
    expect(
      validateOrder(makeOrder({ delivery: 'お届け', lines: lines(['b0nothing0', 100]) }), catalog),
    ).toMatchObject({ code: 'INVALID', message: MSG.badProduct });
  });

  it('INVALID の中の順: 明細が0件で受け取り方法もない注文は、明細0件の文言（行5）', () => {
    expect(validateOrder(makeOrder({ delivery: 'お届け', lines: [] }), catalog)).toMatchObject({
      code: 'INVALID',
      message: MSG.noLines,
    });
  });
});

describe('validateOrder: 金額と刻み', () => {
  it('豆代は価格の違う明細の和（A 100g 500円と B 200g 600円で 1,700円）', () => {
    expect(validateOrder(makeOrder({ lines: lines([A, 100], [B, 200]) }), catalog)).toMatchObject({
      ok: true,
      subtotal: 1700,
      total: 1700,
    });
  });

  it('端数の出る明細は明細ごとに四捨五入する（555円の豆 D を 150g で 833円）', () => {
    expect(validateOrder(makeOrder({ lines: lines([D, 150]) }), catalog)).toMatchObject({
      ok: true,
      subtotal: 833,
    });
  });

  it('刻みは最小g から数える（最小 120g、刻み 50g では 170g が通り、150g は INVALID）', () => {
    const c = makeCatalog();
    c.settings.limits = {
      maxTypes: 3,
      maxTotalGrams: 450,
      minGrams: 120,
      maxGramsPerItem: 270,
      stepGrams: 50,
    };
    expect(validateOrder(makeOrder({ lines: lines([A, 170]) }), c).ok).toBe(true);
    expect(validateOrder(makeOrder({ lines: lines([A, 150]) }), c)).toMatchObject({
      code: 'INVALID',
      message: '豆の量は120g以上、50g刻みで選べます。量を選び直して、もう一度注文してください。',
    });
  });

  it('お気に入りは、公開中にない ID を50個並べた後の A を残す', () => {
    const none = Array.from({ length: 50 }, (_, i) => `b0none${String(i).padStart(4, '0')}`);
    const r = validateOrder(makeOrder({ favorites: [...none, A] }), catalog);
    if (r.ok) expect(r.order.favorites).toEqual([A]);
    else expect.fail('通るはず');
  });

  it('parseOrder は、明細の余計なキーを残さない', () => {
    const r = parseOrder(
      JSON.stringify({
        ...makeOrder(),
        lines: [{ productId: A, grams: 100, price100g: 1, extra: 'x' }],
      }),
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.order.lines).toEqual([{ productId: A, grams: 100 }]);
  });
});

describe('parseOrder: 読み取り', () => {
  const valid = makeOrder();
  const json = (o: unknown) => JSON.stringify(o);
  const without = (key: keyof OrderRequest) => {
    const { [key]: _omit, ...rest } = valid;
    return rest;
  };
  const readFail = { ok: false, code: 'INVALID', message: MSG.read };

  it('正しい JSON の文字列を読める', () => {
    expect(parseOrder(json(valid))).toEqual({ ok: true, order: valid });
  });

  it('取り出したオブジェクトも同じ条件で読める', () => {
    expect(parseOrder(valid)).toEqual({ ok: true, order: valid });
    expect(parseOrder({ ...valid, lines: 'x' })).toEqual(readFail);
  });

  it('JSON として読めない', () => {
    expect(parseOrder('{not json')).toEqual(readFail);
    expect(parseOrder('')).toEqual(readFail);
  });

  it('JSON がオブジェクトでない（null、配列、数）', () => {
    expect(parseOrder('null')).toEqual(readFail);
    expect(parseOrder('[]')).toEqual(readFail);
    expect(parseOrder('1')).toEqual(readFail);
  });

  it.each([
    'requestId',
    'systemVersion',
    'catalogVersion',
    'name',
    'delivery',
    'note',
    'lines',
  ] as const)('%s がないと読み取りの文言', (key) => {
    expect(parseOrder(json(without(key)))).toEqual(readFail);
  });

  it.each(['requestId', 'systemVersion', 'catalogVersion', 'name', 'delivery', 'note'] as const)(
    '%s の型が違う（数）と読み取りの文言',
    (key) => {
      expect(parseOrder(json({ ...valid, [key]: 1 }))).toEqual(readFail);
    },
  );

  it('requestId が空の文字のとき読み取りの文言', () => {
    expect(parseOrder(json({ ...valid, requestId: '' }))).toEqual(readFail);
  });

  it.each(['r1', 'abc', `${valid.requestId}-x`, ` ${valid.requestId}`, "'=1+1", '=1+1'])(
    'requestId が UUID の形でない（%s）と読み取りの文言',
    (requestId) => {
      expect(parseOrder(json({ ...valid, requestId }))).toEqual(readFail);
    },
  );

  it('requestId は UUID の形なら、大文字でも読める', () => {
    const requestId = valid.requestId.toUpperCase();
    expect(parseOrder(json({ ...valid, requestId }))).toEqual({
      ok: true,
      order: { ...valid, requestId },
    });
  });

  it('lines が配列でなく文字列のとき読み取りの文言', () => {
    expect(parseOrder(json({ ...valid, lines: 'abc' }))).toEqual(readFail);
  });

  it('lines の要素が null のとき読み取りの文言', () => {
    expect(parseOrder(json({ ...valid, lines: [null] }))).toEqual(readFail);
  });

  it('favorites が文字列でも誤りにしない。お気に入りは空として扱う', () => {
    const r = parseOrder(json({ ...valid, favorites: 'abc' }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.order.favorites).toEqual([]);
  });

  it('deviceId がない、または文字でなくても誤りにしない。空として扱う', () => {
    const r1 = parseOrder(json(without('deviceId')));
    const r2 = parseOrder(json({ ...valid, deviceId: 5 }));
    for (const r of [r1, r2]) {
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.order.deviceId).toBe('');
    }
  });

  it('lines の中の grams が文字列 "100" のときは、読み取りでは通り、検証が量の文言にする（読み取りの文言ではない）', () => {
    const r = parseOrder(json({ ...valid, lines: [{ productId: A, grams: '100' }] }));
    expect(r.ok).toBe(true);
    if (r.ok)
      expect(validateOrder(r.order, catalog)).toMatchObject({
        code: 'INVALID',
        message: MSG.grams,
      });
  });

  it('lines の中の productId が文字でないときは、読み取りでは通り、検証が豆の文言にする', () => {
    const r = parseOrder(json({ ...valid, lines: [{ productId: 5, grams: 100 }] }));
    expect(r.ok).toBe(true);
    if (r.ok)
      expect(validateOrder(r.order, catalog)).toMatchObject({
        code: 'INVALID',
        message: MSG.badProduct,
      });
  });
});

describe('シナリオアウトライン: 注文時の検証が、1つの code とお客さん向けの文言を返す', () => {
  const rows: [string, string, OrderRequest, Catalog][] = [
    ['受付停止中', 'CLOSED', makeOrder(), makeCatalog({ accepting: false })],
    ['名前が空', 'INVALID', makeOrder({ name: '' }), catalog],
    ['名前が31字', 'INVALID', makeOrder({ name: 'あ'.repeat(31) }), catalog],
    ['備考が501字', 'INVALID', makeOrder({ note: 'あ'.repeat(501) }), catalog],
    ['明細が0件', 'INVALID', makeOrder({ lines: [] }), catalog],
    ['売り切れの豆を含む', 'SOLD_OUT', makeOrder({ lines: lines([S, 100]) }), catalog],
    [
      '種類数が上限を超える',
      'LIMIT',
      makeOrder({ lines: lines([A, 100], [B, 100], [C, 100], [D, 100]) }),
      catalog,
    ],
    [
      '合計が上限を超える',
      'LIMIT',
      makeOrder({ lines: lines([A, 200], [B, 200], [C, 150]) }),
      catalog,
    ],
    ['無効な受け取り方法', 'INVALID', makeOrder({ delivery: 'お届け' }), catalog],
    ['存在しない豆を含む', 'INVALID', makeOrder({ lines: lines(['b0nothing0', 100]) }), catalog],
  ];
  it.each(rows)('%s の注文は、code %s と、お客さん向けの文言を返す', (_name, code, order, cat) => {
    const r = validateOrder(order, cat);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe(code);
      expect(r.message.length).toBeGreaterThan(0);
    }
  });
});

describe('シナリオ: 名前と備考の長さの境界', () => {
  it.each([
    ['名前が1字', makeOrder({ name: 'あ' })],
    ['名前が30字', makeOrder({ name: 'あ'.repeat(30) })],
    ['備考が500字', makeOrder({ note: 'あ'.repeat(500) })],
  ])('%s は誤りにならない', (_name, order) => {
    expect(validateOrder(order, catalog).ok).toBe(true);
  });
});

// 注文時の選択肢と送料無料になる豆代（T3-5、#110。validation.md §4.3 の行9、§4.4 の注文時の選択肢の例、§4.6）。
// メニューは、挽き方（豆のまま 0、中挽き 50）と、袋（袋なし 0、袋あり 30）。細挽きは有効がオフなので、メニューにない。
type Choices = Record<string, string>;
const choicesCatalog = makeChoicesCatalog();
const orderWith = (choices: unknown, over: Partial<OrderRequest> = {}): OrderRequest =>
  makeOrder({
    lines: [{ productId: A, grams: 100, choices: choices as Choices }],
    ...over,
  });
const lineOf = (r: ReturnType<typeof validateOrder>) => {
  if (!r.ok) throw new Error(`通るはずが ${r.code}`);
  return r.order.lines[0];
};

describe('シナリオ: 選択肢を送らなかった明細は初期値で受け付ける', () => {
  it('挽き方を含まない明細（choices を省略）は誤りにならず、整えた choices は空（初期値の豆のまま）', () => {
    const r = validateOrder(makeOrder(), choicesCatalog);
    expect(r.ok).toBe(true);
    expect(lineOf(r)?.choices).toEqual({});
  });

  it('choices が {} のときも同じ。選択肢の料金は 0 で、豆代は豆の代金だけ', () => {
    const r = validateOrder(orderWith({}), choicesCatalog);
    expect(r).toMatchObject({ ok: true, subtotal: 500 });
    expect(lineOf(r)?.choices).toEqual({});
  });

  it('初期値と同じ候補を送っても通り、整えた choices には入れない（挽き方 豆のまま）', () => {
    const r = validateOrder(orderWith({ 挽き方: '豆のまま' }), choicesCatalog);
    expect(r.ok).toBe(true);
    expect(lineOf(r)?.choices).toEqual({});
  });

  it('整えた choices のキーは、お客さんが送った順ではなく、メニューの名前の並び（挽き方、袋）', () => {
    const r = validateOrder(orderWith({ 袋: '袋あり', 挽き方: '中挽き' }), choicesCatalog);
    expect(r.ok).toBe(true);
    expect(Object.keys(lineOf(r)?.choices ?? {})).toEqual(['挽き方', '袋']);
  });

  it('メニューに注文時の選択肢がないとき、choices を省略した注文は通り、整えた choices は空', () => {
    const r = validateOrder(makeOrder(), makeCatalog());
    expect(r.ok).toBe(true);
    expect(lineOf(r)?.choices).toEqual({});
  });
});

describe('注文時の選択肢が通ったときの、整えた choices と豆代（validation.md §4.4 の例）', () => {
  it.each([
    ['挽き方 中挽き', { 挽き方: '中挽き' }, { 挽き方: '中挽き' }, 550],
    [
      '挽き方 中挽き と 袋 袋あり',
      { 挽き方: '中挽き', 袋: '袋あり' },
      { 挽き方: '中挽き', 袋: '袋あり' },
      580,
    ],
    [
      '挽き方 中挽き と 袋 袋なし（初期値）',
      { 挽き方: '中挽き', 袋: '袋なし' },
      { 挽き方: '中挽き' },
      550,
    ],
  ])(
    '%s: 整えた choices は初期値から変えた候補だけ、豆代は選択肢の料金を含む',
    (_n, sent, kept, subtotal) => {
      const r = validateOrder(orderWith(sent), choicesCatalog);
      expect(r).toMatchObject({ ok: true, subtotal, total: subtotal });
      expect(lineOf(r)?.choices).toEqual(kept);
    },
  );

  it('選択肢は、種類数と量の上限に関係しない（A、B、C 各 100g にそれぞれ 中挽き で通り、豆代は各 50円を含む）', () => {
    const r = validateOrder(
      makeOrder({
        lines: [A, B, C].map((id) => ({
          productId: id,
          grams: 100,
          choices: { 挽き方: '中挽き' },
        })),
      }),
      choicesCatalog,
    );
    expect(r).toMatchObject({ ok: true, subtotal: 500 + 600 + 650 + 150, grams: 300 });
  });

  it('送料は、選択肢の料金を含む豆代で決まる（郵送、送料無料になる豆代 3000円）', () => {
    const post = (choices: Choices) =>
      validateOrder(
        orderWith(choices, { delivery: '郵送' }),
        withProductPrice(makeChoicesCatalog(3000), A, 2950),
      );
    // 豆の代金 2950円 + 中挽き 50円 = 3000円で、送料無料
    expect(post({ 挽き方: '中挽き' })).toMatchObject({
      ok: true,
      subtotal: 3000,
      shipping: 0,
      total: 3000,
    });
    // 初期値のまま（料金 0円）なら 2950円で、送料 300円
    expect(post({})).toMatchObject({ ok: true, subtotal: 2950, shipping: 300, total: 3250 });
  });
});

/** 豆の100g価格を変えた Catalog。 */
function withProductPrice(c: Catalog, id: string, price100g: number): Catalog {
  return { ...c, products: c.products.map((p) => (p.id === id ? { ...p, price100g } : p)) };
}

describe('シナリオ: 送料無料になる豆代が 0 なら、常に送料は 0 になる: validateOrder の送料', () => {
  it('郵送の送料無料になる豆代が 0 なら、豆代が 500円でも送料は 0円', () => {
    const r = validateOrder(makeOrder({ delivery: '郵送' }), makeChoicesCatalog(0));
    expect(r).toMatchObject({ ok: true, subtotal: 500, shipping: 0, total: 500 });
  });
});

describe('シナリオ: 送料無料になる豆代が空なら、豆代によらず送料がかかる: validateOrder の送料', () => {
  it('郵送の送料無料になる豆代が空なら、豆代が 60000円（豆 A の 20000円を 300g）でも送料は 300円', () => {
    const r = validateOrder(
      makeOrder({ delivery: '郵送', lines: lines([A, 300]) }),
      withProductPrice(makeChoicesCatalog(null), A, 20000),
    );
    expect(r).toMatchObject({ ok: true, subtotal: 60000, shipping: 300 });
  });
});

describe('シナリオアウトライン: 候補にない値と有効でない候補は注文時の検証で拒否する', () => {
  it.each([
    ['細挽き（シートで有効がオフ）', { 挽き方: '細挽き' }],
    ['粗挽き（存在しない候補）', { 挽き方: '粗挽き' }],
  ])('挽き方 %s の明細は、INVALID で選択肢の文言を返す', (_n, choices) => {
    expect(validateOrder(orderWith(choices), choicesCatalog)).toEqual(fail('INVALID', MSG.choice));
  });
});

describe('注文時の選択肢の誤り（validation.md §4.3 の行9。そのほかの例と境界）', () => {
  it.each([
    ['空の候補', { 挽き方: '' }],
    ['後ろに空白のある候補（そのまま比べる）', { 挽き方: '中挽き ' }],
    ['値が数', { 挽き方: 1 }],
    ['値が配列', { 挽き方: ['中挽き'] }],
    ['値が null', { 挽き方: null }],
    ['値が真偽', { 挽き方: true }],
    ['値が文字のオブジェクト', { 挽き方: { value: '中挽き' } }],
    ['メニューにない選択肢の名前と有効な候補', { 挽き方: '中挽き', 缶: '大' }],
    ['choices が null', null],
    ['choices が配列', []],
    ['choices が文字', '中挽き'],
    ['choices が数', 5],
    ['choices が真偽', true],
  ])('%s は INVALID（選択肢の文言）', (_n, choices) => {
    expect(validateOrder(orderWith(choices), choicesCatalog)).toEqual(fail('INVALID', MSG.choice));
  });

  it('文言に、お客さんが送った選択肢の名前と値を入れない', () => {
    const r = validateOrder(orderWith({ 缶: '<b>大</b>' }), choicesCatalog);
    expect(r).toMatchObject({ ok: false });
    if (!r.ok) {
      expect(r.message).not.toContain('缶');
      expect(r.message).not.toContain('大');
    }
  });

  it('constructor や __proto__ などの名前は、メニューにある名前として扱わない', () => {
    expect(validateOrder(orderWith({ constructor: '豆のまま' }), choicesCatalog)).toEqual(
      fail('INVALID', MSG.choice),
    );
    const parsed = parseOrder(
      JSON.stringify({
        ...makeOrder(),
        lines: [{ productId: A, grams: 100, choices: '__PROTO__' }],
      }).replace('"__PROTO__"', '{"__proto__":"豆のまま"}'),
    );
    if (!parsed.ok) throw new Error('読めるはず');
    expect(validateOrder(parsed.order, choicesCatalog)).toEqual(fail('INVALID', MSG.choice));
  });

  it('メニューが注文時の選択肢を持たないとき、choices に名前が1つでもあれば INVALID', () => {
    expect(validateOrder(orderWith({ 挽き方: '中挽き' }), makeCatalog())).toEqual(
      fail('INVALID', MSG.choice),
    );
  });

  it('量の誤り（行8）が先: 量が 50g で、choices が 粗挽き のとき、量の文言', () => {
    const o = makeOrder({
      lines: [{ productId: A, grams: 50, choices: { 挽き方: '粗挽き' } }],
    });
    expect(validateOrder(o, choicesCatalog)).toEqual(fail('INVALID', MSG.grams));
  });

  it('選択肢の誤り（行9）が受け取り方法の誤り（行10）より先', () => {
    expect(
      validateOrder(orderWith({ 挽き方: '粗挽き' }, { delivery: 'お届け' }), choicesCatalog),
    ).toEqual(fail('INVALID', MSG.choice));
  });

  it('選択肢の誤り（INVALID）が、売り切れ（SOLD_OUT）より先', () => {
    const o = makeOrder({
      lines: [{ productId: S, grams: 100, choices: { 挽き方: '粗挽き' } }],
    });
    expect(validateOrder(o, choicesCatalog)).toEqual(fail('INVALID', MSG.choice));
  });

  it('受付中がオフなら、選択肢の誤りより CLOSED が先', () => {
    const c = { ...choicesCatalog, settings: { ...choicesCatalog.settings, accepting: false } };
    expect(validateOrder(orderWith({ 挽き方: '粗挽き' }), c)).toEqual(fail('CLOSED', MSG.closed));
  });

  it('複数の明細は、明細の順に判定し、1つでも誤りなら拒否する', () => {
    const o = makeOrder({
      lines: [
        { productId: A, grams: 100, choices: { 挽き方: '中挽き' } },
        { productId: B, grams: 100, choices: { 挽き方: '粗挽き' } },
      ],
    });
    expect(validateOrder(o, choicesCatalog)).toEqual(fail('INVALID', MSG.choice));
  });
});

describe('シナリオ: 公開中のメニューにない選択肢の名前を送った注文は拒否する', () => {
  it('公開中のメニューにない選択肢の名前「缶」の明細は、INVALID で選択肢の文言を返す', () => {
    expect(validateOrder(orderWith({ 缶: '大' }), choicesCatalog)).toEqual(
      fail('INVALID', MSG.choice),
    );
  });
});

describe('シナリオ: 同じ豆を選択肢違いで2行にした注文は拒否する', () => {
  it('豆 A を 豆のまま 100g と 中挽き 100g の2行にすると、同じ豆が重なった文言（T3-1 のまま）', () => {
    const o = makeOrder({
      lines: [
        { productId: A, grams: 100, choices: { 挽き方: '豆のまま' } },
        { productId: A, grams: 100, choices: { 挽き方: '中挽き' } },
      ],
    });
    expect(validateOrder(o, choicesCatalog)).toEqual(fail('INVALID', MSG.dup));
  });
});

describe('parseOrder: 明細の choices', () => {
  it('明細の choices を、型の確認をせずにそのまま渡す（確認は明細の検証が行う）', () => {
    const body = {
      ...makeOrder(),
      lines: [
        { productId: A, grams: 100, choices: { 挽き方: '中挽き' } },
        { productId: B, grams: 100, choices: 'x' },
        { productId: C, grams: 100 },
      ],
    };
    const r = parseOrder(body);
    if (!r.ok) throw new Error('読めるはず');
    expect(r.order.lines[0]).toMatchObject({ choices: { 挽き方: '中挽き' } });
    expect(r.order.lines[1]).toMatchObject({ choices: 'x' });
    expect(r.order.lines[2]?.choices).toBeUndefined();
  });
});
