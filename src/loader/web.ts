// Web アプリの経路の入口: doGet、doPost、予備の経路 getCatalog と placeOrder（docs/to-be/spec/loader.md §7.1〜§7.3）。
import { APP_API_OPS } from '../shared/app-api';
import type { AppApiRejectionCode } from '../shared/app-api';
import { recordFailure, stage } from './failure';
import { LOADER_TEXTS } from './texts';
import { createRun, openSavedSpreadsheet, readPointer, readProps } from './runtime';
import { fixedPage, isRecord, type ApiEnvelope } from './responses';

export function doGet(e?: unknown): unknown {
  try {
    const props = readProps();
    const spreadsheet = openSavedSpreadsheet(props);
    const pointer = readPointer(props);
    if (spreadsheet === null || pointer === null) return fixedPage(LOADER_TEXTS.pageNotSetUp);
    const run = createRun(props, spreadsheet, pointer);
    const doGetOfModule = run.method('doGet');
    const ctx = run.ctx();
    return stage('module.doGet', () => {
      const page = doGetOfModule(ctx, e) as GoogleAppsScript.HTML.HtmlOutput | null;
      if (!page || typeof page.setXFrameOptionsMode !== 'function') {
        throw new Error('not an HtmlOutput');
      }
      // ほかのサイトの中に表示させない（設計書 §3.3）
      page.setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
      return page;
    });
  } catch (error) {
    recordFailure('doGet', error);
    return fixedPage(LOADER_TEXTS.pageUnavailable);
  }
}

/** 本文を読む。読めなければ、どの欄が違うか。 */
function parseBody(contents: unknown): { body: Record<string, unknown> } | { bad: string } {
  if (typeof contents !== 'string') return { bad: 'body' };
  let body: unknown;
  try {
    body = JSON.parse(contents);
  } catch {
    return { bad: 'body' };
  }
  if (!isRecord(body)) return { bad: 'body' };
  if (typeof body.op !== 'string') return { bad: 'op' };
  return { body };
}

/** doPost と予備の経路の共通の処理。expectedOp があれば、本文の op がそれと同じでなければ BAD_REQUEST。 */
function handleApi(entry: string, contents: unknown, expectedOp: string | null): ApiEnvelope {
  let version: string | null = null;
  const reject = (code: AppApiRejectionCode, detail: string): ApiEnvelope => ({
    ok: false,
    systemVersion: version,
    code,
    detail,
  });
  try {
    const props = readProps();
    const spreadsheet = openSavedSpreadsheet(props);
    const pointer = readPointer(props);
    if (spreadsheet === null || pointer === null) return reject('NOT_SET_UP', 'not set up');
    const run = createRun(props, spreadsheet, pointer);
    version = run.active().version;
    const parsed = parseBody(contents);
    if ('bad' in parsed) return reject('BAD_REQUEST', `bad request: ${parsed.bad}`);
    const { body } = parsed;
    if (expectedOp !== null && body.op !== expectedOp) {
      return reject('BAD_REQUEST', 'bad request: op');
    }
    if (!(APP_API_OPS as readonly string[]).includes(body.op as string)) {
      return reject('UNKNOWN_OP', 'unknown op');
    }
    const api = run.method('api');
    const ctx = run.ctx();
    const data = stage('module.api', () => {
      const result = api(ctx, body);
      if (typeof JSON.stringify(result) !== 'string') throw new TypeError('not serializable');
      return result;
    });
    return { ok: true, systemVersion: version, data };
  } catch (error) {
    return reject('FAILED', recordFailure(entry, error));
  }
}

const contentsOf = (e: unknown): unknown =>
  isRecord(e) && isRecord(e.postData) ? e.postData.contents : undefined;

export function doPost(e?: unknown): GoogleAppsScript.Content.TextOutput {
  return ContentService.createTextOutput(
    JSON.stringify(handleApi('doPost', contentsOf(e), null)),
  ).setMimeType(ContentService.MimeType.JSON);
}

export function getCatalog(bodyJson?: unknown): string {
  const contents = bodyJson === undefined ? '{"op":"getCatalog"}' : bodyJson;
  return JSON.stringify(handleApi('getCatalog', contents, 'getCatalog'));
}

export function placeOrder(bodyJson?: unknown): string {
  return JSON.stringify(handleApi('placeOrder', bodyJson, 'placeOrder'));
}
