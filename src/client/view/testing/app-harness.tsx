// 画面の部品のテストで共通に使う、テスト用のメニューと操作（#34）。テストのファイルではない。
import { act, fireEvent, render, screen, within } from '@testing-library/preact';
import type { AppApiResponse } from '../../../shared/app-api';
import type { Catalog, CatalogProduct, OrderRequest, OrderResult } from '../../../shared/types';
import catalogJson from '../../../../mock/catalog.json';
import type { AppApiClient } from '../../api/types';
import { createMemoryClientStorage, type ClientStorage } from '../../state/storage';
import { AppRoot, type AppRootProps } from '../AppRoot';

const base = catalogJson as Catalog;

export function product(id: string, name: string, over: Partial<CatalogProduct> = {}) {
  return { ...base.products[0]!, id, name, isNew: false, soldOut: false, ...over };
}

/** ケニア、コロンビアは STANDARD（500円）、ブラジル、グアテマラは SPECIAL（600円）。 */
export function makeCatalog(over: Partial<Catalog> = {}): Catalog {
  return {
    ...base,
    products: [
      product('kenya', 'ケニア', { values: { ...base.products[0]!.values, 焙煎度: 6 } }),
      product('brazil', 'ブラジル', {
        category: 'SPECIAL',
        price100g: 600,
        values: { ...base.products[0]!.values, 焙煎度: 2 },
      }),
      product('colombia', 'コロンビア', { values: { ...base.products[0]!.values, 焙煎度: 4 } }),
      product('guatemala', 'グアテマラ', {
        category: 'SPECIAL',
        price100g: 600,
        values: { ...base.products[0]!.values, 焙煎度: 1 },
      }),
    ],
    ...over,
  };
}

export function withSettings(catalog: Catalog, over: Partial<Catalog['settings']>): Catalog {
  return { ...catalog, settings: { ...catalog.settings, ...over } };
}

export const ok = <T,>(data: T): AppApiResponse<T> => ({ ok: true, systemVersion: '1.3.0', data });

export const SUCCESS: OrderResult = {
  ok: true,
  orderNo: '261121-03',
  subtotal: 1000,
  shipping: 0,
  total: 1000,
  grams: 200,
};

export type FakeApiOptions = {
  placeOrder?: (order: OrderRequest) => Promise<AppApiResponse<OrderResult>>;
  getCatalog?: () => Promise<AppApiResponse<Catalog>>;
};

export function fakeApi(catalog: Catalog, options: FakeApiOptions = {}) {
  const orders: OrderRequest[] = [];
  let fetched = 0;
  const api: AppApiClient = {
    getCatalog() {
      fetched += 1;
      return options.getCatalog ? options.getCatalog() : Promise.resolve(ok(catalog));
    },
    placeOrder(order) {
      orders.push(order);
      return options.placeOrder ? options.placeOrder(order) : Promise.resolve(ok(SUCCESS));
    },
  };
  return { api, orders, fetched: () => fetched };
}

export type SetupOptions = FakeApiOptions &
  Partial<Pick<AppRootProps, 'storage' | 'backNavigation' | 'reload'>> & { catalog?: Catalog };

export function setup(options: SetupOptions = {}) {
  const catalog = options.catalog ?? makeCatalog();
  const storage: ClientStorage = options.storage ?? createMemoryClientStorage();
  const fake = fakeApi(catalog, options);
  const view = render(
    <AppRoot
      catalog={catalog}
      systemVersion="1.3.0"
      api={fake.api}
      storage={storage}
      backNavigation={options.backNavigation}
      reload={options.reload}
    />,
  );
  return { ...view, ...fake, catalog, storage };
}

export const button = (name: string | RegExp) => screen.getByRole('button', { name });
export const press = (name: string | RegExp) => fireEvent.click(button(name));
export const card = (name: string) => within(screen.getByRole('article', { name }));
export const dialog = () => within(screen.getByRole('dialog'));
export const totalBar = () => screen.getByRole('region', { name: '合計' });

/** 送信の非同期の処理が終わるまで待つ。 */
export const flush = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

/** 豆のシートを開く。 */
export function openSheet(name: string) {
  fireEvent.click(card(name).getByRole('button', { name: /量を選ぶ|を選択中|詳しく見る/ }));
}

export function closeSheet() {
  fireEvent.click(dialog().getByRole('button', { name: '閉じる' }));
}

/** メニューの画面で、豆の量を選んでシートを閉じる。 */
export function pick(name: string, grams: number) {
  openSheet(name);
  fireEvent.click(dialog().getByRole('radio', { name: `${grams}g` }));
  closeSheet();
}

export function goToOrder() {
  press('注文へ進む');
}

export function typeName(value: string) {
  fireEvent.input(screen.getByRole('textbox', { name: 'お名前' }), { target: { value } });
}

export function submit() {
  press('この内容で注文する');
}

/** ケニア 200g を選び、名前を入れて注文する。 */
export function orderKenya(name = '岡本') {
  pick('ケニア', 200);
  goToOrder();
  typeName(name);
  submit();
}

export function chooseRadio(name: string | RegExp) {
  fireEvent.click(screen.getByRole('radio', { name }));
}
