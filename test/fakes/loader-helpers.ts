import { expect } from 'vitest';
// ローダーのテストが共有する補助。テストダブルの本体は test/fakes/gas.ts。
import type { Gas } from './gas';
import { ACTIVE_BUNDLE_PROPERTY, SPREADSHEET_ID_PROPERTY, makeBundle, moduleSource } from './gas';

/** テストの稼働中のシステムのバージョン */
export const V = '1.0.0';

/** 呼ばれた関数が呼び出しを残し、結果が見分けられるモジュールのコード */
export const FULL_MODULE = moduleSource({
  doGet: '(ctx, e) => HtmlService.createHtmlOutput("<p>module</p>").setTitle("m")',
  api: '(ctx, body) => ({ got: body })',
  adminOps: '["getHome"]',
  admin: '(ctx, request) => ({ ok: true, data: { echoed: request } })',
  uploadOps: '["uploadPhoto"]',
  upload: '(ctx, op, form) => ({ ok: true, data: { op } })',
  menu: '() => undefined',
  timer: '() => undefined',
});

/** 初期設定の済んだ状態にする（保存場所 A に、このコードのバンドルを書く） */
export function setUpWith(gas: Gas, code: string = FULL_MODULE, version: string = V) {
  return gas.setUp(makeBundle({ version, code }));
}

/** adminCall の引数（JSON の文字列） */
export const adminJson = (op: string, args: unknown = {}, systemVersion: string | null = V) =>
  JSON.stringify(systemVersion === null ? { op, args } : { op, systemVersion, args });

/** adminCall、doPost などの JSON の文字列の返り値を読む */
export function parse(value: unknown): Record<string, any> {
  expect(typeof value).toBe('string');
  return JSON.parse(value as string) as Record<string, any>;
}

/** doPost の返り値（TextOutput のテストダブル）の中身を読む */
export function parseOutput(output: unknown): Record<string, any> {
  const o = output as { getContent(): string; getMimeType(): string };
  return JSON.parse(o.getContent()) as Record<string, any>;
}

/** 所有アカウント認証が通らない状態の一覧（Issue #70 のシナリオの5つ） */
export const AUTH_FAILURES: [string, Partial<Gas['config']>][] = [
  ['(1) active が空', { activeEmail: '' }],
  ['(2) active と effective が違う', { effectiveEmail: 'other@example.com' }],
  [
    '(3) active が所有アカウントと違う',
    { activeEmail: 'editor@example.com', effectiveEmail: 'editor@example.com' },
  ],
  ['(4) getOwner() が null', { owner: null }],
  ['(5) 所有アカウントのメールアドレスが空', { owner: '' }],
  [
    '(6) active、effective、所有アカウントのメールアドレスの3つとも空の文字列',
    { activeEmail: '', effectiveEmail: '', owner: '' },
  ],
  [
    '(7) 大文字小文字だけが違う（完全な一致でない）',
    {
      activeEmail: 'owner@example.com',
      effectiveEmail: 'owner@example.com',
      owner: 'Owner@example.com',
    },
  ],
  ['(8) 所有アカウントのメールアドレスの後ろに空白がある', { owner: 'owner@example.com ' }],
  [
    '(9) active と effective の前に空白がある',
    { activeEmail: ' owner@example.com', effectiveEmail: ' owner@example.com' },
  ],
];

/**
 * 稼働中のバンドルの見出しが読めない状態の一覧（docs/to-be/spec/loader.md §5 の 3）。
 * 稼働バンドルの指定は保存場所 A の id-a を指す。どれも保存した ID と稼働バンドルの指定はある（初期設定の前ではない）。
 */
export const UNREADABLE_BUNDLE_STATES: { name: string; apply: (gas: Gas) => void }[] = [
  {
    name: '_コード タブがない',
    apply: (gas) => gas.setPointer({ slot: 'A', id: 'id-a', prev: null }),
  },
  {
    name: '見出しが壊れている',
    apply: (gas) => {
      gas.setColumn('A', ['|{broken']);
      gas.setPointer({ slot: 'A', id: 'id-a', prev: null });
    },
  },
  {
    name: '見出しが | で始まらない',
    apply: (gas) => {
      gas.setColumn('A', ['not a header']);
      gas.setPointer({ slot: 'A', id: 'id-a', prev: null });
    },
  },
  {
    name: '見出しの id が指定と違う',
    apply: (gas) => {
      gas.putSlot('A', makeBundle({ version: '1.2.3', code: FULL_MODULE }), 'id-other');
      gas.setPointer({ slot: 'A', id: 'id-a', prev: null });
    },
  },
  {
    name: '指す保存場所が空',
    apply: (gas) => {
      gas.putSlot('A', makeBundle({ version: '1.2.3', code: FULL_MODULE }), 'id-a');
      gas.setPointer({ slot: 'B', id: 'id-b', prev: null });
    },
  },
];

export const MENU_FUNCTIONS = [
  'menuPublish_',
  'menuUpdate_',
  'menuRollback_',
  'menuExport_',
  'menuSetup_',
] as const;

/**
 * 初期設定を済ませた状態（setUpWith の後）から、原因を1つだけ外す一覧（docs/to-be/spec/loader.md §7）。
 * notSetUp が false の行は対照（何も外さない）。その行が NOT_SET_UP にならないことを確かめて、
 * 全部の行が別の理由で通っていないことを見分ける。Web アプリの経路と adminCall、adminUpload は全部の原因で NOT_SET_UP になる。
 */
export const SETUP_STATES: { name: string; apply: (gas: Gas) => void; notSetUp: boolean }[] = [
  {
    name: '保存した ID がない',
    apply: (gas) => gas.deleteProperty(SPREADSHEET_ID_PROPERTY),
    notSetUp: true,
  },
  {
    name: 'openById が例外',
    apply: (gas) => {
      gas.config.openable = false;
    },
    notSetUp: true,
  },
  {
    name: 'openById が null',
    apply: (gas) => {
      gas.config.openable = 'null';
    },
    notSetUp: true,
  },
  { name: '稼働バンドルの指定がない', apply: (gas) => gas.setPointer(null), notSetUp: true },
  {
    name: '稼働バンドルの指定が JSON として読めない',
    apply: (gas) => gas.setProperty(ACTIVE_BUNDLE_PROPERTY, '{not json'),
    notSetUp: true,
  },
  {
    name: '稼働バンドルの指定の保存場所が A、B でない',
    apply: (gas) => gas.setProperty(ACTIVE_BUNDLE_PROPERTY, '{"slot":"C","id":"id-a","prev":null}'),
    notSetUp: true,
  },
  { name: '原因を外さない（対照）', apply: () => undefined, notSetUp: false },
];
