// T4-12（#163）。管理画面の公開とホームの操作（previewPublish、getDraftCatalog、publish、getHome）。
// モジュールの admin(ctx, request) を、テストダブルの GAS とスプレッドシートの上で動かす。ダミーデータだけを使う。
// テストダブルの違い得る点: computeDigest の返すバイトの範囲（テストダブルは符号つき。本物は未確認）、先頭が ' の文字、チェックボックスの表示。
// DB の受付日時と `_記録` の日時は、本物のシートが日時の値に変えると表示の文字が ISO でなくなり、Date.parse が NaN になり得る（未確認）。
// 本物の確認は U-4（#73）。
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parse } from '../../../test/fakes/loader-helpers';
import type { Gas } from '../../../test/fakes/gas';
import { patch, setValues, toRaw, withGrind, ITEM } from '../../../test/helpers/menu-fixtures';
import {
  CLOCK,
  CLOCK_PUBLISHED_AT,
  ERROR_LOG_TAB,
  HISTORY,
  PUBLISHED_DATA,
  beanId,
  bookWith,
  cellOf,
  columnOfHeader,
  eightBeans,
  publishedMenuJson,
  type BookOptions,
} from '../../../test/helpers/publish-book';
import { setUpWithRealModule } from '../../../test/helpers/real-module';
import { ctxOf } from '../../../test/helpers/sheet-book';
import * as loader from '../../loader/main';
import type { ModuleContext } from '../../loader/contract';
import { MODULE_OPS, type HomeData, type PublishChanges } from '../../shared/admin-api';
import { buildCatalog } from '../../shared/menu/catalog';
import { readMenuSheets } from '../../shared/menu/read';
import type { MenuSheets } from '../../shared/menu/types';
import { validateMenu } from '../../shared/menu/validate';
import type { Catalog } from '../../shared/types';
import { putCatalogCache } from '../publish/cache';
import { collectRawMenuSheets } from '../publish/collect';
import { commitPublish, preparePublish, publishMenu } from '../publish/publish';
import { formatPublishedAt } from '../publish/version';
import { ID_FORMAT, ID_PREFIXES, TABS } from '../sheets/schema';
import * as mod from '../module';
import { draftHashInput } from './publish-changes';

vi.mock('../publish/publish', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../publish/publish')>();
  return {
    ...actual,
    preparePublish: vi.fn(actual.preparePublish),
    commitPublish: vi.fn(actual.commitPublish),
  };
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.mocked(preparePublish).mockClear();
  vi.mocked(commitPublish).mockClear();
});

const V = '1.0.0';
/** 2026-12-20（日曜）12:00 日本時間 */
const NOW = new Date('2026-12-20T03:00:00Z');
const HASH64 = /^[0-9a-f]{64}$/;

const fixedNow = (now: Date = NOW) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
};

type Call = ReturnType<typeof mod.admin>;
const call = (op: string, args: unknown = {}, ctx: ModuleContext = ctxOf(V)): Call =>
  mod.admin(ctx, { op, systemVersion: V, args });

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

// ---------------------------------------------------------------------------
// 準備の補助
// ---------------------------------------------------------------------------

const headersOf = (tab: string): string[] =>
  TABS.find((t) => t.name === tab)!.columns.map((c) => c.header);
const rowOf = (tab: string, values: Record<string, unknown>): unknown[] => {
  const headers = headersOf(tab);
  for (const k of Object.keys(values))
    if (!headers.includes(k)) throw new Error(`${tab}に見出し『${k}』がない`);
  return headers.map((h) => values[h] ?? '');
};

type HomeBookOptions = BookOptions & {
  dbRows?: Record<string, unknown>[];
  customerRows?: Record<string, unknown>[];
};

/** 公開の入力のタブに、DB とお客さんのタブを足したテストダブルのスプレッドシート。記録は空にして返す */
function book(sheets: MenuSheets = eightBeans(), options: HomeBookOptions = {}): Gas {
  const gas = bookWith(sheets, options);
  gas.addTab('DB', [headersOf('DB'), ...(options.dbRows ?? []).map((r) => rowOf('DB', r))]);
  gas.addTab('お客さん', [
    headersOf('お客さん'),
    ...(options.customerRows ?? []).map((r) => rowOf('お客さん', r)),
  ]);
  gas.resetRecords();
  return gas;
}

/** 公開済みの状態（2026-12-19 09:30:15 に公開）。記録は空にして返す */
function published(sheets: MenuSheets = eightBeans(), options: HomeBookOptions = {}): Gas {
  const gas = book(sheets, options);
  publishMenu(ctxOf(V), CLOCK);
  gas.resetRecords();
  return gas;
}

/** シートを直接直す（別の画面や、オーナーがシートを直接編集したのと同じ） */
const edit = (gas: Gas, tab: string, row: number, header: string, value: unknown): void => {
  SpreadsheetApp.getActive()!
    .getSheetByName(tab)!
    .getRange(row, columnOfHeader(gas, tab, header))
    .setValue(value);
};
const beanRow = (n: number) => n + 1;
const editBean = (gas: Gas, n: number, header: string, value: unknown) =>
  edit(gas, '豆', beanRow(n), header, value);

/** 下書きが、検証の誤りのない状態か（直接直した後の前提の確認） */
const expectNoErrors = () =>
  expect(validateMenu(readMenuSheets(collectRawMenuSheets(SpreadsheetApp.getActive()!)))).toEqual(
    [],
  );

const idPattern = new RegExp(
  `^${ID_PREFIXES['豆']}[${ID_FORMAT.bodyChars}]{${ID_FORMAT.bodyLength}}$`,
);

/** 焙煎度を空にした豆が1つある入力 */
function roastEmpty(): MenuSheets {
  const sheets = eightBeans();
  setValues(sheets, 5, { [ITEM.acid]: 3 });
  return sheets;
}
const expectedErrorsOf = (sheets: MenuSheets) => validateMenu(readMenuSheets(toRaw(sheets)));

/** 下書きのシートから、公開と同じ規則で作った Catalog（テストが独立に作る） */
const draftCatalog = (): Catalog =>
  buildCatalog(readMenuSheets(collectRawMenuSheets(SpreadsheetApp.getActive()!)), {
    version: 'x',
    publishedAt: 'x',
  }).catalog;

const ok = <T>(res: Call): T => {
  if (!res.ok) throw new Error(`拒否された: ${res.code} ${res.detail}`);
  return res.data as T;
};
const previewOf = (): { draftHash: string; changes: PublishChanges } => ok(call('previewPublish'));
const hashOf = (): string => previewOf().draftHash;
const publishedJson = (gas: Gas) => publishedMenuJson(gas);
/** 書き込みの呼び出し（setValue、setValues、deleteRows など） */
const writesOf = (gas: Gas) => gas.sheetWrites;

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------

describe('シナリオ: このタスクの操作は、モジュールの adminOps にあり、admin から呼べる', () => {
  const OPS = ['previewPublish', 'getDraftCatalog', 'publish', 'getHome'];

  it('モジュールの adminOps に4つの操作があり、どれも admin-api.md の操作の一覧 MODULE_OPS にある', () => {
    for (const op of OPS) {
      expect(mod.adminOps).toContain(op);
      expect(MODULE_OPS as readonly string[]).toContain(op);
    }
  });

  it('ローダーの adminCall から、4つの操作が UNKNOWN_OP にならずに呼べ、返り値が JSON になる', () => {
    const gas = book();
    setUpWithRealModule(gas, V);
    for (const op of OPS) {
      const res = parse(loader.adminCall(JSON.stringify({ op, systemVersion: V, args: {} })));
      expect(res.code, op).not.toBe('UNKNOWN_OP');
    }
    const preview = parse(
      loader.adminCall(JSON.stringify({ op: 'previewPublish', systemVersion: V, args: {} })),
    );
    expect(preview.ok).toBe(true);
    expect(preview.data.draftHash).toMatch(HASH64);
  });

  it('4つの操作の返り値は、成功も拒否も JSON にできる', () => {
    published();
    const results = [
      call('previewPublish'),
      call('getDraftCatalog'),
      call('publish', { draftHash: hashOf() }),
      call('publish', { draftHash: 'f'.repeat(64) }),
      call('getHome'),
    ];
    for (const r of results) expect(JSON.parse(JSON.stringify(r))).toEqual(r);
  });
});

// ---------------------------------------------------------------------------
// 検証の誤り
// ---------------------------------------------------------------------------

describe('シナリオ: 公開で検証の誤りがあれば、公開せず、入力欄へ移れる一覧を返す', () => {
  it('焙煎度が空の豆があると、公開は INVALID で、誤りの場所つきの一覧を返し、ロックも書き込みもしない', () => {
    const sheets = roastEmpty();
    const expected = expectedErrorsOf(sheets);
    expect(expected.length).toBeGreaterThan(0);
    expect(expected[0]!.places.length).toBeGreaterThan(0);
    const gas = book(sheets);
    const before = publishedJson(gas);
    const res = call('publish', { draftHash: 'a'.repeat(64) });
    expect(res).toMatchObject({ ok: false, code: 'INVALID', errors: expected });
    expect(gas.lockCalls).toEqual([]);
    expect(writesOf(gas)).toEqual([]);
    expect(publishedJson(gas)).toBe(before);
    expect(vi.mocked(commitPublish)).not.toHaveBeenCalled();
  });

  it('変更点の確認 previewPublish も、同じ誤りの一覧で INVALID', () => {
    const sheets = roastEmpty();
    book(sheets);
    expect(call('previewPublish')).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: expectedErrorsOf(sheets),
    });
  });

  it('確認の後にシートを直接直して焙煎度を空にしたときは、下書きの照合で違っていても、検証が先なので INVALID', () => {
    const gas = published();
    const hash = hashOf();
    editBean(gas, 4, '項目の値', JSON.stringify({ [ITEM.acid]: 3 }));
    const res = call('publish', { draftHash: hash });
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    expect(vi.mocked(commitPublish)).not.toHaveBeenCalled();
  });

  it('画面から届く引数が違うとき（draftHash がない、文字列でない）は BAD_REQUEST で、公開しない', () => {
    const gas = published();
    const before = publishedJson(gas);
    for (const args of [{}, { draftHash: 5 }, null, 'x', { draftHash: null }]) {
      expect(call('publish', args), JSON.stringify(args)).toMatchObject({
        ok: false,
        code: 'BAD_REQUEST',
      });
    }
    expect(publishedJson(gas)).toBe(before);
    expect(vi.mocked(commitPublish)).not.toHaveBeenCalled();
    expect(writesOf(gas)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 公開は T4-2 の関数を呼ぶ
// ---------------------------------------------------------------------------

describe('シナリオ: 公開の操作は、T4-2 の公開の関数を呼ぶ', () => {
  it('公開は preparePublish を1回呼び、その結果をそのまま commitPublish に（スプレッドシートとスクリプトのロックと一緒に）渡す', () => {
    const gas = published();
    const hash = hashOf();
    vi.mocked(preparePublish).mockClear();
    vi.mocked(commitPublish).mockClear();
    const ctx = ctxOf(V);
    const res = call('publish', { draftHash: hash }, ctx);
    expect(res.ok).toBe(true);
    expect(vi.mocked(preparePublish)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(commitPublish)).toHaveBeenCalledTimes(1);
    const [spreadsheet, prepared, lock] = vi.mocked(commitPublish).mock.calls[0]!;
    expect(prepared).toBe(vi.mocked(preparePublish).mock.results[0]!.value);
    expect(spreadsheet).toBe(ctx.spreadsheet);
    expect(lock).toBe(LockService.getScriptLock());
    // 照合に使った準備の結果の Catalog が、そのまま書かれる
    expect(prepared.type).toBe('ready');
    if (prepared.type === 'ready') {
      expect(publishedJson(gas)).toBe(JSON.stringify(prepared.catalog));
      expect(sha256(draftHashInput(prepared.catalog, prepared.serverSettings))).toBe(hash);
    }
  });

  it('成功したときは、公開日時、メニューのバージョン、公開した豆の数を返し、公開データと履歴に書く', () => {
    fixedNow();
    const gas = published();
    const hash = hashOf();
    const res = call('publish', { draftHash: hash });
    expect(res).toEqual({
      ok: true,
      data: {
        publishedAt: formatPublishedAt(NOW),
        catalogVersion: expect.stringMatching(/^20261220-120000-[0-9a-z]{4}$/),
        productCount: 8,
      },
    });
    const data = (res as { data: { catalogVersion: string } }).data;
    expect((JSON.parse(publishedJson(gas)) as Catalog).version).toBe(data.catalogVersion);
    expect(gas.tab(HISTORY)!.lastRow()).toBe(3);
  });

  it('commitPublish が CHANGED を返したら DRAFT_CHANGED、BUSY を返したら BUSY で拒否する', () => {
    published();
    const hash = hashOf();
    vi.mocked(commitPublish).mockReturnValueOnce({ ok: false, code: 'CHANGED' });
    expect(call('publish', { draftHash: hash })).toMatchObject({
      ok: false,
      code: 'DRAFT_CHANGED',
    });
    vi.mocked(commitPublish).mockReturnValueOnce({ ok: false, code: 'BUSY' });
    expect(call('publish', { draftHash: hash })).toMatchObject({ ok: false, code: 'BUSY' });
  });

  it('ロックが取れなければ BUSY で、何も書かず、公開中のメニューは変わらない', () => {
    const gas = published();
    const hash = hashOf();
    const before = publishedJson(gas);
    gas.config.lockAcquired = false;
    expect(call('publish', { draftHash: hash })).toMatchObject({ ok: false, code: 'BUSY' });
    expect(publishedJson(gas)).toBe(before);
    expect(writesOf(gas)).toEqual([]);
  });

  it('検証は準備（preparePublish）だけが持ち、誤りのときは commitPublish を呼ばない', () => {
    const sheets = roastEmpty();
    book(sheets);
    call('publish', { draftHash: 'a'.repeat(64) });
    expect(vi.mocked(preparePublish)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(commitPublish)).not.toHaveBeenCalled();
  });

  it('メニュー OUCA の公開は、この操作を通らず、computeDigest を呼ばない（下書きの照合を行わない）', () => {
    book();
    const digest = vi.spyOn(Utilities, 'computeDigest');
    publishMenu(ctxOf(V), CLOCK);
    expect(digest).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// 変更点
// ---------------------------------------------------------------------------

describe('シナリオ: 公開の変更点が返る', () => {
  it('下書きで売り切れの豆と価格の変わった豆があるとき、変更点と、64字の16進の draftHash が一緒に返る', () => {
    const gas = published();
    editBean(gas, 2, '売り切れ', true);
    editBean(gas, 3, '100g価格', 800);
    expectNoErrors();
    const data = previewOf();
    expect(data.draftHash).toMatch(HASH64);
    expect(data.changes).toEqual({
      firstPublish: false,
      nowVisible: [],
      nowHidden: [],
      nowSoldOut: [{ id: beanId(2), name: 'ブラジル' }],
      noLongerSoldOut: [],
      priceChanges: [{ kind: 'product', name: 'コロンビア', before: 500, after: 800 }],
      accepting: null,
      otherChanged: false,
    });
  });

  it('公開中のメニューがない（初めての公開）ときは firstPublish が true で、表示の豆すべてが nowVisible、accepting は { before: null, after: true }', () => {
    book();
    const { changes } = previewOf();
    expect(changes.firstPublish).toBe(true);
    expect(changes.nowVisible.map((p) => p.id)).toEqual(
      Array.from({ length: 8 }, (_, i) => beanId(i + 1)),
    );
    expect(changes.accepting).toEqual({ before: null, after: true });
  });

  it('前回から何も変えていなければ、変更点がすべて空で accepting が null、otherChanged が false。draftHash は返す', () => {
    published();
    const { changes, draftHash } = previewOf();
    expect(changes).toEqual({
      firstPublish: false,
      nowVisible: [],
      nowHidden: [],
      nowSoldOut: [],
      noLongerSoldOut: [],
      priceChanges: [],
      accepting: null,
      otherChanged: false,
    });
    expect(draftHash).toMatch(HASH64);
  });

  it('説明だけを直接直すと、変更点の欄は空で otherChanged が true', () => {
    const gas = published();
    editBean(gas, 2, '説明', '説明を変えた');
    const { changes } = previewOf();
    expect(changes.otherChanged).toBe(true);
    expect(changes.nowVisible).toEqual([]);
    expect(changes.priceChanges).toEqual([]);
  });

  it('draftHash は、GAS の computeDigest（SHA-256、UTF-8）に、下書きから作ったハッシュの入力を渡した結果の16進で、公開中の内容と同じ下書きなら、公開中の内容から同じ規則で作ったハッシュと同じ', () => {
    const gas = published();
    const digest = vi.spyOn(Utilities, 'computeDigest');
    const hash = hashOf();
    const input = draftHashInput(draftCatalog(), { notifyEmail: '' });
    expect(digest).toHaveBeenCalledWith(
      Utilities.DigestAlgorithm.SHA_256,
      expect.any(String),
      Utilities.Charset.UTF_8,
    );
    const given = digest.mock.calls[0]![1] as string;
    expect(given.replace(/"(version|publishedAt)":"[^"]*",?/g, '')).toBe(given);
    expect(hash).toBe(sha256(given));
    // 公開中の内容（_公開データ の A 列と D1）から同じ規則で作る
    const publishedCatalog = JSON.parse(publishedJson(gas)) as Catalog;
    const serverSettings = JSON.parse(gas.tab(PUBLISHED_DATA)!.display(1, 4)) as {
      notifyEmail: string;
    };
    expect(hash).toBe(sha256(draftHashInput(publishedCatalog, serverSettings)));
    expect(given).toBe(input);
  });

  it('確認は、空の ID を振るほかは何も書かない（_公開データ、キャッシュ、_公開の履歴は変わらない）', () => {
    const gas = published();
    editBean(gas, 2, '売り切れ', true);
    gas.resetRecords();
    const before = gas.snapshot();
    const cacheKeys = gas.cacheKeys();
    previewOf();
    expect(gas.snapshot()).toEqual(before);
    expect(gas.cachePuts).toEqual([]);
    expect(gas.cacheKeys()).toEqual(cacheKeys);
    expect(writesOf(gas)).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });

  it('空の ID があれば、短いロックの中で ID を振って書く。ロックが取れなければ BUSY で、何も書かない', () => {
    const sheets = eightBeans();
    patch(sheets.products, 4, { id: '' });
    const gas = book(sheets);
    gas.config.lockAcquired = false;
    expect(call('previewPublish')).toMatchObject({ ok: false, code: 'BUSY' });
    expect(writesOf(gas)).toEqual([]);
    expect(cellOf(gas, '豆', 4, columnOfHeader(gas, '豆', 'ID'))).toBe('');

    gas.config.lockAcquired = true;
    const { changes } = previewOf();
    const id = cellOf(gas, '豆', 4, columnOfHeader(gas, '豆', 'ID'));
    expect(id).toMatch(idPattern);
    expect(changes.nowVisible.map((p) => p.id)).toContain(id);
  });

  it('空の ID がなければ、ロックを取らない', () => {
    const gas = book();
    previewOf();
    expect(gas.lockCalls).toEqual([]);
  });
});

describe('シナリオ: 公開の前の変更点に、候補の料金と送料無料になる豆代の変更が入る', () => {
  it('候補 中挽き の料金が 50円から 80円に、郵送の送料無料になる豆代が 3000円から 4000円に変わっているとき、それぞれの種類で入る', () => {
    const sheets = withGrind(eightBeans());
    patch(sheets.deliveries, 3, { freeShippingFrom: 3000 });
    const gas = published(sheets);
    edit(gas, '注文時の選択肢', 3, '料金', 80);
    edit(gas, '受け取り方法', 3, '送料無料になる豆代', 4000);
    expectNoErrors();
    const { priceChanges } = previewOf().changes;
    expect(priceChanges).toHaveLength(2);
    expect(priceChanges).toContainEqual({
      kind: 'orderChoiceFee',
      name: '挽き方',
      value: '中挽き',
      before: 50,
      after: 80,
    });
    expect(priceChanges).toContainEqual({
      kind: 'freeShippingFrom',
      name: '郵送',
      before: 3000,
      after: 4000,
    });
  });

  it('送料無料になる豆代が空から 0 に変わったときは、null と 0 を区別して返す', () => {
    const gas = published();
    edit(gas, '受け取り方法', 3, '送料無料になる豆代', 0);
    expect(previewOf().changes.priceChanges).toEqual([
      { kind: 'freeShippingFrom', name: '郵送', before: null, after: 0 },
    ]);
  });
});

// ---------------------------------------------------------------------------
// 下書きの照合
// ---------------------------------------------------------------------------

describe('シナリオ: 確認の後に下書きが変わっていたら、公開せず、確認からやり直させる（下書きの照合）', () => {
  it('確認の後に、別の画面が豆を保存（非表示にする）すると、DRAFT_CHANGED で公開せず、ロックも取らない', () => {
    const gas = published();
    const hash = hashOf();
    expect(
      call('setProductFlags', { id: beanId(1), revision: 0, flags: { visible: false } }).ok,
    ).toBe(true);
    gas.resetRecords();
    const before = publishedJson(gas);
    expect(call('publish', { draftHash: hash })).toMatchObject({
      ok: false,
      code: 'DRAFT_CHANGED',
    });
    expect(publishedJson(gas)).toBe(before);
    expect(gas.lockCalls).toEqual([]);
    expect(writesOf(gas)).toEqual([]);
    expect(vi.mocked(commitPublish)).not.toHaveBeenCalled();
  });

  it('確認の後に、別の画面が豆の順だけを並び替えると（更新番号は変わらない）、ハッシュが変わり、DRAFT_CHANGED', () => {
    published();
    const hash = hashOf();
    const list = ok<{ products: { id: string; revision: number }[] }>(
      call('listProducts'),
    ).products;
    const before = list.map((p) => ({ id: p.id, revision: p.revision }));
    const after = before.map((p) => p.id);
    [after[0], after[1]] = [after[1]!, after[0]!];
    expect(call('reorderRows', { tab: '豆', before, after }).ok).toBe(true);
    const revisions = ok<{ products: { revision: number }[] }>(call('listProducts')).products.map(
      (p) => p.revision,
    );
    expect(revisions).toEqual(before.map((p) => p.revision));
    expect(hashOf()).not.toBe(hash);
    expect(call('publish', { draftHash: hash })).toMatchObject({
      ok: false,
      code: 'DRAFT_CHANGED',
    });
  });

  it('確認の後に、シートを直接直して豆の説明を変えると（更新番号は変わらない）、DRAFT_CHANGED', () => {
    const gas = published();
    const hash = hashOf();
    editBean(gas, 2, '説明', '直接直した説明');
    expect(call('publish', { draftHash: hash })).toMatchObject({
      ok: false,
      code: 'DRAFT_CHANGED',
    });
  });

  it('確認の後に何も変わらず、検証の誤りもなければ、公開する', () => {
    const gas = published();
    const before = publishedJson(gas);
    const res = call('publish', { draftHash: hashOf() });
    expect(res).toMatchObject({ ok: true, data: { productCount: 8 } });
    expect(publishedJson(gas)).not.toBe(before);
  });

  it('公開の後に、同じ draftHash でもう一度公開すると、内容が同じなので、公開できる（公開ごとに変わる version と publishedAt を入力に含めない）', () => {
    published();
    const hash = hashOf();
    expect(call('publish', { draftHash: hash }).ok).toBe(true);
    expect(call('publish', { draftHash: hash }).ok).toBe(true);
  });

  it('確認の後に、シートを直接足した表示中の豆に空の ID があり、確認からやり直すまで ID を振らない（DRAFT_CHANGED。シートの ID は空のまま）', () => {
    const gas = published();
    const hash = hashOf();
    const row = 10;
    edit(gas, '豆', row, '表示', true);
    edit(gas, '豆', row, 'カテゴリ', 'STANDARD');
    edit(gas, '豆', row, '名前', '新しい豆');
    edit(gas, '豆', row, '項目の値', JSON.stringify({ [ITEM.roast]: 4, [ITEM.acid]: 3 }));
    expectNoErrors();
    gas.resetRecords();
    expect(call('publish', { draftHash: hash })).toMatchObject({
      ok: false,
      code: 'DRAFT_CHANGED',
    });
    expect(cellOf(gas, '豆', row, columnOfHeader(gas, '豆', 'ID'))).toBe('');
    expect(writesOf(gas)).toEqual([]);
  });

  it('確認の後に、シートを直接足した非表示の豆に空の ID があるときは、ハッシュが変わらず、公開でき、ロックの中で ID を振る', () => {
    const gas = published();
    const hash = hashOf();
    const row = 10;
    edit(gas, '豆', row, '表示', false);
    edit(gas, '豆', row, 'カテゴリ', 'STANDARD');
    edit(gas, '豆', row, '名前', '隠れた豆');
    edit(gas, '豆', row, '項目の値', JSON.stringify({ [ITEM.roast]: 4, [ITEM.acid]: 3 }));
    expectNoErrors();
    expect(call('publish', { draftHash: hash }).ok).toBe(true);
    expect(cellOf(gas, '豆', row, columnOfHeader(gas, '豆', 'ID'))).toMatch(idPattern);
  });
});

// ---------------------------------------------------------------------------
// 下書きのメニュー
// ---------------------------------------------------------------------------

describe('シナリオ: 下書きのメニューを取ると、公開と同じ処理で作った Catalog が返り、何も書かない', () => {
  it('下書きで売り切れの豆と、説明文を変えた豆があるとき、version が draft、publishedAt が作った日時の Catalog が返る', () => {
    fixedNow();
    const gas = published();
    editBean(gas, 2, '売り切れ', true);
    editBean(gas, 3, '説明', '説明を変えた');
    expectNoErrors();
    const data = ok<{ catalog: Catalog }>(call('getDraftCatalog'));
    expect(data.catalog.version).toBe('draft');
    expect(data.catalog.publishedAt).toBe(formatPublishedAt(NOW));
    expect(data.catalog).toEqual({
      ...draftCatalog(),
      version: 'draft',
      publishedAt: formatPublishedAt(NOW),
    });
    expect(data.catalog.products.find((p) => p.id === beanId(2))!.soldOut).toBe(true);
    expect(data.catalog.products.find((p) => p.id === beanId(3))!.description).toBe('説明を変えた');
    expect(Object.keys(data)).toEqual(['catalog']);
    expect(JSON.stringify(data)).not.toContain('notifyEmail');
  });

  it('公開データ、キャッシュ、公開の履歴、記録は変わらず、ロックも取らず、書き込みもしない', () => {
    const gas = published();
    editBean(gas, 2, '売り切れ', true);
    gas.resetRecords();
    const before = gas.snapshot();
    const cacheKeys = gas.cacheKeys();
    const cacheValues = cacheKeys.map((k) => gas.cacheValue(k));
    expect(call('getDraftCatalog').ok).toBe(true);
    expect(gas.snapshot()).toEqual(before);
    expect(gas.cacheKeys()).toEqual(cacheKeys);
    expect(cacheKeys.map((k) => gas.cacheValue(k))).toEqual(cacheValues);
    expect(gas.cachePuts).toEqual([]);
    expect(writesOf(gas)).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
    expect(gas.tab(HISTORY)!.lastRow()).toBe(2);
    expect(gas.tab(ERROR_LOG_TAB)!.lastRow()).toBe(1);
  });

  it('公開前でも取れる（公開データは空のまま）', () => {
    const gas = book();
    expect(call('getDraftCatalog')).toMatchObject({ ok: true });
    expect(publishedJson(gas)).toBe('');
  });

  it('空の ID があれば、公開の確認と同じく短いロックの中で振る。ロックが取れなければ BUSY で、何も書かない', () => {
    const sheets = eightBeans();
    patch(sheets.products, 4, { id: '' });
    const gas = book(sheets);
    gas.config.lockAcquired = false;
    expect(call('getDraftCatalog')).toMatchObject({ ok: false, code: 'BUSY' });
    expect(writesOf(gas)).toEqual([]);
    gas.config.lockAcquired = true;
    const catalog = ok<{ catalog: Catalog }>(call('getDraftCatalog')).catalog;
    expect(catalog.products).toHaveLength(8);
    expect(cellOf(gas, '豆', 4, columnOfHeader(gas, '豆', 'ID'))).toMatch(idPattern);
  });
});

describe('シナリオ: 下書きに検証の誤りがあれば、下書きのメニューを返さず、誤りの場所つきの一覧を返す', () => {
  it('焙煎度が空の豆があると、Catalog を返さず、変更点の確認と同じ誤りの一覧で INVALID', () => {
    const sheets = roastEmpty();
    const expected = expectedErrorsOf(sheets);
    const gas = book(sheets);
    const res = call('getDraftCatalog');
    expect(res).toMatchObject({ ok: false, code: 'INVALID', errors: expected });
    expect(res).not.toHaveProperty('data');
    expect(res).toEqual(call('previewPublish'));
    expect(writesOf(gas)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// ホーム
// ---------------------------------------------------------------------------

const DB_ROWS = [
  { 状態: '新規', 受付日時: '2026-12-14T00:00:00+09:00', 合計: 1200 },
  { 状態: '確認済み', 受付日時: '2026-12-19T10:00:00+09:00', 合計: 800 },
  { 状態: 'キャンセル', 受付日時: '2026-12-18T10:00:00+09:00', 合計: 5000 },
  { 状態: '新規', 受付日時: '2026-12-13T23:59:59+09:00', 合計: 700 },
  { 状態: '渡し済み', 受付日時: '2026-12-01T10:00:00+09:00', 合計: 900 },
];
const LOG_ROWS = [
  ['2026-12-19T10:00:00+09:00', '通知メール', '20261219-0001', '送れなかった'],
  ['2026-12-13T12:00:00+09:00', '通知メール', '20261213-0001', '送れなかった'],
  ['2026-12-13T11:59:59+09:00', '通知メール', '20261213-0002', '送れなかった'],
  ['2026-12-19T10:00:00+09:00', '別の種類', '', ''],
];
const CUSTOMERS = [
  { 注文の名前: 'A', 確認: false, 候補の理由: 'Bと似ている' },
  { 注文の名前: 'B', 確認: false, 候補の理由: '同じ人かも' },
  { 注文の名前: 'C', 確認: true, 候補の理由: 'Dと似ている' },
  { 注文の名前: 'D', 確認: false, 候補の理由: '' },
  { 注文の名前: 'E', 確認: false, 候補の理由: ' 　' },
];

const homeOf = (): HomeData => ok(call('getHome'));

describe('シナリオ: ホームの状態が返る', () => {
  it('公開中と下書きの受付中、最終公開日時、未公開の変更の有無、今週の注文、新しい注文、通知メールの失敗、名寄せの確認待ち、システムのバージョンを返す', () => {
    fixedNow();
    published(eightBeans(), { dbRows: DB_ROWS, errorLog: LOG_ROWS, customerRows: CUSTOMERS });
    fixedNow();
    expect(homeOf()).toEqual({
      systemVersion: V,
      needsRepublish: false,
      draftAccepting: true,
      publishedAccepting: true,
      publishedAt: CLOCK_PUBLISHED_AT,
      hasUnpublishedChanges: false,
      weekStartedOn: '2026-12-14',
      weekOrderCount: 2,
      weekTotal: 2000,
      newOrderCount: 2,
      notifyFailures7d: 2,
      pendingMergeCount: 2,
    });
  });

  it('システムのバージョンは ctx のシステムのバージョン', () => {
    published();
    const data = ok<HomeData>(
      mod.admin(ctxOf('9.8.7'), { op: 'getHome', systemVersion: '9.8.7', args: {} }),
    );
    expect(data.systemVersion).toBe('9.8.7');
  });

  it('公開中の受付中と最終公開日時は、_公開データ から読んだ値で、キャッシュの内容には従わない', () => {
    const gas = published();
    const catalog = JSON.parse(publishedJson(gas)) as Catalog;
    const stale = {
      ...catalog,
      publishedAt: '2020-01-01T00:00:00+09:00',
      settings: { ...catalog.settings, accepting: false },
    };
    putCatalogCache(CacheService.getScriptCache()!, JSON.stringify(stale), catalog.version);
    const data = homeOf();
    expect(data.publishedAccepting).toBe(true);
    expect(data.publishedAt).toBe(CLOCK_PUBLISHED_AT);
  });

  it('公開前は、publishedAccepting と publishedAt が null で、hasUnpublishedChanges が true', () => {
    book();
    const data = homeOf();
    expect(data.publishedAccepting).toBeNull();
    expect(data.publishedAt).toBeNull();
    expect(data.hasUnpublishedChanges).toBe(true);
    expect(data.draftAccepting).toBe(true);
  });

  it('_記録 タブがなければ、通知メールの失敗の件数は 0', () => {
    published(eightBeans(), { errorLog: null });
    expect(homeOf().notifyFailures7d).toBe(0);
  });

  it('注文も記録もお客さんもなければ、件数はすべて 0', () => {
    published();
    expect(homeOf()).toMatchObject({
      weekOrderCount: 0,
      weekTotal: 0,
      newOrderCount: 0,
      notifyFailures7d: 0,
      pendingMergeCount: 0,
    });
  });

  it.each([
    ['説明を直接直した', (gas: Gas) => editBean(gas, 2, '説明', '説明を変えた')],
    ['豆を非表示にした', (gas: Gas) => editBean(gas, 2, '表示', false)],
    ['受付中を下書きで止めた', (gas: Gas) => edit(gas, '設定', 2, '値', false)],
  ])('公開の後に %s と、hasUnpublishedChanges が true になる', (_label, change) => {
    const gas = published();
    expect(homeOf().hasUnpublishedChanges).toBe(false);
    change(gas);
    expect(homeOf().hasUnpublishedChanges).toBe(true);
  });

  it('豆を並び替えただけでも（更新番号は変わらない）、hasUnpublishedChanges が true', () => {
    published();
    const before = ok<{ products: { id: string; revision: number }[] }>(
      call('listProducts'),
    ).products.map((p) => ({ id: p.id, revision: p.revision }));
    const after = before.map((p) => p.id).reverse();
    expect(call('reorderRows', { tab: '豆', before, after }).ok).toBe(true);
    expect(homeOf().hasUnpublishedChanges).toBe(true);
  });

  it('下書きの受付中は、検証の誤りがあっても下書きの設定から読み、hasUnpublishedChanges は true', () => {
    const gas = published();
    edit(gas, '設定', 2, '値', false);
    editBean(gas, 4, '項目の値', JSON.stringify({ [ITEM.acid]: 3 }));
    const data = homeOf();
    expect(data.draftAccepting).toBe(false);
    expect(data.publishedAccepting).toBe(true);
    expect(data.hasUnpublishedChanges).toBe(true);
  });

  it('ロックを取らず、何も書かない（空の ID があっても、ID を振らない）', () => {
    const sheets = eightBeans();
    const gas = published(sheets);
    const row = 10;
    edit(gas, '豆', row, '表示', false);
    edit(gas, '豆', row, 'カテゴリ', 'STANDARD');
    edit(gas, '豆', row, '名前', '隠れた豆');
    edit(gas, '豆', row, '項目の値', JSON.stringify({ [ITEM.roast]: 4, [ITEM.acid]: 3 }));
    expectNoErrors();
    gas.resetRecords();
    const before = gas.snapshot();
    const data = homeOf();
    expect(data.hasUnpublishedChanges).toBe(false);
    expect(gas.lockCalls).toEqual([]);
    expect(writesOf(gas)).toEqual([]);
    expect(gas.snapshot()).toEqual(before);
    expect(cellOf(gas, '豆', row, columnOfHeader(gas, '豆', 'ID'))).toBe('');
  });

  it('下書きの豆の ID が空でも、表示中の新しい豆なら hasUnpublishedChanges は true で、何も書かない', () => {
    const gas = published();
    const row = 10;
    edit(gas, '豆', row, '表示', true);
    edit(gas, '豆', row, 'カテゴリ', 'STANDARD');
    edit(gas, '豆', row, '名前', '新しい豆');
    edit(gas, '豆', row, '項目の値', JSON.stringify({ [ITEM.roast]: 4, [ITEM.acid]: 3 }));
    expectNoErrors();
    gas.resetRecords();
    expect(homeOf().hasUnpublishedChanges).toBe(true);
    expect(gas.lockCalls).toEqual([]);
    expect(writesOf(gas)).toEqual([]);
    expect(cellOf(gas, '豆', row, columnOfHeader(gas, '豆', 'ID'))).toBe('');
  });

  it('下書きで通知先メールだけを変えると、hasUnpublishedChanges が true', () => {
    const gas = published();
    edit(gas, '設定', 14, '値', 'new-owner@example.com');
    expectNoErrors();
    expect(homeOf().hasUnpublishedChanges).toBe(true);
  });

  it.each([
    ['空', ''],
    ['JSON として読めない文字', 'これは JSON ではない'],
  ])(
    '公開中の D1 が%sでも、例外にせず、hasUnpublishedChanges が true。変更点の確認は止まらない',
    (_label, d1) => {
      const gas = published();
      SpreadsheetApp.getActive()!.getSheetByName(PUBLISHED_DATA)!.getRange(1, 4).setValue(d1);
      expect(homeOf()).toMatchObject({ hasUnpublishedChanges: true, publishedAccepting: true });
      expect(previewOf().changes.firstPublish).toBe(false);
      expect(gas.lockCalls).toEqual([]);
    },
  );

  it.each([
    ['桁区切りの文字', '1,200'],
    ['通貨の書式', '¥1,200'],
    ['全角の円の記号と空白', '￥ 1,200'],
    ['数', 1200],
  ])('今週の合計は、DB の合計が %s でも数として足す', (_label, total) => {
    fixedNow();
    published(eightBeans(), {
      dbRows: [
        { 状態: '確認済み', 受付日時: '2026-12-15T10:00:00+09:00', 合計: total },
        { 状態: '確認済み', 受付日時: '2026-12-16T10:00:00+09:00', 合計: 300 },
      ],
    });
    expect(homeOf().weekTotal).toBe(1500);
  });

  it('今週の境界: 月曜 0:00 ちょうどに受け付けた注文は今週に入り、前の日曜 23:59:59 の注文は入らない（日本時間）', () => {
    fixedNow(new Date('2026-12-14T00:00:00+09:00'));
    published(eightBeans(), {
      dbRows: [
        { 状態: '確認済み', 受付日時: '2026-12-14T00:00:00+09:00', 合計: 1000 },
        { 状態: '確認済み', 受付日時: '2026-12-13T23:59:59+09:00', 合計: 400 },
      ],
    });
    fixedNow(new Date('2026-12-14T00:00:00+09:00'));
    const data = homeOf();
    expect(data.weekStartedOn).toBe('2026-12-14');
    expect(data.weekOrderCount).toBe(1);
    expect(data.weekTotal).toBe(1000);
  });
});
