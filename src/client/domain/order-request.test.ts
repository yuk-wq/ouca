// #34 注文の送る内容と、前と同じ注文かの判断のテスト
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Catalog, OrderRequest } from '../../shared/types';
import { buildOrderRequest, isSameOrder } from './order-request';

const mock = (): Catalog =>
  JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../../../mock/catalog.json'), 'utf8'),
  ) as Catalog;

const catalog = (favoritesEnabled = true): Catalog => {
  const c = mock();
  return {
    ...c,
    settings: { ...c.settings, favoritesEnabled },
    orderChoices: [{ name: '挽き方', values: [{ id: 'o00000001', value: '豆のまま', fee: 0 }] }],
  };
};

const input = (c: Catalog) => ({
  requestId: 'req',
  systemVersion: '1.0.0',
  catalog: c,
  name: '岡本',
  delivery: '手渡し',
  note: 'メモ',
  selection: { a: { grams: 100, choices: {} } },
  favorites: ['a', 'b'],
  deviceId: 'dev',
});

describe('buildOrderRequest', () => {
  it('シナリオ: 注文の送信にお気に入りと端末ID が自動で付く: ハートの豆 2件と端末ID、すべての選択肢を送る', () => {
    const c = catalog();
    expect(buildOrderRequest(input(c))).toEqual({
      requestId: 'req',
      systemVersion: '1.0.0',
      catalogVersion: c.version,
      name: '岡本',
      delivery: '手渡し',
      note: 'メモ',
      lines: [{ productId: 'a', grams: 100, choices: { 挽き方: '豆のまま' } }],
      favorites: ['a', 'b'],
      deviceId: 'dev',
    });
  });

  it('お気に入りを使わない設定なら、favorites は空', () => {
    expect(buildOrderRequest(input(catalog(false))).favorites).toEqual([]);
  });
});

describe('isSameOrder', () => {
  const base: OrderRequest = {
    requestId: '1',
    systemVersion: '1',
    catalogVersion: '1',
    name: '岡本',
    delivery: '手渡し',
    note: '',
    lines: [
      { productId: 'a', grams: 100, choices: { 挽き方: '中挽き', 袋: '紙' } },
      { productId: 'b', grams: 150, choices: {} },
    ],
    favorites: [],
    deviceId: 'x',
  };
  const [first, second] = base.lines as [OrderRequest['lines'][0], OrderRequest['lines'][0]];

  it('注文の内容でない値と、明細と選択肢の並びが違っても同じ', () => {
    expect(
      isSameOrder(base, {
        ...base,
        requestId: '2',
        systemVersion: '2',
        catalogVersion: '2',
        favorites: ['a'],
        deviceId: 'y',
        lines: [second, { ...first, choices: { 袋: '紙', 挽き方: '中挽き' } }],
      }),
    ).toBe(true);
  });

  it.each<[string, Partial<OrderRequest>]>([
    ['名前', { name: '岡' }],
    ['受け取り方法', { delivery: '郵送' }],
    ['備考', { note: 'a' }],
    ['明細の数', { lines: [first] }],
    ['豆', { lines: [first, { ...second, productId: 'c' }] }],
    ['量', { lines: [first, { ...second, grams: 200 }] }],
    ['候補', { lines: [{ ...first, choices: { 挽き方: '粗挽き', 袋: '紙' } }, second] }],
    ['選択肢の数', { lines: [{ ...first, choices: { 挽き方: '中挽き' } }, second] }],
  ])('%s が違えば別の注文', (_, change) => {
    expect(isSameOrder(base, { ...base, ...change })).toBe(false);
    expect(isSameOrder({ ...base, ...change }, base)).toBe(false);
  });
});
