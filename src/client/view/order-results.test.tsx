// #34 注文の結果ごとの表示と、メニューの差し替え。
// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, within } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppApiResponse } from '../../shared/app-api';
import type { Catalog, OrderResult } from '../../shared/types';
import {
  button,
  card,
  flush,
  makeCatalog,
  ok,
  orderKenya,
  pick,
  press,
  setup,
  submit,
  typeName,
  withSettings,
  type SetupOptions,
} from './testing/app-harness';

afterEach(() => {
  cleanup();
});

const alertText = () => screen.getByRole('alert').textContent ?? '';
const result = (data: OrderResult) => () => Promise.resolve(ok(data));

const newMenu = (change: (c: Catalog) => Catalog = (c) => c): Catalog =>
  change({ ...makeCatalog(), version: 'next' });
const soldOut = (catalog: Catalog, id: string): Catalog => ({
  ...catalog,
  products: catalog.products.map((p) => (p.id === id ? { ...p, soldOut: true } : p)),
});
const changed = (catalog: Catalog): OrderResult => ({
  ok: false,
  code: 'CHANGED',
  message: 'メニューが更新されました。内容を確認して、もう一度注文してください。',
  catalog,
});
const closedCatalog = () =>
  withSettings(newMenu(), {
    accepting: false,
    notice: '来週再開します',
    closedMessage: '受付はお休みです',
  });

async function send(options: SetupOptions) {
  const view = setup(options);
  orderKenya();
  await flush();
  return view;
}

describe('結果ごとの表示', () => {
  const cases: [string, SetupOptions, () => void][] = [
    [
      'CLOSED',
      {
        placeOrder: result({ ok: false, code: 'CLOSED', message: '停止中' }),
        getCatalog: () => Promise.resolve(ok(closedCatalog())),
      },
      () => {
        expect(screen.getByText('受付はお休みです')).toBeTruthy();
        expect(screen.getByText('来週再開します')).toBeTruthy();
        expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('COFFEE MENU');
        expect(screen.queryByRole('article')).toBeNull();
        expect(screen.queryByRole('region', { name: '合計' })).toBeNull();
        expect(screen.queryByRole('textbox')).toBeNull();
      },
    ],
    [
      'SOLD_OUT',
      {
        placeOrder: result({
          ok: false,
          code: 'SOLD_OUT',
          message: '売り切れの豆があります。',
          productIds: ['kenya'],
        }),
      },
      () => {
        expect(alertText()).toContain('売り切れの豆があります。');
        expect(alertText()).toContain('ケニア');
        expect(screen.getByRole('listitem', { name: 'ケニア' })).toBeTruthy();
      },
    ],
    [
      'LIMIT',
      { placeOrder: result({ ok: false, code: 'LIMIT', message: '合計は450gまでです。' }) },
      () => expect(alertText()).toContain('合計は450gまでです。'),
    ],
    [
      'INVALID',
      { placeOrder: result({ ok: false, code: 'INVALID', message: '読み取れませんでした。' }) },
      () => expect(alertText()).toContain('読み取れませんでした。'),
    ],
    [
      'BUSY',
      {
        placeOrder: result({ ok: false, code: 'BUSY', message: '少し待ってから注文してください' }),
      },
      () => expect(alertText()).toContain('少し待ってから注文してください'),
    ],
    [
      'CHANGED',
      { placeOrder: result(changed(newMenu())) },
      () => expect(alertText()).toContain('メニューが更新されました'),
    ],
    [
      'OUTDATED',
      { placeOrder: result({ ok: false, code: 'OUTDATED', message: '画面が古くなっています。' }) },
      () => {
        expect(alertText()).toContain('画面が古くなっています。');
        expect(button('ページを開き直す')).toBeTruthy();
      },
    ],
  ];

  it.each(cases)(
    'シナリオアウトライン: 注文が失敗したときは code ごとの表示になる: %s',
    async (_code, options, check) => {
      await send(options);
      check();
    },
  );

  const rejected = (code: 'FAILED' | 'BAD_REQUEST') => () =>
    Promise.resolve<AppApiResponse<OrderResult>>({
      ok: false,
      systemVersion: null,
      code,
      detail: 'x',
    });

  it.each([
    ['通信の失敗', () => Promise.reject(new Error('offline')), '届いたか確認できませんでした'],
    ['FAILED', rejected('FAILED'), '届いたか確認できませんでした'],
    ['ほかの拒否', rejected('BAD_REQUEST'), '注文を送れませんでした'],
  ] as const)('%s', async (_label, placeOrder, text) => {
    await send({ placeOrder });
    expect(alertText()).toContain(text);
    expect(screen.getByRole('listitem', { name: 'ケニア' })).toBeTruthy();
  });

  it('OUTDATED のボタンでページを読み込み直す', async () => {
    const reload = vi.fn();
    await send({
      reload,
      placeOrder: result({ ok: false, code: 'OUTDATED', message: '古くなっています' }),
    });
    press('ページを開き直す');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('次に注文を送ると、前の結果の文言は消える', async () => {
    let count = 0;
    await send({
      placeOrder: () =>
        count++ === 0
          ? Promise.resolve(ok<OrderResult>({ ok: false, code: 'BUSY', message: '混んでいます' }))
          : new Promise(() => {}),
    });
    submit();
    await flush();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('メニューの差し替え', () => {
  it('シナリオ: メニューが更新されたときは、新しいメニューに差し替わる', async () => {
    const next = newMenu((c) => ({
      ...c,
      products: c.products.map((p) => (p.id === 'kenya' ? { ...p, price100g: 700 } : p)),
    }));
    await send({ placeOrder: result(changed(next)) });
    expect(
      within(screen.getByRole('listitem', { name: 'ケニア' })).getByText('¥1,400'),
    ).toBeTruthy();
    expect(alertText()).toContain('メニューが更新されました');
  });

  it('シナリオ: メニューが更新されたとき、売り切れになった豆とメニューにない豆は選択から外れる', async () => {
    const next = newMenu((c) => {
      const s = soldOut(c, 'kenya');
      return { ...s, products: s.products.filter((p) => p.id !== 'brazil') };
    });
    setup({ placeOrder: result(changed(next)) });
    pick('ブラジル', 100);
    pick('コロンビア', 100);
    orderKenya();
    await flush();
    expect(screen.queryByRole('listitem', { name: 'ケニア' })).toBeNull();
    expect(screen.queryByRole('listitem', { name: 'ブラジル' })).toBeNull();
    expect(screen.getByRole('listitem', { name: 'コロンビア' })).toBeTruthy();
    expect(alertText()).toContain('売り切れになったため外しました: ケニア');
    expect(alertText()).toContain('メニューからなくなったため外しました: ブラジル');
  });

  it('上限が下がって選んだ量が選べないときは、すべて外してメニューの画面で知らせる', async () => {
    const next = newMenu((c) =>
      withSettings(c, { limits: { ...c.settings.limits, maxTotalGrams: 150 } }),
    );
    await send({ placeOrder: result(changed(next)) });
    expect(card('ケニア').getByRole('button', { name: '量を選ぶ' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'お名前' })).toBeNull();
    expect(alertText()).toContain('合計150gまで');
    expect(alertText()).toContain('選んだ豆をすべて外しました');
  });

  it.each(['LIMIT', 'SOLD_OUT', 'INVALID'] as const)(
    '%s で取り直したメニューのバージョンが違えば、差し替えて知らせる',
    async (code) => {
      const { fetched } = await send({
        placeOrder: result({ ok: false, code, message: 'サーバーの文言' }),
        getCatalog: () => Promise.resolve(ok(newMenu((c) => soldOut(c, 'kenya')))),
      });
      expect(fetched()).toBe(1);
      expect(card('ケニア').getByText('売り切れ')).toBeTruthy();
      expect(alertText()).toContain('売り切れになったため外しました: ケニア');
    },
  );

  it.each([
    ['取り直せない', () => Promise.reject(new Error('offline'))],
    ['同じバージョン', () => Promise.resolve(ok(makeCatalog()))],
  ] as const)('LIMIT でメニューが%sときは、文言を出して選択を残す', async (_label, getCatalog) => {
    await send({
      placeOrder: result({ ok: false, code: 'LIMIT', message: '上限を超えています' }),
      getCatalog,
    });
    expect(alertText()).toContain('上限を超えています');
    expect(screen.getByRole('listitem', { name: 'ケニア' })).toBeTruthy();
  });

  it('取り直したメニューが違っても、選択が変わらなければ、サーバーの文言を出す', async () => {
    await send({
      placeOrder: result({ ok: false, code: 'INVALID', message: 'サーバーの文言' }),
      getCatalog: () => Promise.resolve(ok(newMenu())),
    });
    expect(alertText()).toContain('サーバーの文言');
    expect(screen.getByRole('listitem', { name: 'ケニア' })).toBeTruthy();
  });

  it('CLOSED でメニューを取り直せなくても、受付停止の画面を出す', async () => {
    await send({
      placeOrder: result({ ok: false, code: 'CLOSED', message: '停止中' }),
      getCatalog: () => Promise.reject(new Error('offline')),
    });
    expect(screen.queryByRole('article')).toBeNull();
    expect(screen.getByText(/受付を停止しています/)).toBeTruthy();
  });

  it('差し替えた後に送ると、新しいメニューのバージョンで送る', async () => {
    let count = 0;
    const view = await send({
      placeOrder: () =>
        Promise.resolve(
          ok<OrderResult>(
            count++ === 0 ? changed(newMenu()) : { ok: false, code: 'BUSY', message: 'x' },
          ),
        ),
    });
    typeName('岡本');
    fireEvent.click(button('この内容で注文する'));
    await flush();
    expect(view.orders[1]!.catalogVersion).toBe('next');
  });
});
