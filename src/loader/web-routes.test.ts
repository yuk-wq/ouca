// T4-3（#28）。ローダーと本物のモジュール（src/server/module.ts）をつないで、doGet の振り分けと getCatalog を確かめる。
// 本物のモジュールは esbuild でビルドと同じ形にして、バンドルの Code に入れる（test/helpers/real-module.ts）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installGas, makeBundle, postEvent, type Gas } from '../../test/fakes/gas';
import { parse, parseOutput } from '../../test/fakes/loader-helpers';
import {
  NOTIFY_EMAIL,
  bigCatalogJson,
  catalogOf,
  placePublished,
  sampleCatalogJson,
} from '../../test/helpers/catalog-book';
import {
  ADMIN_PAGE_HTML,
  realModuleSource,
  setUpWithRealModule,
} from '../../test/helpers/real-module';
import { CATALOG_CACHE, readCatalogCache } from '../server/publish/cache';
import { DO_GET_PAGE } from '../shared/admin-api';
import { APP_ENTRY_URL } from '../shared/app-api';
import { formatVersionLabel } from '../shared/version';
import * as loader from './main';
import { LOADER_TEXTS } from './texts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const VERSION = '1.2.3';

type Page = { getContent(): string; getTitle(): string; xFrameModes: string[] };
const doGet = (e?: unknown) => loader.doGet(e) as Page;
const pageParam = (page: string) => ({ parameter: { [DO_GET_PAGE.param]: page } });
const post = (body: unknown) => parseOutput(loader.doPost(postEvent(body)));
const GET_CATALOG = { op: 'getCatalog' };
const sheetReads = (gas: Gas) => gas.events.filter((e) => e === 'read:_公開データ');

/** 初期設定が済み、メニューが公開されている状態。json は installGas の前に作る（作るとき、テストダブルを入れ替えるので） */
function publishedGas(json: string = sampleCatalogJson()): Gas {
  const gas = installGas();
  setUpWithRealModule(gas, VERSION);
  placePublished(gas, json);
  gas.resetRecords();
  return gas;
}

describe('シナリオ: getCatalog が公開済みのメニューを返す', () => {
  it('doPost の応答の data に Catalog、systemVersion に稼働中のバージョンが入る', () => {
    const json = sampleCatalogJson();
    publishedGas(json);
    expect(post(GET_CATALOG)).toEqual({
      ok: true,
      systemVersion: VERSION,
      data: catalogOf(json),
    });
  });

  it('まだ公開していないときは、data が null', () => {
    const gas = installGas();
    setUpWithRealModule(gas, VERSION);
    gas.addTab('_公開データ', [['', '', '', '']]);
    expect(post(GET_CATALOG)).toEqual({ ok: true, systemVersion: VERSION, data: null });
  });

  it('placeOrder は T4-4 が作った。order のない本文は、FAILED にせず、data に INVALID の結果が入る', () => {
    publishedGas();
    const res = post({ op: 'placeOrder' });
    expect(res.ok).toBe(true);
    expect(res.data).toMatchObject({ ok: false, code: 'INVALID' });
  });
});

describe('シナリオ: 予備の経路の getCatalog も同じ応答を返す', () => {
  it('google.script.run の getCatalog は、doPost と同じ応答の JSON の文字列を返す', () => {
    publishedGas();
    const viaPost = loader.doPost(postEvent(GET_CATALOG)).getContent();
    const viaRun = loader.getCatalog(JSON.stringify(GET_CATALOG));
    expect(typeof viaRun).toBe('string');
    expect(viaRun).toBe(viaPost);
    expect(parse(viaRun).data.version).toBe(catalogOf(sampleCatalogJson()).version);
  });
});

describe('シナリオ: キャッシュにあればシートを読まずに返す', () => {
  it('2回目の getCatalog は、_公開データ を読まず、同じ応答を返す', () => {
    const json = sampleCatalogJson();
    const gas = publishedGas(json);
    const first = post(GET_CATALOG);
    expect(sheetReads(gas).length).toBeGreaterThan(0);
    gas.resetRecords();
    expect(post(GET_CATALOG)).toEqual(first);
    expect(sheetReads(gas)).toEqual([]);
  });
});

describe('シナリオ: キャッシュが消えていてもシートから返る', () => {
  it('キャッシュの断片と見出しが消えた後も、シートから返り、キャッシュに入り直す', () => {
    const json = sampleCatalogJson();
    const gas = publishedGas(json);
    post(GET_CATALOG);
    for (const key of gas.cacheKeys().filter((k) => k.startsWith('OUCA_M_CATALOG'))) {
      gas.cacheRemove(key);
    }
    expect(readCatalogCache(CacheService.getScriptCache()!)).toBeNull();
    expect(post(GET_CATALOG).data).toEqual(catalogOf(json));
    expect(readCatalogCache(CacheService.getScriptCache()!)).toBe(json);
  });
});

describe('シナリオ: お客さんに出さない公開中の値は返さない', () => {
  it('応答の JSON に、通知先メールが入らない', () => {
    publishedGas();
    expect(loader.doPost(postEvent(GET_CATALOG)).getContent()).not.toContain(NOTIFY_EMAIL);
    expect(loader.getCatalog(JSON.stringify(GET_CATALOG))).not.toContain(NOTIFY_EMAIL);
  });
});

describe('シナリオ: キャッシュの1つの値の上限を超えるメニューも、分けて置いて元どおりに返す', () => {
  it('ローダーを通しても、1回目はシートから分けて置き、2回目は分けたキャッシュから同じ内容を返す', () => {
    const json = bigCatalogJson();
    const gas = publishedGas(json);
    const first = post(GET_CATALOG);
    expect(first.data).toEqual(catalogOf(json));
    expect(
      gas.cachePuts.filter(
        (p) => p.key.startsWith('OUCA_M_CATALOG_') && p.key !== CATALOG_CACHE.headKey,
      ).length,
    ).toBeGreaterThan(1);
    gas.resetRecords();
    expect(post(GET_CATALOG)).toEqual(first);
    expect(sheetReads(gas)).toEqual([]);
  });
});

describe('シナリオ: 引数がなければアプリの経路のページを返す', () => {
  it('APP_ENTRY_URL へのリンクのページ（DEFAULT）で、題名は OUCA <バージョンの表示>。メニューもシートの値も入らない', () => {
    const json = sampleCatalogJson();
    const gas = publishedGas(json);
    const page = doGet({});
    expect(page.getContent()).toContain(APP_ENTRY_URL);
    expect(page.getTitle()).toBe(`OUCA ${formatVersionLabel(VERSION)}`);
    expect(page.xFrameModes.at(-1)).toBe('DEFAULT');
    expect(page.getContent()).not.toContain(catalogOf(json).version);
    expect(page.getContent()).not.toContain(NOTIFY_EMAIL);
    expect(sheetReads(gas)).toEqual([]);
  });
});

describe('シナリオ: 知らない引数の値ではアプリの経路のページを返す', () => {
  it('引数なしと同じページ', () => {
    publishedGas();
    const none = doGet({}).getContent();
    expect(doGet(pageParam('unknown')).getContent()).toBe(none);
    expect(doGet(pageParam('')).getContent()).toBe(none);
  });
});

describe('シナリオ: 引数で管理画面の HTML が選ばれる', () => {
  it('page=admin で、バンドルの admin の HTML が返り、DEFAULT になる', () => {
    publishedGas();
    const page = doGet(pageParam(DO_GET_PAGE.admin));
    expect(page.getContent()).toBe(ADMIN_PAGE_HTML);
    expect(page.xFrameModes.at(-1)).toBe('DEFAULT');
  });

  it('admin のファイルがバンドルにないときは、「ページを表示できない」固定の文のページ', () => {
    const gas = installGas();
    gas.setUp(makeBundle({ version: VERSION, code: realModuleSource() }));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(doGet(pageParam(DO_GET_PAGE.admin)).getContent()).toContain(
      LOADER_TEXTS.pageUnavailable,
    );
  });
});

describe('シナリオ: 引数で変わるのは返す HTML だけで、操作は始まらない', () => {
  it('op=publish を付けても、シートへの書き込み、ロック、メニューのキャッシュは動かず、アプリの経路のページ', () => {
    const gas = publishedGas();
    const none = doGet({}).getContent();
    gas.resetRecords();
    const page = doGet({ parameter: { op: 'publish', action: 'export' } });
    expect(page.getContent()).toBe(none);
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
    expect(gas.cachePuts.some((p) => p.key.startsWith('OUCA_M_'))).toBe(false);
    expect(sheetReads(gas)).toEqual([]);
  });
});

describe('シナリオ: 管理画面と復旧用のページの HTML にシートの値が入らない', () => {
  it('管理画面の HTML は、バンドルのファイルの中身のまま。公開済みの値が入らない', () => {
    const json = sampleCatalogJson();
    publishedGas(json);
    const html = doGet(pageParam(DO_GET_PAGE.admin)).getContent();
    expect(html).not.toContain(catalogOf(json).version);
    expect(html).not.toContain(NOTIFY_EMAIL);
  });
});

describe('シナリオ: doGet の HTML は ALLOWALL を使わない', () => {
  it('アプリの経路、管理画面、復旧用のページのどれも、ALLOWALL を設定しない', () => {
    const gas = publishedGas();
    const allowAll = gas.globals.HtmlService.XFrameOptionsMode.ALLOWALL;
    for (const e of [{}, pageParam(DO_GET_PAGE.admin), pageParam(DO_GET_PAGE.recovery)]) {
      expect(doGet(e).xFrameModes).not.toContain(allowAll);
    }
  });
});
