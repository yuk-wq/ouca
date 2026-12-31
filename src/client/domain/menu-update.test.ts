// #34 メニューが新しくなったときの選択の扱いのテスト
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateOrder } from '../../shared/order-validation';
import type { Catalog, CatalogProduct } from '../../shared/types';
import { applyNewMenu, type MenuState } from './menu-update';
import type { Selection } from './selection';

const mock = (): Catalog =>
  JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../../../mock/catalog.json'), 'utf8'),
  ) as Catalog;

const grind = (...values: string[]) => ({
  name: '挽き方',
  values: values.map((value, i) => ({ id: `o0000000${i}`, value, fee: 0 })),
});

const oldMenu = (): Catalog => ({ ...mock(), orderChoices: [grind('豆のまま', '中挽き')] });

const [A, B, C] = oldMenu().products.map((p) => p.id) as [string, string, string];
const nameOf = (id: string) => oldMenu().products.find((p) => p.id === id)!.name;

const line = (grams: number, value = '豆のまま') => ({ grams, choices: { 挽き方: value } });

function state(selection: Selection, rest: Partial<MenuState> = {}): MenuState {
  return {
    selection,
    delivery: '手渡し',
    filters: {},
    sort: { label: 'おすすめ順', key: 'recommended', dir: 'asc' },
    ...rest,
  };
}

const withProduct = (c: Catalog, id: string, change: Partial<CatalogProduct>): Catalog => ({
  ...c,
  products: c.products.map((p) => (p.id === id ? { ...p, ...change } : p)),
});

const without = (c: Catalog, id: string): Catalog => ({
  ...c,
  products: c.products.filter((p) => p.id !== id),
});

const withLimits = (c: Catalog, limits: Partial<Catalog['settings']['limits']>): Catalog => ({
  ...c,
  settings: { ...c.settings, limits: { ...c.settings.limits, ...limits } },
});

describe('applyNewMenu: 豆と上限', () => {
  it('シナリオ: メニューが更新されたとき、売り切れになった豆とメニューにない豆は選択から外れる: 名前を知らせ、ほかは残す', () => {
    const next = without(withProduct(oldMenu(), A, { soldOut: true, name: '改名' }), B);
    const before = state({ [A]: line(100), [B]: line(100), [C]: line(100) });
    const r = applyNewMenu(before, oldMenu(), next);
    expect(r.state.selection).toEqual({ [C]: line(100) });
    expect(r.changes).toEqual([
      { type: 'soldOut', names: [nameOf(A)] },
      { type: 'missing', names: [nameOf(B)] },
    ]);
    expect(Object.keys(before.selection)).toHaveLength(3);
  });

  it('売り切れの豆を外した残りが上限に収まるなら、残りは外さない', () => {
    const next = withLimits(withProduct(oldMenu(), A, { soldOut: true }), { maxTotalGrams: 300 });
    const r = applyNewMenu(state({ [A]: line(200), [B]: line(300) }), oldMenu(), next);
    expect(r.state.selection).toEqual({ [B]: line(300) });
    expect(r.changes).toEqual([{ type: 'soldOut', names: [nameOf(A)] }]);
  });

  it.each([
    ['合計の上限', { maxTotalGrams: 300 }],
    ['種類数の上限', { maxTypes: 1 }],
    ['1種類の上限', { maxGramsPerItem: 200 }],
    ['最小の量', { minGrams: 200 }],
    ['刻み', { stepGrams: 100 }],
  ])('%s を超える量があれば、選んだ豆をすべて外す', (_, limits) => {
    // 250g と 150g
    const before = state({ [A]: line(250), [B]: line(150, '中挽き') });
    const next = { ...withLimits(oldMenu(), limits), orderChoices: [grind('豆のまま')] };
    const r = applyNewMenu(before, oldMenu(), next);
    expect(r.state.selection).toEqual({});
    expect(r.changes).toEqual([{ type: 'limits' }]);
  });

  it('上限ちょうどは残す', () => {
    const next = withLimits(oldMenu(), {
      maxTypes: 2,
      maxTotalGrams: 400,
      maxGramsPerItem: 250,
      minGrams: 150,
    });
    const before = state({ [A]: line(250), [B]: line(150) });
    const r = applyNewMenu(before, oldMenu(), next);
    expect(r.state.selection).toEqual(before.selection);
    expect(r.changes).toEqual([]);
  });

  it('残る選択は、validateOrder の種類数、量、合計の判定を必ず通る', () => {
    const before = state({ [A]: line(200), [B]: line(150), [C]: line(100) });
    let kept = 0;
    for (const maxTypes of [1, 2, 3])
      for (const maxTotalGrams of [200, 400, 450, 500])
        for (const minGrams of [50, 100, 150])
          for (const stepGrams of [50, 100])
            for (const maxGramsPerItem of [150, 200, 300]) {
              const limits = { maxTypes, maxTotalGrams, minGrams, stepGrams, maxGramsPerItem };
              for (const soldOut of [false, true]) {
                const next = withProduct(withLimits(oldMenu(), limits), A, { soldOut });
                const { selection } = applyNewMenu(before, oldMenu(), next).state;
                if (Object.keys(selection).length === 0) continue;
                kept++;
                const result = validateOrder(
                  {
                    requestId: '00000000-0000-4000-8000-000000000000',
                    systemVersion: '1.0.0',
                    catalogVersion: next.version,
                    name: '岡本',
                    delivery: '手渡し',
                    note: '',
                    lines: Object.entries(selection).map(([productId, l]) => ({ productId, ...l })),
                    favorites: [],
                    deviceId: '',
                  },
                  next,
                );
                expect(result.ok, JSON.stringify(limits)).toBe(true);
              }
            }
    expect(kept).toBeGreaterThan(0);
  });
});

describe('applyNewMenu: 選択肢、受け取り方法、絞り込み、並べ替え', () => {
  it('候補がなくなった選択肢は先頭に戻し、名前を重複なく知らせる', () => {
    const before = state({ [A]: line(100, '中挽き'), [B]: line(100, '中挽き') });
    const next = { ...oldMenu(), orderChoices: [grind('粗挽き', '豆のまま')] };
    const r = applyNewMenu(before, oldMenu(), next);
    expect(r.state.selection[A]?.choices).toEqual({ 挽き方: '粗挽き' });
    expect(r.state.selection[B]?.choices).toEqual({ 挽き方: '粗挽き' });
    expect(r.changes).toEqual([{ type: 'choices', names: ['挽き方'] }]);
  });

  it('増えた選択肢は先頭を入れて知らせず、消えた選択肢は外して知らせる', () => {
    const bag = { name: '袋', values: [{ id: 'o00000001', value: '紙', fee: 0 }] };
    const added = applyNewMenu(state({ [A]: line(100, '中挽き') }), oldMenu(), {
      ...oldMenu(),
      orderChoices: [...oldMenu().orderChoices, bag],
    });
    expect(added.state.selection[A]?.choices).toEqual({ 挽き方: '中挽き', 袋: '紙' });
    expect(added.changes).toEqual([]);

    const removed = applyNewMenu(state({ [A]: line(100) }), oldMenu(), {
      ...oldMenu(),
      orderChoices: [],
    });
    expect(removed.state.selection[A]?.choices).toEqual({});
    expect(removed.changes).toEqual([{ type: 'choices', names: ['挽き方'] }]);
  });

  it('受け取り方法がなくなったら先頭に戻して知らせる', () => {
    const next = {
      ...oldMenu(),
      deliveries: oldMenu().deliveries.filter((d) => d.name !== '郵送'),
    };
    const r = applyNewMenu(state({ [A]: line(100) }, { delivery: '郵送' }), oldMenu(), next);
    expect(r.state.delivery).toBe('手渡し');
    expect(r.changes).toEqual([{ type: 'delivery' }]);
  });

  it('なくなった絞り込みの候補だけを外し、知らせない', () => {
    const menu = withProduct(oldMenu(), A, {
      values: { ...oldMenu().products[0]!.values, タグ: ['ベリー'] },
    });
    const before = state(
      {},
      {
        filters: {
          decaf: true,
          'item:タグ': ['ベリー', 'チョコ'],
          'item:焙煎度': ['深め'],
          'item:ない': ['x'],
        },
      },
    );
    // B だけが チョコ で深めなので、B を除くと両方の候補がなくなる
    const next = { ...menu, products: menu.products.filter((p) => p.id === A) };
    const r = applyNewMenu(before, menu, next);
    expect(r.state.filters).toEqual({ 'item:タグ': ['ベリー'] });
    expect(r.changes).toEqual([]);
  });

  it('並べ替えは key と dir が同じ新しいメニューのものにする。なければ初期の並び', () => {
    const next: Catalog = {
      ...oldMenu(),
      sorts: [
        { label: '新着順', key: 'new', dir: 'desc' },
        { label: '浅い順', key: 'item:焙煎度', dir: 'asc' },
      ],
    };
    const sorted = (dir: 'asc' | 'desc') =>
      applyNewMenu(
        state({}, { sort: { label: '浅煎りから', key: 'item:焙煎度', dir } }),
        oldMenu(),
        next,
      ).state.sort;
    expect(sorted('asc')).toEqual(next.sorts[1]);
    expect(sorted('desc')).toEqual(next.sorts[0]);
  });
});
