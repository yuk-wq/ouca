// T4-0 のモジュール（docs/to-be/spec/loader.md §6.2）。F13。
// 欄は src/server/module.ts の export。T4-0 は doGet、adminOps、uploadOps だけを持つ。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installGas } from '../../test/fakes/gas';
import {
  NOTIFY_EMAIL,
  catalogOf,
  gasWithPublished,
  sampleCatalogJson,
} from '../../test/helpers/catalog-book';
import { SERVER_VERSION, dbRows, orderBook, orderOf } from '../../test/helpers/order-book';
import { bookWith, eightBeans } from '../../test/helpers/publish-book';
import { ctxOf, seedRandom } from '../../test/helpers/sheet-book';
import type { ModuleContext } from '../loader/contract';
import { BUNDLE_ADMIN_HTML, DO_GET_PAGE } from '../shared/admin-api';
import { APP_ENTRY_URL } from '../shared/app-api';
import { formatVersionLabel } from '../shared/version';
import * as mod from './module';

afterEach(() => {
  vi.unstubAllGlobals();
});

const ctxWith = (files: Record<string, string | null>, systemVersion = '1.2.3'): ModuleContext =>
  ({
    spreadsheet: {} as GoogleAppsScript.Spreadsheet.Spreadsheet,
    systemVersion,
    readFile: (name: string) => files[name] ?? null,
  }) as ModuleContext;

const NO_TOUCH = new Proxy(
  {},
  {
    get(_target, prop) {
      throw new Error(`spreadsheet was touched: ${String(prop)}`);
    },
  },
) as GoogleAppsScript.Spreadsheet.Spreadsheet;

/** スプレッドシートに触れたら例外になり、readFile の呼び出しを記録する */
const guardedCtx = (files: Record<string, string | null>, systemVersion = '1.2.3') => {
  const reads: string[] = [];
  const ctx = {
    spreadsheet: NO_TOUCH,
    systemVersion,
    readFile: (name: string) => {
      reads.push(name);
      return files[name] ?? null;
    },
  } as ModuleContext;
  return { ctx, reads };
};

const pageOf = (page: unknown) => ({ parameter: { [DO_GET_PAGE.param]: page } });
const APP_PAGE_CASES: [string, unknown][] = [
  ['e がない', undefined],
  ['引数がない', {}],
  ['parameter が空', { parameter: {} }],
  ['知らない値', pageOf('unknown')],
  ['空の値', pageOf('')],
  ['recovery（ローダーが先に返す値が、モジュールに届いた場合）', pageOf(DO_GET_PAGE.recovery)],
];

// 変更（T4-3）: モジュールの doGet は、index を返す形から、引数で HTML を選ぶ形に変わった
describe('F13 モジュール doGet', () => {
  describe('シナリオ: 引数で管理画面の HTML が選ばれる', () => {
    it('F13 admin のファイルの HTML を、そのまま返す', () => {
      installGas();
      const { ctx, reads } = guardedCtx({ [BUNDLE_ADMIN_HTML]: '<p>admin</p>' });
      const page = mod.doGet(ctx, pageOf(DO_GET_PAGE.admin)) as any;
      expect(page.getContent()).toBe('<p>admin</p>');
      expect(reads).toEqual([BUNDLE_ADMIN_HTML]);
    });

    it('F13 admin のファイルがバンドルにない（null）なら例外を投げる（ローダーが「ページを表示できない」にする）', () => {
      installGas();
      const ok = guardedCtx({ [BUNDLE_ADMIN_HTML]: 'x' }).ctx;
      expect((mod.doGet(ok, pageOf(DO_GET_PAGE.admin)) as any).getContent()).toBe('x');
      expect(() => mod.doGet(guardedCtx({}).ctx, pageOf(DO_GET_PAGE.admin))).toThrow();
    });
  });

  for (const [name, e] of APP_PAGE_CASES) {
    describe(`シナリオ: 引数がなければアプリの経路のページを返す（${name}）`, () => {
      it(`F13 APP_ENTRY_URL へのリンクのページで、題名は OUCA <バージョンの表示>。スプレッドシートにも admin のファイルにも触れない`, () => {
        installGas();
        const { ctx, reads } = guardedCtx({ [BUNDLE_ADMIN_HTML]: '<p>admin</p>' }, '2.0.1');
        const page = mod.doGet(ctx, e) as any;
        expect(page.getContent()).toContain(APP_ENTRY_URL);
        expect(page.getContent()).toMatch(/<a [^>]*href=/);
        expect(page.getTitle()).toBe(`OUCA ${formatVersionLabel('2.0.1')}`);
        expect(reads).toEqual([]);
      });
    });
  }

  describe('ページの縮みを防ぐ viewport を addMetaTag で付ける', () => {
    const VIEWPORT = { name: 'viewport', content: 'width=device-width, initial-scale=1' };
    it('管理画面の経路は addMetaTag で viewport を付ける。HTML の文字には meta viewport を書かない', () => {
      installGas();
      const { ctx } = guardedCtx({ [BUNDLE_ADMIN_HTML]: '<p>admin</p>' });
      const page = mod.doGet(ctx, pageOf(DO_GET_PAGE.admin)) as any;
      expect(page.metaTags).toEqual([VIEWPORT]);
      expect(page.getContent()).not.toMatch(/<meta[^>]*name="viewport"/);
    });
    it('アプリの経路は addMetaTag で viewport を付ける。HTML の文字には meta viewport を書かない', () => {
      installGas();
      const { ctx } = guardedCtx({});
      const page = mod.doGet(ctx, {}) as any;
      expect(page.metaTags).toEqual([VIEWPORT]);
      expect(page.getContent()).not.toMatch(/<meta[^>]*name="viewport"/);
    });
  });

  describe('シナリオ: 知らない引数の値ではアプリの経路のページを返す', () => {
    it('F13 引数なしと同じ内容', () => {
      installGas();
      const { ctx } = guardedCtx({});
      const none = (mod.doGet(ctx, {}) as any).getContent();
      expect((mod.doGet(ctx, pageOf('unknown')) as any).getContent()).toBe(none);
      expect((mod.doGet(ctx, pageOf(DO_GET_PAGE.recovery)) as any).getContent()).toBe(none);
    });
  });

  describe('シナリオ: アプリを開くとき、管理画面の HTML を読まない', () => {
    it('F13 引数なしでは ctx.readFile を呼ばない', () => {
      installGas();
      const { ctx, reads } = guardedCtx({ [BUNDLE_ADMIN_HTML]: '<p>admin</p>' });
      mod.doGet(ctx, {});
      expect(reads).toEqual([]);
    });
  });

  describe('シナリオ: 引数で変わるのは返す HTML だけで、操作は始まらない', () => {
    it('F13 page 以外の引数（op=publish など）を付けても、シート、ロック、キャッシュに触れず、アプリの経路のページ', () => {
      const gas = bookWith(eightBeans());
      gas.resetRecords();
      const none = (mod.doGet(ctxOf(), {}) as any).getContent();
      for (const parameter of [
        { op: 'publish' },
        { op: 'getCatalog' },
        { action: 'export' },
        { op: 'publish', [DO_GET_PAGE.param]: 'unknown' },
      ]) {
        expect((mod.doGet(ctxOf(), { parameter }) as any).getContent()).toBe(none);
      }
      expect(gas.sheetTouches).toEqual([]);
      expect(gas.sheetWrites).toEqual([]);
      expect(gas.lockCalls).toEqual([]);
      expect(gas.cachePuts).toEqual([]);
      expect(gas.cacheGets).toEqual([]);
    });
  });

  describe('シナリオ: 引数がなければアプリの経路のページを返す（シートの値を入れない）', () => {
    it('F13 公開済みのメニューがあっても、メニューもシートの値も HTML に入らない', () => {
      const json = sampleCatalogJson();
      const gas = gasWithPublished(json);
      const html = (mod.doGet(ctxOf(), {}) as any).getContent() as string;
      expect(html).not.toContain(catalogOf(json).version);
      expect(html).not.toContain(NOTIFY_EMAIL);
      expect(html).not.toContain('エチオピア');
      expect(gas.sheetTouches).toEqual([]);
    });
  });

  describe('シナリオ: 管理画面と復旧用のページの HTML にシートの値が入らない', () => {
    it('F13 管理画面の HTML は、バンドルのファイルの中身だけで、シートの値を足さない', () => {
      const json = sampleCatalogJson();
      const gas = gasWithPublished(json);
      const ctx = { ...ctxOf(), readFile: () => '<p>admin</p>' } as ModuleContext;
      const html = (mod.doGet(ctx, pageOf(DO_GET_PAGE.admin)) as any).getContent();
      expect(html).toBe('<p>admin</p>');
      expect(gas.sheetTouches).toEqual([]);
    });
  });

  describe('シナリオ: doGet の HTML は ALLOWALL を使わない', () => {
    it('F13 管理画面とアプリの経路のページは、setXFrameOptionsMode(ALLOWALL) を呼ばない', () => {
      const gas = installGas();
      const { ctx } = guardedCtx({ [BUNDLE_ADMIN_HTML]: '<p>admin</p>' });
      for (const e of [pageOf(DO_GET_PAGE.admin), {}, pageOf('unknown')]) {
        const page = mod.doGet(ctx, e) as any;
        expect(page.xFrameModes).not.toContain(gas.globals.HtmlService.XFrameOptionsMode.ALLOWALL);
      }
    });
  });
});

describe('F13 URL の引数の名前', () => {
  it('F13 page と、その値（admin、recovery）は、GAS の予約の c、sid ではない', () => {
    const reserved = ['c', 'sid'];
    expect(reserved).not.toContain(DO_GET_PAGE.param);
    expect(reserved).not.toContain(DO_GET_PAGE.admin);
    expect(reserved).not.toContain(DO_GET_PAGE.recovery);
    expect(new Set([DO_GET_PAGE.admin, DO_GET_PAGE.recovery]).size).toBe(2);
  });
});

describe('F13 モジュールの欄', () => {
  // 変更（T4-8、T4-10、T4-5、T4-13、T4-12、T4-6）: adminOps に、豆の操作と、設定、カテゴリ、受け取り方法の操作と、表示設定の操作と、注文時の選択肢とアイコンの操作と、公開とホームの操作と、T4-11 の注文の操作が入った
  it('F13 adminOps は T4-8 の4つの操作と T4-10 の4つの操作（reorderRows は共通）と T4-5 の9つの操作と T4-13 の5つの操作と #297 の注文時の選択肢の削除と T4-12 の4つの操作と T4-11 の2つの操作と #279 の入金の確認の操作と T4-6 の4つの操作と #259 の3つの操作（豆とカテゴリの削除、未公開の変更の件数）と #273 の受付の2つの操作と #291 の項目の削除、uploadOps は空の配列', () => {
    expect([...mod.adminOps].sort()).toEqual(
      [
        'listProducts',
        'reorderRows',
        'saveProduct',
        'setProductFlags',
        'deleteProducts',
        'getUnpublishedCount',
        'getSettings',
        'saveSettings',
        'getReception',
        'saveReception',
        'saveCategory',
        'deleteCategory',
        'saveDelivery',
        'getDisplaySettings',
        'saveItem',
        'deleteItem',
        'saveOptions',
        'renameGroup',
        'saveBand',
        'deleteBand',
        'saveFilter',
        'saveSort',
        'saveText',
        'getOrderChoices',
        'saveOrderChoices',
        'deleteOrderChoices',
        'listAddedIcons',
        'saveAddedIcon',
        'deleteAddedIcon',
        'previewPublish',
        'getDraftCatalog',
        'publish',
        'getHome',
        'listOrders',
        'setOrderStatus',
        'setOrderPayment',
        'getDashboard',
        'refreshDashboard',
        'listCustomers',
        'confirmCustomer',
      ].sort(),
    );
    expect(mod.uploadOps).toEqual([]);
  });

  // 変更（T4-8）: admin の欄が増えた。変更（T4-7。#32）: align、republish の欄が増えた
  it('F13 upload、timer の欄を持たない（doGet、adminOps、uploadOps と、T4-1 の setup、T4-2 の menu、T4-3 の api、T4-8 の admin、T4-7 の align と republish だけ）', () => {
    expect(Object.keys(mod).sort()).toEqual([
      'admin',
      'adminOps',
      'align',
      'api',
      'doGet',
      'menu',
      'republish',
      'setup',
      'uploadOps',
    ]);
    for (const name of ['upload', 'timer']) {
      expect(name in mod, name).toBe(false);
    }
  });
});

describe('T4-2 モジュールの menu', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('menu(ctx, "publish") は、今の時刻（日本時間）と乱数からメニューのバージョンと公開日時を作って公開する', () => {
    const gas = bookWith(eightBeans());
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-19T00:30:15Z'));
    seedRandom();
    mod.menu(ctxOf(), 'publish');
    expect(gas.toasts).toEqual(['8種類を公開しました']);
    expect(gas.tab('_公開データ')!.display(1, 2)).toMatch(/^20261219-093015-[0-9a-z]{4}$/);
    expect(gas.tab('_公開データ')!.display(1, 3)).toBe('2026-12-19T09:30:15+09:00');
  });

  it('menu(ctx, ...) は、知らない action を例外にする', () => {
    installGas();
    expect(() => mod.menu(ctxWith({}), 'unknown' as 'publish')).toThrow();
  });
});

describe('T4-4 モジュールの api の placeOrder', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const body = (order: unknown = orderOf()) => ({ op: 'placeOrder', order });

  it('api(ctx, { op: "placeOrder", order }) は注文を受けて OrderResult を返す。今の時刻（日本時間）で受付番号を作る', () => {
    const gas = orderBook();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-20T15:30:00Z'));
    expect(mod.api(ctxOf(SERVER_VERSION), body())).toEqual({
      ok: true,
      orderNo: '261121-01',
      subtotal: 500,
      shipping: 0,
      total: 500,
      grams: 100,
    });
    expect(dbRows(gas)).toHaveLength(1);
  });

  it('スプレッドシートは ctx.spreadsheet を使い、自分で開かない（openById も getActive も呼ばない）', () => {
    const gas = orderBook();
    const ctx = ctxOf(SERVER_VERSION);
    gas.resetRecords();
    mod.api(ctx, body());
    expect(gas.openedIds).toEqual([]);
    expect(gas.getActiveCalls).toBe(0);
  });

  it('order は JSON の文字列でも、オブジェクトと同じ注文として読む', () => {
    const gas = orderBook();
    expect(mod.api(ctxOf(SERVER_VERSION), body(JSON.stringify(orderOf())))).toMatchObject({
      ok: true,
    });
    expect(dbRows(gas)).toHaveLength(1);
  });

  it('システムのバージョンは ctx.systemVersion と比べる（違えば OUTDATED を返し、記録しない）', () => {
    const gas = orderBook();
    expect(mod.api(ctxOf('1.4.0'), body())).toMatchObject({ ok: false, code: 'OUTDATED' });
    expect(dbRows(gas)).toHaveLength(0);
  });

  it('order がない本文（order の欄がない、null、オブジェクトでない）は、例外にせず、INVALID の結果を返す', () => {
    orderBook();
    for (const bad of [{ op: 'placeOrder' }, body(null), body(5)]) {
      expect(mod.api(ctxOf(SERVER_VERSION), bad)).toMatchObject({ ok: false, code: 'INVALID' });
    }
  });

  it('知らない op は、これまでどおり例外にする', () => {
    orderBook();
    expect(() => mod.api(ctxOf(SERVER_VERSION), { op: 'unknown' })).toThrow();
  });
});
