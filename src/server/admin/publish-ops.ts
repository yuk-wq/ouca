// 管理画面の公開とホームの操作（T4-12。#163。docs/to-be/spec/admin-api.md §5.2、§5.5）。
// 公開の中心の処理（検証、Catalog の組み立て、書き込み）は T4-2 の preparePublish と commitPublish を呼び、別の検証を持たない。
// 判断と変換は publish-changes.ts と home.ts の純粋関数に置く。
import type { ModuleContext } from '../../loader/contract';
import type { AdminRejection, ModuleOpMap } from '../../shared/admin-api';
import { assignMissingIds } from '../../shared/menu/ids';
import { readMenuSheets } from '../../shared/menu/read';
import type { Catalog, PublishedServerSettings } from '../../shared/types';
import { collectRawMenuSheets } from '../publish/collect';
import { NEEDS_REPUBLISH_PROPERTY } from '../publish/needs-republish';
import { readPublishedJson, upgradedCatalog } from '../catalog/get-catalog';
import { commitPublish, preparePublish, type PublishClock } from '../publish/publish';
import { formatPublishedAt, randomSuffix } from '../publish/version';
import { readTable } from '../sheets/io';
import {
  ERROR_LOG_TAB,
  MENU_TABS,
  ORDERS_TAB,
  PUBLISHED_DATA_CELLS,
  PUBLISHED_DATA_TAB,
  SETTING_ROWS,
  TABS,
  normalizeHeader,
} from '../sheets/schema';
import { LOCK_WAIT_MS, badRequest, busy, fillEmptyIdsLocked, invalid, type OpResult } from './base';
import { homeCounts } from './home';
import { writeLocked } from './locked-write';
import { draftHashInput, publishChanges, toHex } from './publish-changes';

type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;
type Data<Op extends keyof ModuleOpMap> = ModuleOpMap[Op]['data'];

const draftChanged = (): AdminRejection => ({
  ok: false,
  code: 'DRAFT_CHANGED',
  detail: 'draft changed',
});

const clockOf = (now: Date): PublishClock => ({
  now,
  suffix: randomSuffix(Math.random),
  random: Math.random,
});

/** 下書きを表す値。公開する内容（Catalog と PublishedServerSettings）の SHA-256 を、小文字の16進64字にしたもの。 */
const hashOf = (catalog: Catalog, serverSettings: PublishedServerSettings): string =>
  toHex(
    Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      draftHashInput(catalog, serverSettings),
      Utilities.Charset.UTF_8,
    ),
  );

/** 空の ID があれば、短いロックの中で振る。取れなければ false。 */
function fillEmptyIds(spreadsheet: Spreadsheet): boolean {
  const sheets = readMenuSheets(collectRawMenuSheets(spreadsheet));
  if (assignMissingIds(sheets, Math.random).length === 0) return true;
  return writeLocked(LockService.getScriptLock(), LOCK_WAIT_MS, () =>
    fillEmptyIdsLocked(spreadsheet),
  ).ok;
}

/**
 * 公開中の内容。`_公開データ` の A 列と D1 を、キャッシュでなくシートから読む。公開前は null。
 * D1 が空か、JSON として読めないときは serverSettings を null にする（例外にしない）。
 */
function readPublished(
  spreadsheet: Spreadsheet,
): { catalog: Catalog; serverSettings: PublishedServerSettings | null } | null {
  const json = readPublishedJson(spreadsheet);
  if (json === '') return null;
  const catalog = upgradedCatalog(json);
  const cell = spreadsheet
    .getSheetByName(PUBLISHED_DATA_TAB)!
    .getRange(PUBLISHED_DATA_CELLS.serverSettings)
    .getValue();
  try {
    const settings = JSON.parse(String(cell)) as Partial<PublishedServerSettings> | null;
    const ok = typeof settings?.notifyEmail === 'string';
    return { catalog, serverSettings: ok ? (settings as PublishedServerSettings) : null };
  } catch {
    return { catalog, serverSettings: null };
  }
}

/** 変更点の確認。空の ID を振るほかは何も書かない。 */
export function previewPublish(
  ctx: ModuleContext,
  now: Date = new Date(),
): OpResult<Data<'previewPublish'>> {
  if (!fillEmptyIds(ctx.spreadsheet)) return busy();
  const prepared = preparePublish(ctx.spreadsheet, clockOf(now));
  if (prepared.type === 'invalid') return invalid(prepared.errors);
  return {
    ok: true,
    data: {
      draftHash: hashOf(prepared.catalog, prepared.serverSettings),
      changes: publishChanges(readPublished(ctx.spreadsheet)?.catalog ?? null, prepared.catalog),
    },
  };
}

/** 公開前のプレビュー用に、下書きから作った Catalog を返す。空の ID を振るほかは何も書かない。 */
export function getDraftCatalog(
  ctx: ModuleContext,
  now: Date = new Date(),
): OpResult<Data<'getDraftCatalog'>> {
  if (!fillEmptyIds(ctx.spreadsheet)) return busy();
  const prepared = preparePublish(ctx.spreadsheet, clockOf(now));
  if (prepared.type === 'invalid') return invalid(prepared.errors);
  return {
    ok: true,
    data: {
      catalog: { ...prepared.catalog, version: 'draft', publishedAt: formatPublishedAt(now) },
    },
  };
}

/** 公開。準備、下書きの照合、書き込みの順。照合に使った準備の結果をそのまま書き込みに渡す。 */
export function publish(
  ctx: ModuleContext,
  args: unknown,
  now: Date = new Date(),
): OpResult<Data<'publish'>> {
  const draftHash = (args as { draftHash?: unknown } | null)?.draftHash;
  if (typeof draftHash !== 'string') return badRequest('draftHash');
  const prepared = preparePublish(ctx.spreadsheet, clockOf(now));
  if (prepared.type === 'invalid') return invalid(prepared.errors);
  if (hashOf(prepared.catalog, prepared.serverSettings) !== draftHash) return draftChanged();
  const result = commitPublish(ctx.spreadsheet, prepared, LockService.getScriptLock());
  if (!result.ok) return result.code === 'BUSY' ? busy() : draftChanged();
  return {
    ok: true,
    data: {
      publishedAt: result.value.publishedAt,
      catalogVersion: result.value.catalogVersion,
      productCount: result.value.products,
    },
  };
}

export const headerOf = (tab: string, field: string): string => {
  const header = TABS.find((t) => t.name === tab)?.columns.find((c) => c.field === field)?.header;
  if (header === undefined) throw new Error(`${tab}タブの定義に ${field} の列がありません`);
  return normalizeHeader(header);
};

/** タブの行を、見出しの文字をキーにした表示の文字で読む。タブがなければ空。 */
export function rowsOf(spreadsheet: Spreadsheet, tab: string): Record<string, string>[] {
  const sheet = spreadsheet.getSheetByName(tab);
  return sheet ? readTable(sheet).rows : [];
}

/** 桁区切りや通貨の書式のある数も読む（数字、小数点、マイナス以外を除く）。数にできなければ 0。 */
export const toNumber = (text: string | undefined): number => {
  const n = Number((text ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

/** ホームの表示。ロックを取らず、何も書かない。 */
export function getHome(ctx: ModuleContext, now: Date = new Date()): OpResult<Data<'getHome'>> {
  const spreadsheet = ctx.spreadsheet;
  const published = readPublished(spreadsheet);
  const prepared = preparePublish(spreadsheet, clockOf(now));
  // 受付中は、検証の誤りがあっても下書きの設定から読む（下書きを読むのは1回）
  const acceptingName = SETTING_ROWS.find((r) => r.field === 'accepting')?.name;
  const draftAccepting =
    prepared.type === 'ready'
      ? prepared.catalog.settings.accepting
      : readMenuSheets(prepared.raw).settings.rows.find((r) => r.name === acceptingName)?.value ===
        true;
  const hasUnpublishedChanges =
    published === null ||
    published.serverSettings === null ||
    prepared.type === 'invalid' ||
    hashOf(prepared.catalog, prepared.serverSettings) !==
      hashOf(published.catalog, published.serverSettings);
  const counts = homeCounts(
    {
      orders: rowsOf(spreadsheet, ORDERS_TAB).map((r) => ({
        status: r[headerOf(ORDERS_TAB, 'status')] ?? '',
        receivedAt: r[headerOf(ORDERS_TAB, 'receivedAt')] ?? '',
        total: toNumber(r[headerOf(ORDERS_TAB, 'total')]),
      })),
      errorLog: rowsOf(spreadsheet, ERROR_LOG_TAB).map((r) => ({
        at: r[headerOf(ERROR_LOG_TAB, 'at')] ?? '',
        kind: r[headerOf(ERROR_LOG_TAB, 'kind')] ?? '',
      })),
      customers: rowsOf(spreadsheet, MENU_TABS.customers).map((r) => ({
        confirmed: (r[headerOf(MENU_TABS.customers, 'confirmed')] ?? '').toUpperCase() === 'TRUE',
        reason: r[headerOf(MENU_TABS.customers, 'reason')] ?? '',
      })),
    },
    now,
  );
  return {
    ok: true,
    data: {
      systemVersion: ctx.systemVersion,
      needsRepublish:
        PropertiesService.getScriptProperties().getProperty(NEEDS_REPUBLISH_PROPERTY) !== null,
      draftAccepting,
      publishedAccepting: published?.catalog.settings.accepting ?? null,
      publishedAt: published?.catalog.publishedAt ?? null,
      hasUnpublishedChanges,
      ...counts,
    },
  };
}
