// T4-11（#162）。注文の操作（listOrders、setOrderStatus）。モジュールの admin(ctx, request) を、テストダブルの GAS とスプレッドシートの上で動かす。ダミーデータだけを使う。
// テストダブルの違い得る点: DB の受付日時を、テストダブルは書いた文字のまま表示の文字にする（本物のシートが日時の値に変えると表示の文字が ISO でなくなり、Date.parse が NaN になり得る。未確認）。
// 本物の確認は U-4（#73）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Gas } from '../../../test/fakes/gas';
import { columnOfHeader } from '../../../test/helpers/publish-book';
import { ctxOf, emptySpreadsheet } from '../../../test/helpers/sheet-book';
import type { ModuleContext } from '../../loader/contract';
import { MODULE_OPS } from '../../shared/admin-api';
import { TABS } from '../sheets/schema';
import * as mod from '../module';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const V = '1.0.0';
/** 2026-12-20（日曜）12:00 日本時間 */
const NOW = new Date('2026-12-20T03:00:00Z');
const fixedNow = () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
};

type Call = ReturnType<typeof mod.admin>;
const call = (op: string, args: unknown, ctx: ModuleContext = ctxOf(V)): Call =>
  mod.admin(ctx, { op, systemVersion: V, args });
const NO_FILTER = { from: null, to: null, status: null };

const headersOf = (tab: string): string[] =>
  TABS.find((t) => t.name === tab)!.columns.map((c) => c.header);
const rowOf = (tab: string, values: Record<string, unknown>): unknown[] => {
  const headers = headersOf(tab);
  for (const k of Object.keys(values))
    if (!headers.includes(k)) throw new Error(`${tab}に見出し『${k}』がない`);
  return headers.map((h) => values[h] ?? '');
};
const order = (orderNo: string, receivedAt: string, extra: Record<string, unknown> = {}) => ({
  状態: '新規',
  受付番号: orderNo,
  受付日時: receivedAt,
  名前: 'テスト太郎',
  受け取り方法: '手渡し',
  豆代: 1000,
  送料: 0,
  合計: 1000,
  合計g: 200,
  明細: 'ケニア 200g',
  リクエストID: 'req-secret',
  端末ID: 'dev-secret',
  'お気に入りの豆の ID': 'b7k2m9q4x',
  ...extra,
});
const line = (orderNo: string, extra: Record<string, unknown> = {}) => ({
  受付番号: orderNo,
  受付日時: '2026-12-19T10:00:00+09:00',
  名前: 'テスト太郎',
  豆ID: 'b7k2m9q4x',
  豆名: 'ケニア',
  カテゴリ: 'STANDARD',
  量g: 100,
  '100g価格': 650,
  選択肢の料金: 50,
  小計: 700,
  項目の値: '{}',
  選択肢: '{"挽き方":"中挽き"}',
  ...extra,
});

/** DB と注文明細のタブがあるテストダブルのスプレッドシート。記録は空にして返す */
function book(orders: Record<string, unknown>[] = [], lines: Record<string, unknown>[] = []): Gas {
  const gas = emptySpreadsheet();
  gas.addTab('DB', [headersOf('DB'), ...orders.map((r) => rowOf('DB', r))]);
  gas.addTab('注文明細', [headersOf('注文明細'), ...lines.map((r) => rowOf('注文明細', r))]);
  gas.resetRecords();
  return gas;
}

const ok = <T>(res: Call): T => {
  if (!res.ok) throw new Error(`拒否された: ${res.code} ${res.detail}`);
  return res.data as T;
};
type Listed = {
  orders: { orderNo: string; status: string; lines: unknown[] }[];
  truncated: boolean;
};
const list = (args: unknown = NO_FILTER): Listed => ok<Listed>(call('listOrders', args));
const statusOf = (gas: Gas, row: number) =>
  gas.tab('DB')!.display(row, columnOfHeader(gas, 'DB', '状態'));
/** DB の全セルの表示の文字（状態の列を除く） */
const dbExceptStatus = (gas: Gas): string[][] => {
  const tab = gas.tab('DB')!;
  const status = columnOfHeader(gas, 'DB', '状態');
  const n = headersOf('DB').length;
  const rows: string[][] = [];
  for (let r = 1; r <= tab.lastRow(); r++) {
    rows.push(tab.displayRow(r, n).filter((_, i) => i + 1 !== status));
  }
  return rows;
};

describe('注文の一覧と状態の操作は、モジュールの adminOps にあり、admin から呼べる', () => {
  it('adminOps に listOrders と setOrderStatus があり、どちらも操作の一覧 MODULE_OPS にある', () => {
    for (const op of ['listOrders', 'setOrderStatus']) {
      expect(mod.adminOps).toContain(op);
      expect(MODULE_OPS as readonly string[]).toContain(op);
    }
  });

  it('返り値は成功も拒否も JSON にできる', () => {
    fixedNow();
    book([order('261219-01', '2026-12-19T10:00:00+09:00')]);
    const results = [
      call('listOrders', NO_FILTER),
      call('setOrderStatus', { orderNo: '261219-01', status: '完了' }),
      call('setOrderStatus', { orderNo: 'なし', status: '完了' }),
    ];
    for (const r of results) expect(JSON.parse(JSON.stringify(r))).toEqual(r);
  });
});

describe('シナリオ: 注文の状態を、受付番号で探して変える', () => {
  const three = () =>
    book([
      order('261219-02', '2026-12-19T11:00:00+09:00'),
      order('261219-03', '2026-12-19T12:00:00+09:00'),
      order('261219-01', '2026-12-19T10:00:00+09:00'),
    ]);

  it('行の順が入れ替わった3件のうち、指定した受付番号の行の状態だけが変わり、変えた後の値を返す', () => {
    const gas = three();
    const res = call('setOrderStatus', { orderNo: '261219-01', status: '完了' });
    expect(res).toEqual({ ok: true, data: { orderNo: '261219-01', status: '完了' } });
    expect([2, 3, 4].map((r) => statusOf(gas, r))).toEqual(['新規', '新規', '完了']);
  });

  it('状態以外の列を書かない', () => {
    const gas = three();
    const before = dbExceptStatus(gas);
    ok(call('setOrderStatus', { orderNo: '261219-03', status: 'キャンセル' }));
    expect(dbExceptStatus(gas)).toEqual(before);
  });

  it('ロックの中で書く。ロックを取り、書いた後に外す', () => {
    const gas = three();
    ok(call('setOrderStatus', { orderNo: '261219-02', status: '完了' }));
    expect(gas.lockCalls).toEqual(['tryLock:10000', 'releaseLock']);
  });

  it('受付番号が空の行があっても、空の受付番号の指定は何も書かずに BAD_REQUEST', () => {
    const gas = book([
      order('', '2026-12-19T10:00:00+09:00'),
      order('261219-01', '2026-12-19T11:00:00+09:00'),
    ]);
    expect(call('setOrderStatus', { orderNo: '', status: '完了' })).toMatchObject({
      ok: false,
      code: 'BAD_REQUEST',
    });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('書いた後に flush してから、ロックを外す', () => {
    const gas = three();
    ok(call('setOrderStatus', { orderNo: '261219-02', status: '完了' }));
    const ev = gas.events;
    const lockAt = ev.indexOf('lock:tryLock');
    const flushAt = ev.indexOf('flush');
    const releaseAt = ev.indexOf('lock:releaseLock');
    const writeAt = ev.map((e, i) => (e.startsWith('sheet:DB:set') ? i : -1)).filter((i) => i >= 0);
    expect(writeAt.length).toBeGreaterThan(0);
    expect(writeAt.every((i) => i > lockAt && i < flushAt)).toBe(true);
    expect(flushAt).toBeLessThan(releaseAt);
  });

  it('同じ受付番号の行が重なっていれば、すべて変える', () => {
    const gas = book([
      order('261219-01', '2026-12-19T10:00:00+09:00'),
      order('261219-01', '2026-12-19T10:00:00+09:00'),
    ]);
    ok(call('setOrderStatus', { orderNo: '261219-01', status: '完了' }));
    expect([2, 3].map((r) => statusOf(gas, r))).toEqual(['完了', '完了']);
  });

  it('受付番号が見つからなければ、何も書かずに BAD_REQUEST', () => {
    const gas = three();
    const before = dbExceptStatus(gas);
    expect(call('setOrderStatus', { orderNo: '261219-99', status: '完了' })).toMatchObject({
      ok: false,
      code: 'BAD_REQUEST',
    });
    expect(gas.sheetWrites).toEqual([]);
    expect(dbExceptStatus(gas)).toEqual(before);
  });

  it('ロックが取れなければ、何も書かずに BUSY', () => {
    const gas = three();
    gas.config.lockAcquired = false;
    expect(call('setOrderStatus', { orderNo: '261219-01', status: '完了' })).toMatchObject({
      ok: false,
      code: 'BUSY',
    });
    expect(gas.sheetWrites).toEqual([]);
    expect([2, 3, 4].map((r) => statusOf(gas, r))).toEqual(['新規', '新規', '新規']);
  });

  it('状態が3つの値以外なら、何も書かずに BAD_REQUEST', () => {
    const gas = three();
    expect(call('setOrderStatus', { orderNo: '261219-01', status: '削除' })).toMatchObject({
      ok: false,
      code: 'BAD_REQUEST',
    });
    expect(call('setOrderStatus', { orderNo: 5, status: '完了' })).toMatchObject({
      ok: false,
      code: 'BAD_REQUEST',
    });
    expect(gas.sheetWrites).toEqual([]);
  });
});

describe('シナリオ: 注文の一覧は、直近8週間の新しい順に100件までを返す', () => {
  const many = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      order(
        `261219-${String(i).padStart(3, '0')}`,
        `2026-12-19T${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}:00+09:00`,
      ),
    );

  it('直近8週間の注文が101件あれば、新しい順に100件を返し、truncated が true', () => {
    fixedNow();
    book(many(101));
    const res = list();
    expect(res.orders).toHaveLength(100);
    expect(res.truncated).toBe(true);
    expect(res.orders[0]!.orderNo).toBe('261219-100');
  });

  it('100件ちょうどなら truncated は false', () => {
    fixedNow();
    book(many(100));
    expect(list().truncated).toBe(false);
  });

  it('status で絞り込める', () => {
    fixedNow();
    book([
      order('261219-01', '2026-12-19T10:00:00+09:00'),
      order('261219-02', '2026-12-19T11:00:00+09:00', { 状態: '完了' }),
    ]);
    expect(list({ ...NO_FILTER, status: '完了' }).orders.map((o) => o.orderNo)).toEqual([
      '261219-02',
    ]);
  });

  it('listOrders はロックを取らず、何も書かない', () => {
    fixedNow();
    const gas = book([order('261219-01', '2026-12-19T10:00:00+09:00')]);
    list();
    expect(gas.lockCalls).toEqual([]);
    expect(gas.sheetWrites).toEqual([]);
  });
});

describe('シナリオ: 期間を指定すると、それより前の注文も返る', () => {
  it('9週間前の注文は、期間を指定しなければ返らず、指定すると返る', () => {
    fixedNow();
    book([order('261015-01', '2026-10-15T10:00:00+09:00')]);
    expect(list().orders).toEqual([]);
    expect(
      list({ from: '2026-10-01', to: '2026-10-31', status: null }).orders.map((o) => o.orderNo),
    ).toEqual(['261015-01']);
  });

  it('from だけが null、to だけが null の期間も受け付ける', () => {
    fixedNow();
    book([order('261015-01', '2026-10-15T10:00:00+09:00')]);
    expect(list({ from: null, to: '2026-10-15', status: null }).orders).toHaveLength(1);
    expect(list({ from: '2026-10-15', to: null, status: null }).orders).toHaveLength(1);
    expect(list({ from: null, to: '2026-10-14', status: null }).orders).toHaveLength(0);
  });
});

describe('シナリオ: 注文が0件でも一覧が返る', () => {
  it('DB タブに見出しの行だけなら、orders が空で truncated が false', () => {
    fixedNow();
    book();
    expect(list()).toEqual({
      orders: [],
      truncated: false,
      matchedCount: 0,
      unconfirmedPaymentCount: null,
    });
  });
});

describe('シナリオ: 注文の一覧の明細に、選んだ候補と選択肢の料金が入る', () => {
  it('挽き方 中挽き（料金 50円）を選んだ注文の明細に、choices と choicesFee が入り、端末ID などは返らない', () => {
    fixedNow();
    book([order('261219-01', '2026-12-19T10:00:00+09:00')], [line('261219-01')]);
    const res = list();
    expect(res.orders[0]!.lines).toEqual([
      {
        productName: 'ケニア',
        grams: 100,
        price100g: 650,
        lineTotal: 700,
        choices: { 挽き方: '中挽き' },
        choicesFee: 50,
      },
    ]);
    const json = JSON.stringify(res);
    expect(json).not.toMatch(/req-secret|dev-secret|b7k2m9q4x/);
    expect(Object.keys(res.orders[0]!)).not.toEqual(
      expect.arrayContaining(['requestId', 'deviceId', 'favoriteIds']),
    );
  });

  it('選択肢の列を足す前の過去の注文は、choices が {}、choicesFee が 0', () => {
    fixedNow();
    book(
      [order('261219-01', '2026-12-19T10:00:00+09:00')],
      [line('261219-01', { 選択肢の料金: '', 選択肢: '' })],
    );
    expect(list().orders[0]!.lines[0]).toMatchObject({ choices: {}, choicesFee: 0 });
  });
});

describe('listOrders の引数の誤りは、何も読まずに BAD_REQUEST で返す', () => {
  it.each([
    ['from が日付の形でない', { from: '2026-2-1', to: null, status: null }],
    ['to が実在しない日付', { from: null, to: '2026-02-30', status: null }],
    ['from が数', { from: 20260201, to: null, status: null }],
    ['status が3つの値以外', { from: null, to: null, status: '削除' }],
    ['status が undefined', { from: null, to: null }],
    ['引数が null', null],
  ])('%s', (_label, args) => {
    fixedNow();
    const gas = book([order('261219-01', '2026-12-19T10:00:00+09:00')]);
    expect(call('listOrders', args)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(gas.rangeReads).toEqual([]);
    expect(gas.sheetWrites).toEqual([]);
  });

  it('from が to より後の日付なら、誤りにせず、空の一覧と truncated false を返す', () => {
    fixedNow();
    book([order('261219-01', '2026-12-19T10:00:00+09:00')]);
    expect(list({ from: '2026-12-19', to: '2026-12-01', status: null })).toEqual({
      orders: [],
      truncated: false,
      matchedCount: 0,
      unconfirmedPaymentCount: null,
    });
  });
});
