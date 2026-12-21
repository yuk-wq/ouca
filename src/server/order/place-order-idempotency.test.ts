// placeOrder（T4-4。#29）。再送（requestId）・BUSY・バージョン不一致・途中停止再送・ロックと flush のテスト。
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Gas } from '../../../test/fakes/gas';
import {
  dbRowOf,
  dbRows,
  lineRows,
  maxLockDepth,
  orderBook,
  orderCatalog,
  orderOf,
  uuidOf,
} from '../../../test/helpers/order-book';
import { A, B } from '../../../test/helpers/order-fixtures';
import { MESSAGES, lockSpan, run, succeeded } from '../../../test/helpers/place-order';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('シナリオ: 同じ requestId の再送は新しく記録せず、前回の結果を返す', () => {
  it('前回と同じ受付番号と金額が返り、DB タブの行も注文明細タブの行も増えない', () => {
    const gas = orderBook();
    const first = run(orderOf());
    const second = run(orderOf());
    expect(second).toEqual(first);
    expect(dbRows(gas)).toHaveLength(1);
    expect(lineRows(gas)).toHaveLength(1);
  });

  it('キャッシュにあれば、ロックもシートの書き込みも検索もしない', () => {
    const gas = orderBook();
    run(orderOf());
    gas.resetRecords();
    run(orderOf());
    expect(gas.lockCalls).toEqual([]);
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.events.filter((e) => e.startsWith('textfinder:'))).toEqual([]);
  });

  it('通知メールも2通目は送らない', () => {
    const gas = orderBook();
    run(orderOf());
    run(orderOf());
    expect(gas.mails).toHaveLength(1);
  });

  it('ロックが取れない状態でも、前回の結果があれば返す（BUSY にしない）', () => {
    const gas = orderBook();
    const first = run(orderOf());
    gas.config.lockAcquired = false;
    expect(run(orderOf())).toEqual(first);
  });

  it('requestId が違えば、別の注文として記録する', () => {
    const gas = orderBook();
    run(orderOf({ requestId: uuidOf(1) }));
    run(orderOf({ requestId: uuidOf(2) }));
    expect(dbRows(gas)).toHaveLength(2);
  });
});

describe('シナリオ: キャッシュが消えていても requestId の重複を見つける', () => {
  function afterCacheLost(gas: Gas) {
    const first = run(
      orderOf({
        delivery: '郵送',
        lines: [
          { productId: A, grams: 200 },
          { productId: B, grams: 100 },
        ],
      }),
    );
    for (const key of gas.cacheKeys()) gas.cacheRemove(key);
    gas.resetRecords();
    return first;
  }

  it('DB タブにあるので、DB タブの行は増えず、前回と同じ受付番号と金額が返る', () => {
    const gas = orderBook();
    const first = afterCacheLost(gas);
    const again = run(
      orderOf({
        delivery: '郵送',
        lines: [
          { productId: A, grams: 200 },
          { productId: B, grams: 100 },
        ],
      }),
    );
    expect(again).toEqual(first);
    expect(dbRows(gas)).toHaveLength(1);
    expect(lineRows(gas)).toHaveLength(2);
    expect(gas.mails).toHaveLength(0);
  });

  it('リクエストID の列を TextFinder で探し、見つけた後は連番を進めずシートに書かない', () => {
    const gas = orderBook();
    afterCacheLost(gas);
    run(orderOf());
    expect(gas.events.some((e) => e.startsWith('textfinder:DB:'))).toBe(true);
    expect(gas.sheetWrites).toEqual([]);
  });

  it('リクエストID の一部だけが合う別の注文は、重複とみなさない', () => {
    const gas = orderBook({
      dbRows: [dbRowOf({ 受付番号: '261121-01', リクエストID: `${uuidOf(1)}-x` })],
    });
    expect(succeeded(run(orderOf())).orderNo).toBe('261121-02');
    expect(dbRows(gas)).toHaveLength(2);
  });
});

describe('シナリオ: ロックが取れないときは BUSY を返す', () => {
  it('別の注文の処理がロックを持っているとき、code が BUSY の結果が返り、DB タブの行は増えない', () => {
    const gas = orderBook();
    gas.config.lockAcquired = false;
    expect(run(orderOf())).toEqual({ ok: false, code: 'BUSY', message: MESSAGES.busy });
    expect(dbRows(gas)).toHaveLength(0);
    expect(lineRows(gas)).toHaveLength(0);
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.mails).toHaveLength(0);
  });

  it('BUSY は結果として残さない。ロックが空いてから同じ requestId で送ると、記録される', () => {
    const gas = orderBook();
    gas.config.lockAcquired = false;
    run(orderOf());
    gas.config.lockAcquired = true;
    expect(succeeded(run(orderOf())).orderNo).toBe('261121-01');
    expect(dbRows(gas)).toHaveLength(1);
  });
});

describe('シナリオ: メニューのバージョンが違えば、変更の中身を見ずに CHANGED を返す', () => {
  it('画面のバージョンと公開中のバージョンが違い、注文の内容に検証の誤りがなければ、code が CHANGED で新しいメニューが返り、記録されない', () => {
    const catalog = orderCatalog({ version: 'v-new' });
    const gas = orderBook({ catalog });
    const result = run(orderOf({ catalogVersion: 'v-old' }));
    expect(result).toEqual({ ok: false, code: 'CHANGED', message: MESSAGES.changed, catalog });
    expect(dbRows(gas)).toHaveLength(0);
    expect(lineRows(gas)).toHaveLength(0);
    expect(gas.mails).toHaveLength(0);
  });

  it('バージョンが違っても、検証の誤り（CLOSED、INVALID、LIMIT）が先に返る', () => {
    orderBook({ catalog: orderCatalog({ version: 'v-new' }) });
    expect(run(orderOf({ catalogVersion: 'v-old', name: '' }))).toMatchObject({ code: 'INVALID' });
    expect(
      run(orderOf({ catalogVersion: 'v-old', lines: [{ productId: A, grams: 350 }] })),
    ).toMatchObject({
      code: 'LIMIT',
    });
    vi.unstubAllGlobals();
    orderBook({ catalog: orderCatalog({ version: 'v-new', accepting: false }) });
    expect(run(orderOf({ catalogVersion: 'v-old' }))).toMatchObject({ code: 'CLOSED' });
  });

  it('バージョンが同じなら CHANGED にしない', () => {
    orderBook({ catalog: orderCatalog({ version: 'v-same' }) });
    expect(run(orderOf({ catalogVersion: 'v-same' })).ok).toBe(true);
  });
});

describe('シナリオ: 画面のシステムのバージョンが違えば OUTDATED を返す', () => {
  it('画面が 1.2.0、サーバーが 1.3.0 で、同じ requestId の前回の結果がなければ、code が OUTDATED で、記録されない', () => {
    const gas = orderBook();
    const result = run(orderOf({ systemVersion: '1.2.0' }));
    expect(result).toEqual({ ok: false, code: 'OUTDATED', message: MESSAGES.outdated });
    expect(dbRows(gas)).toHaveLength(0);
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.mails).toHaveLength(0);
  });

  it('OUTDATED は、注文の内容の検証より先に返る', () => {
    orderBook();
    expect(run(orderOf({ systemVersion: '1.2.0', name: '' }))).toMatchObject({ code: 'OUTDATED' });
  });
});

describe('シナリオ: 前回の結果があれば、システムのバージョンが違っても前回の結果を返す', () => {
  it('キャッシュにあるとき、バージョンが違う再送にも、前回の受付番号と金額を返す（OUTDATED を返さない）', () => {
    orderBook();
    const first = run(orderOf());
    expect(run(orderOf({ systemVersion: '1.2.0' }))).toEqual(first);
  });

  it('キャッシュが消えていて DB タブにあるときも、前回の結果を返す', () => {
    const gas = orderBook();
    const first = run(orderOf());
    for (const key of gas.cacheKeys()) gas.cacheRemove(key);
    expect(run(orderOf({ systemVersion: '1.2.0' }))).toEqual(first);
    expect(dbRows(gas)).toHaveLength(1);
  });
});

describe('requestId の書き方と探し方', () => {
  it("DB タブには ' なしで書き、2行目から探し、大文字小文字を区別し、失敗結果はキャッシュに置かない", () => {
    const gas = orderBook();
    run(orderOf());
    const written = gas.writtenValues.filter((w) => w.tab === 'DB').flatMap((w) => w.values.flat());
    expect(written).toContain(uuidOf(1));
    expect(written).not.toContain(`'${uuidOf(1)}`);

    const gas2 = orderBook({
      dbRows: [dbRowOf({ 受付番号: '261121-01', リクエストID: uuidOf(90) })],
    });
    run(orderOf({ requestId: uuidOf(2) }));
    expect(gas2.events.find((e) => e.startsWith('textfinder:DB:'))).toMatch(
      /^textfinder:DB:[A-Z]+2(:|$)/,
    );

    const gas3 = orderBook();
    run(orderOf());
    for (const key of gas3.cacheKeys()) gas3.cacheRemove(key);
    expect(succeeded(run(orderOf({ requestId: uuidOf(1).toUpperCase() }))).orderNo).toBe(
      '261121-02',
    );
    expect(dbRows(gas3)).toHaveLength(2);

    const gas4 = orderBook();
    expect(run(orderOf({ name: '' })).ok).toBe(false);
    expect(gas4.cachePuts.filter((p) => !p.key.startsWith('OUCA_M_CATALOG'))).toEqual([]);
    expect(run(orderOf()).ok).toBe(true);
  });
});

describe('書き込みの途中で止まった注文の再送とロック・flush', () => {
  it('注文明細の書き込みで例外になった後、再送で前回の受付番号が返り、ロック・flush の順序と非入れ子が保たれる', () => {
    const gas = orderBook();
    gas.config.throwOnTab = '注文明細';
    expect(() => run(orderOf())).toThrow();
    const { release, count } = lockSpan(gas);
    expect(count).toEqual({ lock: 1, release: 1 });
    expect(gas.events.indexOf('flush')).toBeGreaterThanOrEqual(0);
    expect(gas.events.indexOf('flush')).toBeLessThan(release);
    expect(gas.mails).toEqual([]);
    expect(gas.cachePuts.filter((p) => !p.key.startsWith('OUCA_M_CATALOG'))).toEqual([]);

    gas.config.throwOnTab = null;
    expect(succeeded(run(orderOf())).orderNo).toBe('261121-01');
    expect(dbRows(gas)).toHaveLength(1);
    expect(succeeded(run(orderOf({ requestId: uuidOf(2) }))).orderNo).toBe('261121-02');
  });

  it('キャッシュが空でもロックを入れ子にせず、DB を注文明細より先に書き、メールはロック解放後に送る', () => {
    const gas = orderBook({ warmCache: false });
    expect(run(orderOf()).ok).toBe(true);
    expect(maxLockDepth(gas)).toBe(1);
    const db = gas.events.findIndex((e) => e.startsWith('sheet:DB:setValues'));
    const lines = gas.events.findIndex((e) => e.startsWith('sheet:注文明細:setValues'));
    expect(db).toBeGreaterThanOrEqual(0);
    expect(db).toBeLessThan(lines);
    expect(gas.events.indexOf('mail:send')).toBeGreaterThan(
      gas.events.lastIndexOf('lock:releaseLock'),
    );
    expect(gas.events.indexOf('mail:send')).toBeGreaterThan(gas.events.indexOf('flush'));
  });
});
