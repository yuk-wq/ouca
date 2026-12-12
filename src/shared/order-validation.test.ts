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
      { ...makeCatalog(), deliveries: [{ name: '手渡し', fee: 0, description: '' }] },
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
  const rows: [string, OrderRequest, Catalog, string][] = [
    ['受付停止中', makeOrder(), makeCatalog({ accepting: false }), 'CLOSED'],
    ['名前が空', makeOrder({ name: '' }), catalog, 'INVALID'],
    ['名前が31字', makeOrder({ name: 'あ'.repeat(31) }), catalog, 'INVALID'],
    ['備考が501字', makeOrder({ note: 'あ'.repeat(501) }), catalog, 'INVALID'],
    ['明細が0件', makeOrder({ lines: [] }), catalog, 'INVALID'],
    ['売り切れの豆を含む', makeOrder({ lines: lines([S, 100]) }), catalog, 'SOLD_OUT'],
    [
      '種類数が上限を超える',
      makeOrder({ lines: lines([A, 100], [B, 100], [C, 100], [D, 100]) }),
      catalog,
      'LIMIT',
    ],
    [
      '合計が上限を超える',
      makeOrder({ lines: lines([A, 200], [B, 200], [C, 150]) }),
      catalog,
      'LIMIT',
    ],
    ['無効な受け取り方法', makeOrder({ delivery: 'お届け' }), catalog, 'INVALID'],
    ['存在しない豆を含む', makeOrder({ lines: lines(['b0nothing0', 100]) }), catalog, 'INVALID'],
  ];
  it.each(rows)('%s の注文は、code %s と、お客さん向けの文言を返す', (_name, order, cat, code) => {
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
