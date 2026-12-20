// T4-12（#163）。公開の前の変更点（PublishChanges）と、下書きを表すハッシュの入力の、純粋関数のテスト。ダミーデータだけを使う。
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installGas } from '../../../test/fakes/gas';
import { patch, toRaw, withGrind } from '../../../test/helpers/menu-fixtures';
import { eightBeans, beanId } from '../../../test/helpers/publish-book';
import { buildCatalog } from '../../shared/menu/catalog';
import { readMenuSheets } from '../../shared/menu/read';
import type { MenuSheets } from '../../shared/menu/types';
import type { Catalog, PublishedServerSettings } from '../../shared/types';
import { draftHashInput, publishChanges, toHex } from './publish-changes';

afterEach(() => {
  vi.unstubAllGlobals();
});

const META = { version: '20261219-093015-ab12', publishedAt: '2026-12-19T09:30:15+09:00' };
const SETTINGS: PublishedServerSettings = { notifyEmail: 'owner-notify@example.com' };

/** 編集を加えた入力から作る Catalog（検証の誤りがないこと） */
function catalogOf(edit: (sheets: MenuSheets) => void = () => {}, meta = META): Catalog {
  const sheets = eightBeans();
  edit(sheets);
  return buildCatalog(readMenuSheets(toRaw(sheets)), meta).catalog;
}

const NO_CHANGES = {
  nowVisible: [],
  nowHidden: [],
  nowSoldOut: [],
  noLongerSoldOut: [],
  priceChanges: [],
  accepting: null,
  otherChanged: false,
};

describe('シナリオ: 公開の変更点が返る', () => {
  it('前回から何も変えていなければ、変更点がすべて空で、accepting が null、otherChanged が false', () => {
    expect(publishChanges(catalogOf(), catalogOf())).toEqual({
      firstPublish: false,
      ...NO_CHANGES,
    });
  });

  it('公開中のメニューがなければ（初めての公開）、firstPublish が true、表示の豆すべてが nowVisible に入り、accepting は { before: null, after: true }', () => {
    const draft = catalogOf();
    const changes = publishChanges(null, draft);
    expect(changes.firstPublish).toBe(true);
    expect(changes.nowVisible).toEqual(draft.products.map((p) => ({ id: p.id, name: p.name })));
    expect(changes.nowVisible).toHaveLength(8);
    expect(changes.accepting).toEqual({ before: null, after: true });
    expect(changes.nowHidden).toEqual([]);
    expect(changes.nowSoldOut).toEqual([]);
    expect(changes.priceChanges).toEqual([]);
  });

  it('下書きで表示になった豆は nowVisible、表示でなくなった豆（取扱終了を含む）は nowHidden に、豆の ID と名前で入る', () => {
    const published = catalogOf((s) => {
      patch(s.products, 2, { visible: false });
      patch(s.products, 3, { discontinued: true, visible: false });
    });
    const draft = catalogOf((s) => {
      patch(s.products, 4, { visible: false });
      patch(s.products, 5, { discontinued: true, visible: false });
    });
    const changes = publishChanges(published, draft);
    expect(changes.nowVisible).toEqual([
      { id: beanId(1), name: 'エチオピア' },
      { id: beanId(2), name: 'ブラジル' },
    ]);
    expect(changes.nowHidden).toEqual([
      { id: beanId(3), name: 'コロンビア' },
      { id: beanId(4), name: 'ケニア' },
    ]);
    expect(changes.otherChanged).toBe(false);
  });

  it('売り切れになる豆は nowSoldOut、売り切れが外れる豆は noLongerSoldOut に入る', () => {
    const published = catalogOf((s) => patch(s.products, 3, { soldOut: true }));
    const draft = catalogOf((s) => patch(s.products, 2, { soldOut: true }));
    const changes = publishChanges(published, draft);
    expect(changes.nowSoldOut).toEqual([{ id: beanId(1), name: 'エチオピア' }]);
    expect(changes.noLongerSoldOut).toEqual([{ id: beanId(2), name: 'ブラジル' }]);
    expect(changes.nowVisible).toEqual([]);
    expect(changes.otherChanged).toBe(false);
  });

  it('受付中が変わったときだけ accepting が { before, after } になる', () => {
    const open = catalogOf();
    const closed = { ...open, settings: { ...open.settings, accepting: false } };
    expect(publishChanges(open, closed).accepting).toEqual({ before: true, after: false });
    expect(publishChanges(closed, open).accepting).toEqual({ before: false, after: true });
    expect(publishChanges(open, open).accepting).toBeNull();
  });

  it('豆の100g価格、カテゴリの100g価格、受け取り方法の料金の変更が、それぞれの種類で入る（豆の価格は Catalog の100g価格で比べる）', () => {
    const published = catalogOf();
    const draft = catalogOf((s) => {
      patch(s.products, 5, { price100g: 800 });
      patch(s.categories, 3, { price100g: 650 });
      patch(s.deliveries, 3, { fee: 400 });
    });
    const changes = publishChanges(published, draft);
    expect(changes.priceChanges).toContainEqual({
      kind: 'product',
      name: 'ケニア',
      before: 500,
      after: 800,
    });
    expect(changes.priceChanges).toContainEqual({
      kind: 'category',
      name: 'SPECIAL',
      before: 600,
      after: 650,
    });
    expect(changes.priceChanges).toContainEqual({
      kind: 'delivery',
      name: '郵送',
      before: 300,
      after: 400,
    });
    expect(changes.priceChanges.filter((c) => c.kind === 'category')).toHaveLength(1);
  });

  it('カテゴリの100g価格が変わり、豆がそのカテゴリの価格を使っているときは、category だけが出て、豆の product は出ない', () => {
    const changes = publishChanges(
      catalogOf(),
      catalogOf((s) => patch(s.categories, 2, { price100g: 550 })),
    );
    expect(changes.priceChanges).toEqual([
      { kind: 'category', name: 'STANDARD', before: 500, after: 550 },
    ]);
  });

  it('カテゴリの価格が変わったときも、豆自身の価格を持つ豆の価格が変わったなら、product が出る。豆の価格が変わっていない豆は出ない', () => {
    const published = catalogOf((s) => patch(s.products, 2, { price100g: 500 }));
    const draft = catalogOf((s) => {
      patch(s.categories, 2, { price100g: 550 });
      patch(s.products, 2, { price100g: 800 });
    });
    expect(publishChanges(published, draft).priceChanges).toEqual([
      { kind: 'product', name: 'エチオピア', before: 500, after: 800 },
      { kind: 'category', name: 'STANDARD', before: 500, after: 550 },
    ]);
  });

  it('豆のカテゴリが前後で違うときは、価格が変わった豆を product として出す', () => {
    const published = catalogOf();
    const draft = catalogOf((s) => patch(s.products, 2, { category: 'SPECIAL' }));
    expect(publishChanges(published, draft).priceChanges).toEqual([
      { kind: 'product', name: 'エチオピア', before: 500, after: 600 },
    ]);
  });

  it('価格の変更の並びは、豆、カテゴリ、受け取り方法の順で、同じ種類の中は行の順', () => {
    const published = catalogOf();
    const draft = catalogOf((s) => {
      patch(s.products, 6, { price100g: 900 });
      patch(s.products, 3, { price100g: 800 });
      patch(s.categories, 3, { price100g: 650 });
      patch(s.deliveries, 3, { fee: 400 });
      patch(s.deliveries, 2, { fee: 10 });
    });
    const kinds = publishChanges(published, draft).priceChanges.map((c) => c.kind);
    const rank = { product: 0, category: 1, delivery: 2 } as const;
    const ranks = kinds.map((k) => rank[k as keyof typeof rank]);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    const products = publishChanges(published, draft).priceChanges.filter(
      (c) => c.kind === 'product',
    );
    expect(products.map((c) => c.name)).toEqual(['ブラジル', 'グアテマラ']);
    const deliveries = publishChanges(published, draft).priceChanges.filter(
      (c) => c.kind === 'delivery',
    );
    expect(deliveries.map((c) => c.name)).toEqual(['手渡し', '郵送']);
  });

  it('文言や説明だけの変更では、上の欄がすべて空で otherChanged が true', () => {
    const changes = publishChanges(
      catalogOf(),
      catalogOf((s) => patch(s.products, 2, { description: '説明を変えた' })),
    );
    expect(changes).toEqual({ firstPublish: false, ...NO_CHANGES, otherChanged: true });
  });

  it('豆の並び替えだけでも otherChanged が true（上の欄は空）', () => {
    const draft = catalogOf();
    const reordered = { ...draft, products: [...draft.products].reverse() };
    expect(publishChanges(draft, reordered)).toEqual({
      firstPublish: false,
      ...NO_CHANGES,
      otherChanged: true,
    });
  });

  it('豆 A の価格と豆 B の説明を両方変えると、priceChanges が出て、otherChanged も true', () => {
    const changes = publishChanges(
      catalogOf(),
      catalogOf((s) => {
        patch(s.products, 2, { price100g: 800 });
        patch(s.products, 3, { description: '説明を変えた' });
      }),
    );
    expect(changes.priceChanges).toEqual([
      { kind: 'product', name: 'エチオピア', before: 500, after: 800 },
    ]);
    expect(changes.otherChanged).toBe(true);
  });

  it('売り切れと受付中と価格だけの変更では otherChanged は false', () => {
    const published = catalogOf();
    const draft = catalogOf((s) => {
      patch(s.products, 2, { soldOut: true });
      patch(s.products, 3, { price100g: 800 });
      patch(s.categories, 3, { price100g: 650 });
      patch(s.deliveries, 3, { fee: 400, freeShippingFrom: 3000 });
    });
    const closed = { ...draft, settings: { ...draft.settings, accepting: false } };
    expect(publishChanges(published, closed).otherChanged).toBe(false);
  });

  it('豆が価格の変わったカテゴリへ移り、前後の価格がそのカテゴリの前後の価格と同じときは、product が出る', () => {
    const published = catalogOf((s) => patch(s.categories, 3, { price100g: 500 }));
    const draft = catalogOf((s) => {
      patch(s.categories, 3, { price100g: 650 });
      patch(s.products, 2, { category: 'SPECIAL' });
    });
    expect(publishChanges(published, draft).priceChanges).toEqual([
      { kind: 'product', name: 'エチオピア', before: 500, after: 650 },
      { kind: 'category', name: 'SPECIAL', before: 500, after: 650 },
    ]);
  });

  it('価格だけの変更では otherChanged は false', () => {
    const changes = publishChanges(
      catalogOf(),
      catalogOf((s) => patch(s.deliveries, 3, { fee: 400 })),
    );
    expect(changes.priceChanges).toHaveLength(1);
    expect(changes.otherChanged).toBe(false);
  });
});

describe('シナリオ: 公開の前の変更点に、候補の料金と送料無料になる豆代の変更が入る', () => {
  const withFree = (from: number | null) => (s: MenuSheets) => {
    patch(s.deliveries, 3, { freeShippingFrom: from });
  };
  const editChoice = (fee: number | null) => (s: MenuSheets) => {
    withGrind(s);
    patch(s.orderChoices, 3, { fee });
  };

  it('候補の料金の変更だけのとき、priceChanges に入り、otherChanged は false', () => {
    const changes = publishChanges(catalogOf(editChoice(50)), catalogOf(editChoice(80)));
    expect(changes.priceChanges).toHaveLength(1);
    expect(changes.otherChanged).toBe(false);
  });

  it('候補 中挽き の料金が 50円から 80円に、郵送の送料無料になる豆代が 3000円から 4000円に変わったとき、それぞれの種類で入る', () => {
    const published = catalogOf((s) => {
      editChoice(50)(s);
      withFree(3000)(s);
    });
    const draft = catalogOf((s) => {
      editChoice(80)(s);
      withFree(4000)(s);
    });
    const { priceChanges } = publishChanges(published, draft);
    expect(priceChanges).toContainEqual({
      kind: 'orderChoiceFee',
      name: '挽き方',
      value: '中挽き',
      before: 50,
      after: 80,
    });
    expect(priceChanges).toContainEqual({
      kind: 'freeShippingFrom',
      name: '郵送',
      before: 3000,
      after: 4000,
    });
    expect(priceChanges).toHaveLength(2);
  });

  it('送料無料になる豆代、候補の料金の順で、豆、カテゴリ、受け取り方法の料金の後に並ぶ', () => {
    const published = catalogOf((s) => {
      editChoice(50)(s);
      withFree(3000)(s);
    });
    const draft = catalogOf((s) => {
      editChoice(80)(s);
      withFree(4000)(s);
      patch(s.deliveries, 3, { fee: 400 });
      patch(s.categories, 3, { price100g: 650 });
    });
    const kinds = publishChanges(published, draft).priceChanges.map((c) => c.kind);
    expect(kinds.slice(0, 2)).toEqual(['category', 'delivery']);
    expect(kinds.slice(2)).toEqual(['freeShippingFrom', 'orderChoiceFee']);
  });

  it.each([
    ['空から 3000', null, 3000],
    ['3000 から空', 3000, null],
    ['空から 0（0 と空は別）', null, 0],
    ['0 から空', 0, null],
  ] as const)(
    '郵送の送料無料になる豆代が %s に変わると、before と after をそのまま持つ',
    (_label, before, after) => {
      const { priceChanges } = publishChanges(
        catalogOf(withFree(before)),
        catalogOf(withFree(after)),
      );
      expect(priceChanges).toEqual([{ kind: 'freeShippingFrom', name: '郵送', before, after }]);
    },
  );

  it('送料無料になる豆代が、空のまま、または同じ値のままなら入らない', () => {
    expect(
      publishChanges(catalogOf(withFree(null)), catalogOf(withFree(null))).priceChanges,
    ).toEqual([]);
    expect(publishChanges(catalogOf(withFree(0)), catalogOf(withFree(0))).priceChanges).toEqual([]);
  });

  it('候補の料金が空から 0 に変わっても、priceChanges に出さない（空は 0 として比べる）', () => {
    const { priceChanges, otherChanged } = publishChanges(
      catalogOf(editChoice(null)),
      catalogOf(editChoice(0)),
    );
    expect(priceChanges).toEqual([]);
    expect(otherChanged).toBe(false);
  });

  it('候補 細挽き を有効にして新しく足したときは priceChanges に出さず、otherChanged が true', () => {
    const published = catalogOf(withGrind);
    const draft = catalogOf((s) => {
      withGrind(s);
      patch(s.orderChoices, 4, { enabled: true });
    });
    const changes = publishChanges(published, draft);
    expect(draft.orderChoices[0]!.values.map((v) => v.value)).toContain('細挽き');
    expect(changes.priceChanges).toEqual([]);
    expect(changes.otherChanged).toBe(true);
  });

  it('公開中のメニューがない（初めての公開）ときは、priceChanges が空', () => {
    expect(publishChanges(null, catalogOf(withFree(3000))).priceChanges).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// ハッシュの入力と16進
// ---------------------------------------------------------------------------

/** キーの並びを逆にしたコピー（入れ子の中まで） */
function reverseKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(reverseKeys);
  if (typeof v === 'object' && v !== null) {
    return Object.fromEntries(
      Object.entries(v)
        .reverse()
        .map(([k, x]) => [k, reverseKeys(x)]),
    );
  }
  return v;
}

describe('シナリオ: 確認の後に下書きが変わっていたら、公開せず、確認からやり直させる（下書きの照合）', () => {
  it('入力は { catalog, serverSettings } の JSON。キーを入れ子の中まで昇順に並べ、配列の並びは変えず、空白を入れない', () => {
    const catalog = {
      version: 'v1',
      publishedAt: '2026-12-19T09:30:15+09:00',
      b: 1,
      a: { d: 2, c: [3, { z: 1, y: 2 }] },
    } as unknown as Catalog;
    expect(draftHashInput(catalog, { notifyEmail: 'x@example.com' })).toBe(
      '{"catalog":{"a":{"c":[3,{"y":2,"z":1}],"d":2},"b":1},"serverSettings":{"notifyEmail":"x@example.com"}}',
    );
  });

  it('値が undefined のキーは JSON.stringify と同じく落とす', () => {
    const catalog = { version: 'v', publishedAt: 't', a: 1, b: undefined } as unknown as Catalog;
    expect(draftHashInput(catalog, SETTINGS)).toBe(
      '{"catalog":{"a":1},"serverSettings":{"notifyEmail":"owner-notify@example.com"}}',
    );
  });

  it('キーの並びが違うだけの同じ内容は、同じ入力になる', () => {
    const catalog = catalogOf();
    expect(draftHashInput(reverseKeys(catalog) as Catalog, SETTINGS)).toBe(
      draftHashInput(catalog, SETTINGS),
    );
  });

  it('version と publishedAt だけが違えば、同じ入力になる', () => {
    const a = catalogOf();
    const b = catalogOf(() => {}, {
      version: '20270101-000000-zz99',
      publishedAt: '2027-01-01T00:00:00+09:00',
    });
    expect(a.version).not.toBe(b.version);
    expect(draftHashInput(a, SETTINGS)).toBe(draftHashInput(b, SETTINGS));
    expect(draftHashInput(a, SETTINGS)).not.toContain(META.version);
  });

  it('豆の並びだけが違えば、入力が違う（配列の並びは変えない）', () => {
    const catalog = catalogOf();
    const reordered = { ...catalog, products: [...catalog.products].reverse() };
    expect(draftHashInput(reordered, SETTINGS)).not.toBe(draftHashInput(catalog, SETTINGS));
  });

  it('説明が違う、通知先メールが違うと、入力が違う', () => {
    const catalog = catalogOf();
    const edited = catalogOf((s) => patch(s.products, 2, { description: '説明を変えた' }));
    expect(draftHashInput(edited, SETTINGS)).not.toBe(draftHashInput(catalog, SETTINGS));
    expect(draftHashInput(catalog, { notifyEmail: 'other@example.com' })).not.toBe(
      draftHashInput(catalog, SETTINGS),
    );
  });
});

describe('シナリオ: 確認の後に下書きが変わっていたら、公開せず、確認からやり直させる（16進への変換）', () => {
  it.each([
    [[0], '00'],
    [[1, 15, 16], '010f10'],
    [[127], '7f'],
    [[-128], '80'],
    [[128], '80'],
    [[-1], 'ff'],
    [[255], 'ff'],
    [[1, -2, 3], '01fe03'],
  ] as const)('%j は小文字の16進 %s になる（-128〜127 でも 0〜255 でも同じ）', (bytes, hex) => {
    expect(toHex(bytes)).toBe(hex);
  });

  it('テストダブルの computeDigest の結果（符号つき）と、0〜255 にそろえた結果が、同じ64字の16進になり、Node の SHA-256 と一致する', () => {
    installGas();
    const text = draftHashInput(catalogOf(), SETTINGS);
    const signed = Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      text,
      Utilities.Charset.UTF_8,
    );
    const unsigned = signed.map((b) => (b < 0 ? b + 256 : b));
    const expected = createHash('sha256').update(text, 'utf8').digest('hex');
    expect(toHex(signed)).toBe(expected);
    expect(toHex(unsigned)).toBe(expected);
    expect(expected).toMatch(/^[0-9a-f]{64}$/);
    expect(signed.some((b) => b < 0)).toBe(true);
  });
});
