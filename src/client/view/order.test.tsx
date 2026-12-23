// #34 注文の画面と送信。
// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppApiResponse } from '../../shared/app-api';
import type { OrderResult } from '../../shared/types';
import { createMemoryClientStorage } from '../state/storage';
import {
  SUCCESS,
  button,
  card,
  flush,
  dialog,
  goToOrder,
  makeCatalog,
  ok,
  orderKenya,
  pick,
  press,
  setup,
  submit,
  typeName,
  withSettings,
} from './testing/app-harness';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pending = () => {
  let resolve!: (value: AppApiResponse<OrderResult>) => void;
  const promise = new Promise<AppApiResponse<OrderResult>>((r) => (resolve = r));
  return { promise, resolve };
};
const nameField = () => screen.getByRole('textbox', { name: 'お名前' }) as HTMLInputElement;
const busy: OrderResult = { ok: false, code: 'BUSY', message: '混み合っています' };

describe('注文の画面', () => {
  it('シナリオ: 注文フォームの名前に前回の名前が入る', () => {
    const storage = createMemoryClientStorage();
    storage.setLastName('岡本');
    setup({ storage });
    pick('ケニア', 200);
    goToOrder();
    expect(nameField().value).toBe('岡本');
    expect(screen.getByRole('radio', { name: /手渡し/ })).toHaveProperty('checked', true);
  });

  it('明細を出し、変更でシートを開き、すべて外すとメニューに戻る', () => {
    setup();
    pick('ケニア', 200);
    goToOrder();
    const line = () => within(screen.getByRole('listitem', { name: 'ケニア' }));
    expect(line().getByText('200g')).toBeTruthy();
    expect(line().getByText('¥1,000')).toBeTruthy();
    fireEvent.click(line().getByRole('button', { name: '変更' }));
    fireEvent.click(dialog().getByRole('radio', { name: '300g' }));
    fireEvent.click(dialog().getByRole('button', { name: '閉じる' }));
    expect(line().getByText('300g')).toBeTruthy();
    fireEvent.click(line().getByRole('button', { name: '外す' }));
    expect(card('ケニア').getByRole('button', { name: '量を選ぶ' })).toBeTruthy();
  });

  it('シナリオ: 注文の送信にお気に入りと端末ID が自動で付く', async () => {
    const storage = createMemoryClientStorage();
    storage.setFavorites(['kenya', 'brazil']);
    const { orders } = setup({ storage });
    orderKenya();
    await flush();
    expect(orders[0]!.favorites).toEqual(['kenya', 'brazil']);
    expect(orders[0]!.deviceId).toMatch(/^[0-9a-f-]{36}$/);
    expect(storage.getDeviceId()).toBe(orders[0]!.deviceId);
    expect(document.body.textContent).not.toContain('お気に入り');
  });

  it('端末ID は、保存してある値を送る', async () => {
    const storage = createMemoryClientStorage();
    storage.setDeviceId('0a1b2c3d-0000-4000-8000-000000000001');
    const { orders } = setup({ storage });
    orderKenya();
    await flush();
    expect(orders[0]!.deviceId).toBe('0a1b2c3d-0000-4000-8000-000000000001');
    expect(storage.getDeviceId()).toBe('0a1b2c3d-0000-4000-8000-000000000001');
  });

  it('お気に入りを使わない設定なら、お気に入りは空で送る', async () => {
    const storage = createMemoryClientStorage();
    storage.setFavorites(['kenya']);
    const catalog = withSettings(makeCatalog(), { favoritesEnabled: false });
    const { orders } = setup({ storage, catalog });
    orderKenya();
    await flush();
    expect(orders[0]!.favorites).toEqual([]);
  });

  it('検証の誤りは送らずに文言を出し、名前が空なら名前の欄に移る', () => {
    const { orders } = setup();
    orderKenya('　');
    expect(orders.length).toBe(0);
    expect(screen.getByRole('alert').textContent).toContain('お名前が入力されていません');
    expect(document.activeElement).toBe(nameField());
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: '閉じる' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('送信', () => {
  it('シナリオ: 送信中は注文ボタンを押せない', async () => {
    const wait = pending();
    setup({ placeOrder: () => wait.promise });
    orderKenya();
    await flush();
    const sending = button('注文を送っています');
    expect(sending).toHaveProperty('disabled', true);
    expect(nameField().closest('fieldset')!.disabled).toBe(true);
    await act(async () => wait.resolve(ok(busy)));
    await flush();
    expect(button('この内容で注文する')).toHaveProperty('disabled', false);
    expect(nameField().closest('fieldset')!.disabled).toBe(false);
  });

  it('続けて2回押しても、注文は1回だけ送る', async () => {
    const { orders } = setup({ placeOrder: () => pending().promise });
    pick('ケニア', 200);
    goToOrder();
    typeName('岡本');
    const send = button('この内容で注文する');
    act(() => {
      send.click();
      send.click();
    });
    await flush();
    expect(orders.length).toBe(1);
  });

  it('シナリオ: 注文が成功すると、受付番号つきの完了が出る', async () => {
    const storage = createMemoryClientStorage();
    setup({ storage });
    orderKenya();
    await flush();
    expect(screen.getByText(/261121-03/)).toBeTruthy();
    expect(screen.getByText('内容を確認したら、LINEで連絡します。')).toBeTruthy();
    expect(screen.getByText('合計金額 ¥1,000')).toBeTruthy();
    expect(screen.getByText('合計の量 200g')).toBeTruthy();
    expect(storage.getLastName()).toBe('岡本');
    press('メニューに戻る');
    expect(card('ケニア').getByRole('button', { name: '量を選ぶ' })).toBeTruthy();
  });

  it('受け取れなかった注文は同じ requestId で送り直し、内容を変えると新しくする', async () => {
    const { orders } = setup({ placeOrder: () => Promise.reject(new Error('offline')) });
    orderKenya();
    await flush();
    submit();
    await flush();
    typeName('岡本太郎');
    submit();
    await flush();
    typeName('岡本');
    submit();
    await flush();
    const ids = orders.map((o) => o.requestId);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
    expect(ids[3]).toBe(ids[0]);
  });

  it('成功した後に同じ内容で注文すると、新しい requestId で送る', async () => {
    const { orders } = setup();
    orderKenya();
    await flush();
    press('メニューに戻る');
    orderKenya();
    await flush();
    expect(orders.length).toBe(2);
    expect(orders[1]!.lines).toEqual(orders[0]!.lines);
    expect(orders[1]!.requestId).not.toBe(orders[0]!.requestId);
  });

  it('30秒で時間切れになる', async () => {
    vi.useFakeTimers();
    setup({ placeOrder: () => pending().promise });
    orderKenya();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(29_999);
    });
    expect(screen.queryByRole('alert')).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(screen.getByRole('alert').textContent).toContain('注文が届いたか確認できませんでした');
    expect(button('この内容で注文する')).toHaveProperty('disabled', false);
  });

  it('画面が消えた後に結果が返っても、エラーにしない', async () => {
    const wait = pending();
    const errors = vi.spyOn(console, 'error');
    const { unmount } = setup({ placeOrder: () => wait.promise });
    orderKenya();
    await flush();
    unmount();
    await act(async () => wait.resolve(ok(SUCCESS)));
    await flush();
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});
