// 受付の停止と再開のテストが共有する補助（#273）。入口（admin、api、publishMenu）から、同じテストダブルのスプレッドシートを動かす。ダミーデータだけを使う。
import { vi } from 'vitest';
import type { ReceptionState } from '../../src/shared/admin-api';
import type { MenuSheets } from '../../src/shared/menu/types';
import type { Catalog, OrderResult, Reception } from '../../src/shared/types';
import * as mod from '../../src/server/module';
import { publishMenu } from '../../src/server/publish/publish';
import { SETTING_ROWS, TABS } from '../../src/server/sheets/schema';
import type { Gas } from '../fakes/gas';
import { setSetting } from './menu-fixtures';
import {
  CLOCK,
  CLOCK_LATER,
  PUBLISHED_DATA,
  beanId,
  bookWith,
  cellOf,
  eightBeans,
} from './publish-book';
import { ctxOf, seedRandom } from './sheet-book';

export const V = '1.0.0';
export const OPEN: Reception = { accepting: true, closedMessage: 'お休みです', notice: '' };
export const CLOSED: Reception = { ...OPEN, accepting: false };

/** 設定タブの受付の行の番号 */
export const rowOfSetting = (field: keyof Reception): number =>
  SETTING_ROWS.findIndex((s) => s.field === field) + 2;

const headersOf = (tab: string) => TABS.find((t) => t.name === tab)!.columns.map((c) => c.header);

export type BookOptions = {
  edit?: (sheets: MenuSheets) => void;
  /** 公開してから返すか。既定は公開する */
  publish?: boolean;
};

/** 受付中で、受付停止の文言が OPEN の下書き。既定は公開済み。記録は空にして返す */
export function receptionBook(options: BookOptions = {}): Gas {
  seedRandom();
  const sheets = eightBeans();
  setSetting(sheets, '受付中', OPEN.accepting);
  setSetting(sheets, '受付停止の文言', OPEN.closedMessage);
  setSetting(sheets, 'お知らせ', OPEN.notice);
  options.edit?.(sheets);
  const gas = bookWith(sheets);
  for (const tab of ['DB', '注文明細']) gas.addTab(tab, [headersOf(tab)]);
  if (options.publish !== false) publishMenu(ctxOf(V), CLOCK);
  gas.resetRecords();
  return gas;
}

export const call = (op: string, args: unknown = {}) =>
  mod.admin(ctxOf(V), { op, systemVersion: V, args });

/** 成功の data。拒否なら例外 */
export function dataOf<T>(op: string, args: unknown = {}): T {
  const res = call(op, args);
  if (!res.ok) throw new Error(`${op} が拒否された: ${res.code}`);
  return res.data as T;
}

export const reception = () => dataOf<ReceptionState>('getReception');

/** 画面の操作と同じく、読んだ更新番号を付けて、目的の状態を送る */
export function save(over: Partial<Reception>) {
  const { published: _published, revisions, ...now } = reception();
  return call('saveReception', { values: { ...now, ...over }, revisions });
}
export const stop = () => save({ accepting: false });
export const resume = () => save({ accepting: true });

export const getMenu = (): Catalog => mod.api(ctxOf(V), { op: 'getCatalog' }) as unknown as Catalog;

let orders = 0;
/** 画面が catalogVersion のメニューを開いて送る注文。呼ぶたびに別の requestId */
export function order(catalogVersion: string = getMenu().version): OrderResult {
  orders += 1;
  return mod.api(ctxOf(V), {
    op: 'placeOrder',
    order: {
      requestId: `123e4567-e89b-42d3-a456-${String(orders).padStart(12, '0')}`,
      systemVersion: V,
      catalogVersion,
      name: '佐藤',
      delivery: '手渡し',
      note: '',
      lines: [{ productId: beanId(1), grams: 100 }],
      favorites: [],
      deviceId: '',
    },
  }) as OrderResult;
}

const sheetOf = (name: string) => SpreadsheetApp.getActive()!.getSheetByName(name)!;

/** 設定タブの値を、管理画面を使わずに直接直す */
export const editSetting = (field: keyof Reception, value: unknown): void => {
  sheetOf('設定').getRange(rowOfSetting(field), 2).setValue(value);
};
export const settingCell = (gas: Gas, field: keyof Reception): string =>
  cellOf(gas, '設定', rowOfSetting(field), 2);
export const revisionCell = (gas: Gas, field: keyof Reception): string =>
  cellOf(gas, '設定', rowOfSetting(field), 4);

export const d1 = (gas: Gas): string => cellOf(gas, PUBLISHED_DATA, 1, 4);
export const setD1 = (text: string): void => {
  sheetOf(PUBLISHED_DATA).getRange('D1').setValue(text);
};
export const setA1 = (text: string): void => {
  sheetOf(PUBLISHED_DATA).getRange('A1').setValue(text);
};

/**
 * 公開の準備が済んで書き込みの前に、action を1回だけ動かす。
 * commitPublish に渡すロックを取り出す呼び出しは準備の後なので、そこに挟む。
 */
export function beforeCommit(action: () => void): void {
  const real = LockService.getScriptLock.bind(LockService);
  vi.spyOn(LockService, 'getScriptLock').mockImplementationOnce(() => {
    action();
    return real();
  });
}

/** 管理画面の公開（変更内容の確認の後に、公開） */
export function adminPublish() {
  const { draftHash } = dataOf<{ draftHash: string }>('previewPublish');
  return call('publish', { draftHash });
}
export const menuPublish = () => publishMenu(ctxOf(V), CLOCK_LATER);
