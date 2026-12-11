import { expect } from 'vitest';
// ローダーのテストが共有する補助。偽物の本体は test/fakes/gas.ts。
import type { Gas } from './gas';
import { makeBundle, moduleSource } from './gas';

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

/** doPost の返り値（TextOutput の偽物）の中身を読む */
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

export const MENU_FUNCTIONS = [
  'menuPublish_',
  'menuUpdate_',
  'menuRollback_',
  'menuExport_',
  'menuSetup_',
] as const;
