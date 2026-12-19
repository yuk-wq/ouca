// 初期設定のうち、GAS を呼ばない判断（docs/to-be/spec/loader.md §14.3、§14.4、§14.7）。
import { compareSystemVersions } from '../shared/version-compare';
import type { ActivePointer } from './codec';
import { SETUP_CHECK_TABS } from './setup-tabs';
import { LOADER_TEXTS } from './texts';

export type SpreadsheetShape =
  { shape: 'empty' } | { shape: 'copy' } | { shape: 'partial'; missing: string[] };

/** スプレッドシートにあるタブの名前から、形を分ける。足りないタブは、定義の並び */
export function classifySpreadsheet(tabNames: readonly string[]): SpreadsheetShape {
  const missing = SETUP_CHECK_TABS.filter((name) => !tabNames.includes(name));
  if (missing.length === 0) return { shape: 'copy' };
  if (missing.length === SETUP_CHECK_TABS.length) return { shape: 'empty' };
  return { shape: 'partial', missing };
}

export const setupPartialText = (missing: readonly string[]): string =>
  LOADER_TEXTS.setupPartial.replace('{足りないタブ}', missing.join('、'));

/** 読める保存場所の見出しから取った、id と version。読めなければ null */
export type SlotInfo = { id: string; version: string } | null;

export type PointerDecision = {
  from: 'property' | 'cell' | 'newest' | 'fetch';
  /** fetch のときは null（取得して書いた後に決まる） */
  pointer: ActivePointer | null;
};

/** 稼働中の保存場所を決める順（設計書 §2.14）。 */
export function decideActivePointer(input: {
  property: ActivePointer | null;
  cell: ActivePointer | null;
  slots: { A: SlotInfo; B: SlotInfo };
}): PointerDecision {
  const { property, cell, slots } = input;
  const points = (p: ActivePointer | null): p is ActivePointer =>
    p !== null && slots[p.slot]?.id === p.id;
  if (points(property)) return { from: 'property', pointer: property };
  if (points(cell)) return { from: 'cell', pointer: { slot: cell.slot, id: cell.id, prev: null } };
  const { A, B } = slots;
  if (A && B) {
    const slot = compareSystemVersions(B.version, A.version) > 0 ? 'B' : 'A';
    return { from: 'newest', pointer: { slot, id: slots[slot]!.id, prev: null } };
  }
  if (A) return { from: 'newest', pointer: { slot: 'A', id: A.id, prev: null } };
  if (B) return { from: 'newest', pointer: { slot: 'B', id: B.id, prev: null } };
  return { from: 'fetch', pointer: null };
}

export type ExecUrl = { kind: 'empty' } | { kind: 'invalid' } | { kind: 'ok'; url: string };

const EXEC_URL = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;

/** 貼った文字を確認する。前後の空白（全角を含む）を取り除く */
export function parseExecUrl(text: string): ExecUrl {
  const url = text.replace(/^[\s　]+|[\s　]+$/g, '');
  if (url === '') return { kind: 'empty' };
  return EXEC_URL.test(url) ? { kind: 'ok', url } : { kind: 'invalid' };
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 管理画面と復旧用のページの2つのリンクを持つ画面の HTML */
export function buildLinksHtml(url: string): string {
  const link = (page: string, label: string) =>
    `<p><a href="${escapeHtml(`${url}?page=${page}`)}" target="_blank" rel="noopener">${label}</a></p>`;
  return `${link('admin', '管理画面')}${link('recovery', '復旧用のページ')}<p>${escapeHtml(LOADER_TEXTS.setupLinksNote)}</p>`;
}
