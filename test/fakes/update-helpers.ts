// システムを更新と前のバージョンに戻す（T4-7。#32）のテストが共有する補助。テストダブルの本体は test/fakes/gas.ts。
import {
  encodePointer,
  parseSlotHeader,
  type ActivePointer,
  type Slot,
} from '../../src/loader/codec';
import * as loader from '../../src/loader/main';
import { SETUP_CHECK_TABS } from '../../src/loader/setup-tabs';
import { installGas, makeBundle, moduleSource, type Gas, type GasOptions } from './gas';
import { adminJson, parse } from './loader-helpers';

export const OLD = '1.2.0';
export const NEW = '1.3.0';
export const ACTIVE = 'OUCA_L_ACTIVE_BUNDLE';
export const STOPPED = 'OUCA_L_STOPPED_AT';
export const LAST_UPDATED = 'OUCA_L_LAST_UPDATED_AT';
export const NEEDS_REPUBLISH = 'OUCA_M_NEEDS_REPUBLISH';
/** 固定の取得先（Issue のシナリオ「取得先は固定の URL だけになる」の値） */
export const RELEASE_URL =
  'https://github.com/yuk-wq/ouca/releases/latest/download/ouca-bundle.json';

// ---------------------------------------------------------------------------
// モジュールのコード。align と republish が、テストの置いた旗に従う（モジュールは、ローダーと同じ実行の globalThis を読める）
// ---------------------------------------------------------------------------

export type Flags = {
  /** 工程の中で例外を出す工程 */
  fail?: 'align' | 'republish';
  /** align の中で呼ぶ（同じ実行の中の入れ子の操作を再現する） */
  onAlign?: () => void;
  /** align が返す値 */
  align?: unknown;
  /** republish が返す値 */
  republish?: unknown;
  /** 呼ばれた順に残る記録（`<タグ>:align`、`<タグ>:republish`） */
  calls: string[];
};
const holder = globalThis as unknown as { __T47?: Flags };
export const flags = (): Flags => (holder.__T47 ??= { calls: [] });
export const resetFlags = (): void => {
  delete holder.__T47;
};

/** 旗を読む align と republish を持つモジュール。tag で、どのバンドルのコードが呼ばれたかを見分ける */
export const updatableModule = (tag: string): string =>
  moduleSource({
    align: `() => {
      const f = globalThis.__T47;
      f.calls.push(${JSON.stringify(tag)} + ':align');
      if (f.fail === 'align') throw new Error('boom secret@example.com');
      if (f.onAlign) f.onAlign();
      return f.align ?? { type: 'done' };
    }`,
    setup: '() => undefined',
    menu: '() => undefined',
    api: '(ctx) => ({ version: ctx.systemVersion })',
    adminOps: '["getHome"]',
    admin: '(ctx) => ({ ok: true, data: { version: ctx.systemVersion } })',
    republish: `() => {
      const f = globalThis.__T47;
      f.calls.push(${JSON.stringify(tag)} + ':republish');
      if (f.fail === 'republish') throw new Error('boom secret@example.com');
      return f.republish ?? 'done';
    }`,
  });

// ---------------------------------------------------------------------------
// スプレッドシートの用意
// ---------------------------------------------------------------------------

export type UpdateBookOptions = {
  /** 今の保存場所 A のバンドルのバージョン。既定は OLD */
  current?: string;
  /** 最新のリリースのバージョン。既定は NEW */
  latest?: string;
  currentCode?: string;
  latestCode?: string;
  latestNotes?: string;
  gasOptions?: GasOptions;
};

/**
 * 初期設定が済んで、保存場所 A（id-a）の OLD を稼働中にしたスプレッドシート。判定に含むタブがすべてある。
 * 最新のリリースは NEW。呼び出しの記録は空にしてある。C1 にも同じ指定を書いてある。
 */
export function updateBook(o: UpdateBookOptions = {}): Gas {
  resetFlags();
  flags();
  const gas = installGas(o.gasOptions);
  for (const name of SETUP_CHECK_TABS) gas.addTab(name, [[`${name}の見出し`]]);
  gas.setUp(
    makeBundle({ version: o.current ?? OLD, code: o.currentCode ?? updatableModule('old') }),
    {
      id: 'id-a',
      slot: 'A',
    },
  );
  gas.setPointerCell(`|${encodePointer({ slot: 'A', id: 'id-a', prev: null })}`);
  gas.config.fetchResponse = {
    code: 200,
    body: JSON.stringify(
      makeBundle({
        version: o.latest ?? NEW,
        code: o.latestCode ?? updatableModule('new'),
        notes: o.latestNotes ?? '絞り込みの見た目を変更しました',
      }),
    ),
  };
  gas.resetRecords();
  return gas;
}

/** 最新のリリースとして返すバンドルを、変えて置く */
export function setRelease(
  gas: Gas,
  o: { version?: string; code?: string; notes?: string; raw?: string } = {},
): void {
  gas.config.fetchResponse = {
    code: 200,
    body:
      o.raw ??
      JSON.stringify(
        makeBundle({
          version: o.version ?? NEW,
          code: o.code ?? updatableModule('new'),
          notes: o.notes ?? '',
        }),
      ),
  };
}

// ---------------------------------------------------------------------------
// ローダーの処理の呼び出し
// ---------------------------------------------------------------------------

export const callOp = (op: string, args: unknown = {}) =>
  parse(loader.adminCall(adminJson(op, args, null)));
export const checkUpdate = () => callOp('checkSystemUpdate');
export const applyUpdate = (expectedVersion: string = NEW) =>
  callOp('applySystemUpdate', { expectedVersion });
export const rollbackOp = () => callOp('rollbackSystem');
export const getVersion = () => callOp('getSystemVersion');

// ---------------------------------------------------------------------------
// 読み取り
// ---------------------------------------------------------------------------

export const pointerOf = (gas: Gas): ActivePointer =>
  JSON.parse(gas.properties()[ACTIVE]!) as ActivePointer;
export const slotInfo = (gas: Gas, slot: Slot) => {
  const header = parseSlotHeader(gas.readColumn(slot)[0]);
  return header === null ? null : { id: header.id, version: header.version };
};
/** 書いたものがないこと: タブの中身（_コード を含む）とスクリプトのプロパティが同じ */
export const stateOf = (gas: Gas) => gas.snapshot();
/** events の中の、パターンに合う最初の位置（なければ -1） */
export const at = (gas: Gas, pattern: RegExp): number =>
  gas.events.findIndex((e) => pattern.test(e));
/** events の中の、パターンに合う最後の位置（なければ -1） */
export const lastAt = (gas: Gas, pattern: RegExp): number =>
  gas.events.map((e) => pattern.test(e)).lastIndexOf(true);
export const fill = (template: string, values: Record<string, string>): string =>
  Object.entries(values).reduce(
    (text, [key, value]) => text.replaceAll(`{${key}}`, value),
    template,
  );
