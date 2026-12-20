// placeOrder のテストが共有する補助（T4-4。#29）。テストダブルのスプレッドシートに、DB、注文明細、`_記録`、`_公開データ` を置く。ダミーデータだけを使う。
import { installGas, type Gas } from '../fakes/gas';
import { putCatalogCache } from '../../src/server/publish/cache';
import { TABS, splitIntoCells } from '../../src/server/sheets/schema';
import type { Catalog, OrderRequest } from '../../src/shared/types';
import { A, B, C, D, ORDER_CHOICES, S, T, UUID, makeCatalog, makeOrder } from './order-fixtures';
import { rowsOf } from './sheet-book';

/** 稼働中のシステムのバージョン（ctx.systemVersion）。注文の systemVersion も、既定でこれにそろえる */
export const SERVER_VERSION = '1.3.0';
/** 公開中の通知先メール（`_公開データ` の D1） */
export const OWNER_MAIL = 'owner-notify@example.com';
/** 日本時間で 2026年11月21日 00:30（UTC では 11月20日 15:30） */
export const NOW_JST_1121 = new Date('2026-11-20T15:30:00Z');
/** NOW_JST_1121 の日本時間の表記 */
export const NOW_JST_1121_ISO = '2026-11-21T00:30:00+09:00';

export const NAMES: Record<string, string> = {
  [A]: 'ケニア',
  [B]: 'エチオピア',
  [C]: 'ブラジル',
  [D]: 'コロンビア',
  [S]: 'ルワンダ',
  [T]: 'ペルー',
};

export type CatalogOptions = {
  accepting?: boolean;
  /** 注文時の選択肢（挽き方、袋）を持たせる。既定は持たない */
  choices?: boolean;
  /** 郵送の送料無料になる豆代。既定は条件なし */
  freeShippingFrom?: number | null;
  /** 公開中のメニューのバージョン */
  version?: string;
  /** 豆の数を、この数まで増やす（お気に入りの件数の確認用。足した豆は売り切れでない） */
  extraProducts?: number;
};

/**
 * 公開中のメニュー。A ケニア（STANDARD 500円）、B エチオピア（SPECIAL 600円）、C ブラジル（STANDARD 500円）、
 * D コロンビア（STANDARD、豆の価格 700円）。S ルワンダと T ペルーは売り切れ。受け取り方法は手渡し（0円）と郵送（300円）。
 */
export function orderCatalog(options: CatalogOptions = {}): Catalog {
  const base = makeCatalog({ accepting: options.accepting ?? true });
  const categoryOf: Record<string, string> = {
    [A]: 'STANDARD',
    [B]: 'SPECIAL',
    [C]: 'STANDARD',
    [D]: 'STANDARD',
    [S]: 'STANDARD',
    [T]: 'SPECIAL',
  };
  const products = base.products.map((p) => ({
    ...p,
    name: NAMES[p.id]!,
    category: categoryOf[p.id]!,
    // カテゴリの価格は STANDARD 500円、SPECIAL 600円。コロンビアは豆ごとの価格（700円）を持つ
    price100g: p.id === D ? 700 : categoryOf[p.id] === 'SPECIAL' ? 600 : 500,
    values: { 焙煎度: 4, 味わい: ['柑橘'] },
  }));
  const extra = Array.from({ length: options.extraProducts ?? 0 }, (_, i) => ({
    ...products[0]!,
    id: extraProductId(i),
    name: `追加の豆${i + 1}`,
  }));
  const postal = (d: Catalog['deliveries'][number]) =>
    d.name === '郵送' ? { ...d, freeShippingFrom: options.freeShippingFrom ?? null } : d;
  return {
    ...base,
    version: options.version ?? base.version,
    products: [...products, ...extra],
    deliveries: base.deliveries.map(postal),
    orderChoices: options.choices
      ? ORDER_CHOICES.map((o) => ({ ...o, values: o.values.map((v) => ({ ...v })) }))
      : [],
  };
}

/** 足した豆の ID（お気に入りの件数の確認用） */
export const extraProductId = (i: number): string => `bx${String(i).padStart(7, '0')}`;

export type OrderTabsOptions = {
  catalog?: Catalog;
  /** `_公開データ` の D1（公開中のサーバー用の設定）の通知先メール。既定は OWNER_MAIL。空の文字は送らない設定 */
  notifyEmail?: string;
  /** D1 に、JSON でない文字を直接置く */
  rawServerSettings?: string;
  /** DB タブの、見出しの下の既存の行（見出しの列の並びの配列） */
  dbRows?: unknown[][];
  /** 注文明細タブの、見出しの下の既存の行 */
  lineRows?: unknown[][];
  /** `_記録` タブの、見出しの下の既存の行。null ならタブを作らない（既定は見出しだけ） */
  errorLog?: unknown[][] | null;
  /** 設定タブ（下書き）。名前と値の組 */
  draftSettings?: [string, unknown][];
  /** 公開のときにキャッシュへ置いたメニューが、残っている状態にする。既定は残っている。false はキャッシュが空 */
  warmCache?: boolean;
};

const headersOf = (tab: string): string[] =>
  TABS.find((t) => t.name === tab)!.columns.map((c) => c.header);

/** DB タブの1行を、見出しの並びで作る。書かなかった列は空 */
export function dbRowOf(values: Record<string, unknown>): unknown[] {
  const headers = headersOf('DB');
  for (const k of Object.keys(values)) {
    if (!headers.includes(k)) throw new Error(`DB に見出し『${k}』がない`);
  }
  return headers.map((h) => values[h] ?? '');
}

/** 注文明細タブの1行を、見出しの並びで作る */
export function lineRowOf(values: Record<string, unknown>): unknown[] {
  const headers = headersOf('注文明細');
  for (const k of Object.keys(values)) {
    if (!headers.includes(k)) throw new Error(`注文明細に見出し『${k}』がない`);
  }
  return headers.map((h) => values[h] ?? '');
}

/** 既存の gas に、注文を受けるのに要るタブを足す（タブの名前と見出しは定義 TABS から取る） */
export function addOrderTabs(gas: Gas, options: OrderTabsOptions = {}): void {
  const catalog = options.catalog ?? orderCatalog();
  const json = JSON.stringify(catalog);
  const parts = splitIntoCells(json);
  const settings =
    options.rawServerSettings ?? JSON.stringify({ notifyEmail: options.notifyEmail ?? OWNER_MAIL });
  gas.addTab(
    '_公開データ',
    parts.map((p, i) => (i === 0 ? [p, catalog.version, catalog.publishedAt, settings] : [p])),
  );
  gas.addTab('DB', [headersOf('DB'), ...(options.dbRows ?? [])]);
  gas.addTab('注文明細', [headersOf('注文明細'), ...(options.lineRows ?? [])]);
  if (options.errorLog !== null) {
    gas.addTab('_記録', [headersOf('_記録'), ...(options.errorLog ?? [])]);
  }
  if (options.draftSettings) {
    gas.addTab('設定', [['設定名', '値', '説明', '更新番号'], ...options.draftSettings]);
  }
}

/** テストダブルの GAS と、注文を受けるのに要るタブ。記録は空にして返す */
export function orderBook(options: OrderTabsOptions = {}): Gas {
  const gas = installGas();
  gas.addTab('シート1');
  addOrderTabs(gas, options);
  if (options.warmCache !== false) {
    const catalog = options.catalog ?? orderCatalog();
    putCatalogCache(CacheService.getScriptCache()!, JSON.stringify(catalog), catalog.version);
  }
  gas.resetRecords();
  return gas;
}

/** 通る注文。受け取り方法は手渡し、ケニア 100g。requestId は UUID（n を変えると別の注文になる） */
export function orderOf(overrides: Partial<OrderRequest> = {}): OrderRequest {
  return makeOrder({ systemVersion: SERVER_VERSION, requestId: uuidOf(1), ...overrides });
}

export const uuidOf = (n: number): string =>
  `123e4567-e89b-42d3-a456-${String(n).padStart(12, '0')}`;

/** 端末ID（UUID の形） */
export const DEVICE_ID = UUID;

/** ロックを取ってから外すまでの入れ子の深さの最大（1なら、入れ子にしていない） */
export function maxLockDepth(gas: Gas): number {
  let depth = 0;
  let max = 0;
  for (const e of gas.events) {
    if (e === 'lock:tryLock') max = Math.max(max, ++depth);
    if (e === 'lock:releaseLock') depth -= 1;
  }
  return max;
}

/** 書き込まれた行を、見出しをキーにした表示の文字で読む */
export const dbRows = (gas: Gas) => rowsOf(gas, 'DB');
export const lineRows = (gas: Gas) => rowsOf(gas, '注文明細');
export const errorRows = (gas: Gas) => rowsOf(gas, '_記録');

/** タブの見出しの列の番号（1始まり） */
export function columnOf(tab: string, header: string): number {
  const at = headersOf(tab).indexOf(header);
  if (at < 0) throw new Error(`${tab}に見出し『${header}』がない`);
  return at + 1;
}
