// 入口の返し方（docs/to-be/spec/loader.md §7、§8）。固定の文は texts.ts から出す。例外の文は出さない。
import type { AppApiRejectionCode } from '../shared/app-api';
import type { AdminRejection } from '../shared/admin-api';
import { describeError } from './codec';

/** 固定の文のページ。DEFAULT、題名 OUCA。 */
export function fixedPage(text: string): GoogleAppsScript.HTML.HtmlOutput {
  return HtmlService.createHtmlOutput(
    `<!DOCTYPE html><html><head><base target="_top"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><p>${text}</p></body></html>`,
  )
    .setTitle('OUCA')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

export const failedDetail = (stage: string, error: unknown): string =>
  `failed: ${stage} ${describeError(error)}`;

export const adminRejection = (
  code: 'NOT_OWNER' | 'NOT_SET_UP' | 'OUTDATED' | 'UNKNOWN_OP' | 'BAD_REQUEST' | 'FAILED',
  detail: string,
): string => JSON.stringify({ ok: false, code, detail } satisfies AdminRejection);

export type ApiEnvelope =
  | { ok: true; systemVersion: string; data: unknown }
  | { ok: false; systemVersion: string | null; code: AppApiRejectionCode; detail: string };

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
