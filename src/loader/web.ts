// Web アプリの経路の入口: doGet、doPost、予備の経路 getCatalog と placeOrder（docs/to-be/spec/loader.md §7.1〜§7.3）。
import { APP_API_OPS } from '../shared/app-api';
import type { AppApiRejectionCode } from '../shared/app-api';
import { LOADER_TEXTS } from './texts';
import { createRun, openSavedSpreadsheet, readPointer, readProps } from './runtime';
import { failedDetail, fixedPage, isRecord, type ApiEnvelope } from './responses';

export function doGet(e?: unknown): unknown {
  try {
    const props = readProps();
    const spreadsheet = openSavedSpreadsheet(props);
    const pointer = readPointer(props);
    if (spreadsheet === null || pointer === null) return fixedPage(LOADER_TEXTS.pageNotSetUp);
    const run = createRun(props, spreadsheet, pointer);
    const module = run.module();
    if (typeof module.doGet !== 'function') throw new Error('doGet is missing');
    const page = module.doGet(run.ctx(), e);
    if (
      typeof page !== 'object' ||
      page === null ||
      typeof page.setXFrameOptionsMode !== 'function'
    ) {
      throw new Error('not an HtmlOutput');
    }
    // ほかのサイトの中に表示させない（設計書 §3.3）
    page.setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
    return page;
  } catch {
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
function handleApi(contents: unknown, expectedOp: string | null): ApiEnvelope {
  let version: string | null = null;
  let stage = 'props';
  const reject = (code: AppApiRejectionCode, detail: string): ApiEnvelope => ({
    ok: false,
    systemVersion: version,
    code,
    detail,
  });
  try {
    const props = readProps();
    stage = 'open';
    const spreadsheet = openSavedSpreadsheet(props);
    const pointer = readPointer(props);
    if (spreadsheet === null || pointer === null) return reject('NOT_SET_UP', 'not set up');
    const run = createRun(props, spreadsheet, pointer);
    stage = 'bundle';
    version = run.active().version;
    stage = 'request';
    const parsed = parseBody(contents);
    if ('bad' in parsed) return reject('BAD_REQUEST', `bad request: ${parsed.bad}`);
    const { body } = parsed;
    if (expectedOp !== null && body.op !== expectedOp) {
      return reject('BAD_REQUEST', 'bad request: op');
    }
    if (!(APP_API_OPS as readonly string[]).includes(body.op as string)) {
      return reject('UNKNOWN_OP', 'unknown op');
    }
    stage = 'module.eval';
    const module = run.module();
    if (typeof module.api !== 'function') throw new Error('api is missing');
    stage = 'module.api';
    const data = module.api(run.ctx(), body);
    if (typeof JSON.stringify(data) !== 'string') throw new TypeError('not serializable');
    return { ok: true, systemVersion: version, data };
  } catch (error) {
    return reject('FAILED', failedDetail(stage, error));
  }
}

const contentsOf = (e: unknown): unknown =>
  isRecord(e) && isRecord(e.postData) ? e.postData.contents : undefined;

export function doPost(e?: unknown): GoogleAppsScript.Content.TextOutput {
  let response: ApiEnvelope;
  try {
    response = handleApi(contentsOf(e), null);
  } catch (error) {
    response = {
      ok: false,
      systemVersion: null,
      code: 'FAILED',
      detail: failedDetail('doPost', error),
    };
  }
  return ContentService.createTextOutput(JSON.stringify(response)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

export function getCatalog(bodyJson?: unknown): string {
  const contents = bodyJson === undefined ? '{"op":"getCatalog"}' : bodyJson;
  return JSON.stringify(handleApi(contents, 'getCatalog'));
}

export function placeOrder(bodyJson?: unknown): string {
  return JSON.stringify(handleApi(bodyJson, 'placeOrder'));
}
