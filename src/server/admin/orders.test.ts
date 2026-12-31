// T4-11（#162）。注文の一覧の期間、絞り込み、並び、切り捨て、明細の組み立ての純粋関数のテスト。時刻は引数で渡す。ダミーデータだけを使う。
// 行は、タブの見出しの文字をキーにした表示の文字（readTable の rows と同じ形）。
import { describe, expect, it } from 'vitest';
import type { OrderStatus } from '../../shared/types';
import { buildOrderList, periodOf } from './orders';

/** 2026-12-20（日曜）12:00 日本時間 */
const NOW = new Date('2026-12-20T03:00:00Z');
const jst = (iso: string) => Date.parse(`${iso}+09:00`);

type Row = Record<string, string>;
const dbRow = (orderNo: string, receivedAt: string, extra: Row = {}): Row => ({
  状態: '新規',
  受付番号: orderNo,
  受付日時: receivedAt,
  名前: 'テスト太郎',
  受け取り方法: '手渡し',
  豆代: '1000',
  送料: '0',
  合計: '1000',
  合計g: '200',
  明細: 'ケニア 200g',
  お気に入り: '',
  備考: '',
  リクエストID: 'req-1',
  端末ID: 'dev-1',
  'お気に入りの豆の ID': 'b7k2m9q4x',
  ...extra,
});
const lineRow = (orderNo: string, extra: Row = {}): Row => ({
  受付番号: orderNo,
  受付日時: '2026-12-19T10:00:00+09:00',
  名前: 'テスト太郎',
  豆ID: 'b7k2m9q4x',
  豆名: 'ケニア',
  カテゴリ: 'STANDARD',
  量g: '100',
  '100g価格': '650',
  選択肢の料金: '50',
  小計: '700',
  項目の値: '{}',
  選択肢: '{"挽き方":"中挽き"}',
  ...extra,
});
const all = { from: null, to: null, status: null };
const build = (
  orders: Row[],
  lines: Row[] = [],
  args: { from: string | null; to: string | null; status: OrderStatus | null } = all,
  now: Date = NOW,
) => buildOrderList({ orders, lines, ...args, now });
/** 新しい順に並んだ、連番の注文（i が大きいほど新しい）。2026-12-19 の 0:00 から1分ずつ */
const nth = (i: number) =>
  dbRow(
    `261219-${String(i).padStart(3, '0')}`,
    new Date(jst('2026-12-19T00:00:00') + i * 60000).toISOString().replace('Z', '+09:00'),
  );

describe('periodOf（期間の決め方。日本時間の日付）', () => {
  it('シナリオ: 注文の一覧は、直近8週間の新しい順に100件までを返す（両方 null は今日を含む直近56日）', () => {
    expect(periodOf(null, null, NOW)).toEqual({ fromMs: jst('2026-10-26T00:00:00'), toMs: null });
  });

  it('シナリオ: 期間を指定すると、それより前の注文も返る（from の日の 0:00 から、to の翌日の 0:00 未満）', () => {
    expect(periodOf('2026-10-01', '2026-10-31', NOW)).toEqual({
      fromMs: jst('2026-10-01T00:00:00'),
      toMs: jst('2026-11-01T00:00:00'),
    });
  });

  it('from だけが null なら to までの全期間', () => {
    expect(periodOf(null, '2026-10-31', NOW)).toEqual({
      fromMs: null,
      toMs: jst('2026-11-01T00:00:00'),
    });
  });

  it('to だけが null なら from から今まで', () => {
    expect(periodOf('2026-10-01', null, NOW)).toEqual({
      fromMs: jst('2026-10-01T00:00:00'),
      toMs: null,
    });
  });

  it('協定世界時では前日でも、日本時間の今日を基準にする', () => {
    const early = new Date('2026-12-19T15:30:00Z'); // 日本時間 12-20 00:30
    expect(periodOf(null, null, early).fromMs).toBe(jst('2026-10-26T00:00:00'));
  });
});

describe('buildOrderList（絞り込み、並び、切り捨て）', () => {
  it('シナリオ: 注文が0件でも一覧が返る', () => {
    expect(build([])).toEqual({
      orders: [],
      truncated: false,
      matchedCount: 0,
      unconfirmedPaymentCount: null,
    });
  });

  it('シナリオ: 注文の一覧は、直近8週間の新しい順に100件までを返す（101件で切り、truncated が true）', () => {
    const rows = Array.from({ length: 101 }, (_, i) => nth(i));
    const res = build(rows);
    expect(res.orders).toHaveLength(100);
    expect(res.truncated).toBe(true);
    expect(res.orders[0]!.orderNo).toBe('261219-100');
    expect(res.orders[99]!.orderNo).toBe('261219-001');
  });

  it('100件ちょうどなら truncated は false', () => {
    const res = build(Array.from({ length: 100 }, (_, i) => nth(i)));
    expect(res.orders).toHaveLength(100);
    expect(res.truncated).toBe(false);
  });

  it('シナリオ: 期間を指定すると、それより前の注文も返る（9週間前の注文は既定では出ず、指定すると出る）', () => {
    const old = dbRow('261015-01', '2026-10-15T10:00:00+09:00');
    expect(build([old]).orders).toEqual([]);
    expect(
      build([old], [], { from: '2026-10-01', to: '2026-10-31', status: null }).orders.map(
        (o) => o.orderNo,
      ),
    ).toEqual(['261015-01']);
  });

  it('直近56日の境界。今日の55日前の 0:00 ちょうどは入り、その1秒前は入らない', () => {
    const res = build([
      dbRow('261026-01', '2026-10-26T00:00:00+09:00'),
      dbRow('261025-01', '2026-10-25T23:59:59+09:00'),
    ]);
    expect(res.orders.map((o) => o.orderNo)).toEqual(['261026-01']);
  });

  it('to の日の 23:59:59 は入り、翌日の 0:00 は入らない', () => {
    const res = build(
      [
        dbRow('261031-01', '2026-10-31T23:59:59+09:00'),
        dbRow('261101-01', '2026-11-01T00:00:00+09:00'),
      ],
      [],
      { from: null, to: '2026-10-31', status: null },
    );
    expect(res.orders.map((o) => o.orderNo)).toEqual(['261031-01']);
  });

  it('from の日の 0:00 は入り、その1秒前は入らない', () => {
    const res = build(
      [
        dbRow('261001-01', '2026-10-01T00:00:00+09:00'),
        dbRow('260930-01', '2026-09-30T23:59:59+09:00'),
      ],
      [],
      { from: '2026-10-01', to: null, status: null },
    );
    expect(res.orders.map((o) => o.orderNo)).toEqual(['261001-01']);
  });

  it('status で絞り込む。絞り込みは100件で切る前に行い、truncated は絞り込んだ後の件数で決める', () => {
    const rows = [...Array.from({ length: 100 }, (_, i) => nth(i)), { ...nth(200), 状態: '完了' }];
    const done = build(rows, [], { ...all, status: '完了' });
    expect(done.orders.map((o) => o.orderNo)).toEqual(['261219-200']);
    expect(done.truncated).toBe(false);
    const fresh = build(rows, [], { ...all, status: '新規' });
    expect(fresh.orders).toHaveLength(100);
    expect(fresh.truncated).toBe(false);
  });

  it('状態が3つの値のどれでもない行（空欄を含む）は「新規」として扱う', () => {
    const rows = [nth(1), nth(2)].map((r, i) => ({ ...r, 状態: i === 0 ? '' : '不明' }));
    const res = build(rows, [], { ...all, status: '新規' });
    expect(res.orders).toHaveLength(2);
    expect(res.orders.every((o) => o.status === '新規')).toBe(true);
  });

  it('同じ日時なら受付番号の降順', () => {
    const at = '2026-12-19T10:00:00+09:00';
    const res = build([dbRow('261219-01', at), dbRow('261219-03', at), dbRow('261219-02', at)]);
    expect(res.orders.map((o) => o.orderNo)).toEqual(['261219-03', '261219-02', '261219-01']);
  });

  it('受付日時が読めない行は一覧に入れない', () => {
    const res = build([dbRow('261219-01', ''), dbRow('261219-02', '日付ではない'), nth(3)]);
    expect(res.orders.map((o) => o.orderNo)).toEqual(['261219-003']);
  });
});

describe('buildOrderList（注文の組み立て）', () => {
  it('数の欄は桁区切りも読み、お気に入りは「、」で区切った配列にする（空なら []）', () => {
    const res = build([
      dbRow('261219-01', '2026-12-19T10:00:00+09:00', {
        豆代: '1,200',
        送料: '300',
        合計: '1,500',
        合計g: '2,000',
        お気に入り: 'ケニア、エチオピア',
      }),
      dbRow('261219-02', '2026-12-19T09:00:00+09:00'),
    ]);
    expect(res.orders[0]).toMatchObject({
      orderNo: '261219-01',
      status: '新規',
      receivedAt: '2026-12-19T10:00:00+09:00',
      name: 'テスト太郎',
      delivery: '手渡し',
      subtotal: 1200,
      shipping: 300,
      total: 1500,
      grams: 2000,
      summary: 'ケニア 200g',
      favoriteNames: ['ケニア', 'エチオピア'],
      note: '',
    });
    expect(res.orders[1]!.favoriteNames).toEqual([]);
  });

  it('端末ID、requestId、favoriteIds を返さない', () => {
    const order = build([nth(1)]).orders[0]!;
    expect(Object.keys(order)).not.toContain('deviceId');
    expect(Object.keys(order)).not.toContain('requestId');
    expect(Object.keys(order)).not.toContain('favoriteIds');
    expect(JSON.stringify(order)).not.toMatch(/dev-1|req-1|b7k2m9q4x/);
  });

  it('シナリオ: 注文の一覧の明細に、選んだ候補と選択肢の料金が入る', () => {
    const o = dbRow('261219-01', '2026-12-19T10:00:00+09:00');
    const res = build([o], [lineRow('261219-01')]);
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
  });

  it('明細は受付番号で結び付け、シートの行の順に並べる。ほかの注文の明細は入らない', () => {
    const lines = [
      lineRow('261219-01', { 豆名: 'ケニア' }),
      lineRow('261219-02', { 豆名: 'ブラジル' }),
      lineRow('261219-01', { 豆名: 'エチオピア' }),
    ];
    const res = build(
      [
        dbRow('261219-01', '2026-12-19T10:00:00+09:00'),
        dbRow('261219-02', '2026-12-19T09:00:00+09:00'),
      ],
      lines,
    );
    expect(res.orders[0]!.lines.map((l) => l.productName)).toEqual(['ケニア', 'エチオピア']);
    expect(res.orders[1]!.lines.map((l) => l.productName)).toEqual(['ブラジル']);
  });

  it('選択肢の列を足す前の過去の注文の明細は、choices が {}、choicesFee が 0', () => {
    const line = lineRow('261219-01', { 選択肢の料金: '', 選択肢: '' });
    const res = build([dbRow('261219-01', '2026-12-19T10:00:00+09:00')], [line]);
    expect(res.orders[0]!.lines[0]).toMatchObject({ choices: {}, choicesFee: 0 });
  });

  it('選択肢の列が読めない値のときは choices が {}', () => {
    const line = lineRow('261219-01', { 選択肢: '{壊れた' });
    const res = build([dbRow('261219-01', '2026-12-19T10:00:00+09:00')], [line]);
    expect(res.orders[0]!.lines[0]!.choices).toEqual({});
  });

  it.each(['["中挽き"]', '{"挽き方":1}'])(
    '選択肢の列が %s のとき（対応でない、候補が文字でない）は choices が {}',
    (choices) => {
      const res = build(
        [dbRow('261219-01', '2026-12-19T10:00:00+09:00')],
        [lineRow('261219-01', { 選択肢: choices })],
      );
      expect(res.orders[0]!.lines[0]!.choices).toEqual({});
    },
  );

  it('選択肢を何も変えなかった明細は choices が {}、料金は初期値の候補の料金の和', () => {
    const line = lineRow('261219-01', { 選択肢: '{}', 選択肢の料金: '30' });
    const res = build([dbRow('261219-01', '2026-12-19T10:00:00+09:00')], [line]);
    expect(res.orders[0]!.lines[0]).toMatchObject({ choices: {}, choicesFee: 30 });
  });

  it('明細のない注文は lines が空', () => {
    expect(build([nth(1)]).orders[0]!.lines).toEqual([]);
  });
});
