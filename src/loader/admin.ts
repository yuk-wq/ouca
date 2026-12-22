// 管理画面の API の入口: adminCall、adminUpload（docs/to-be/spec/loader.md §7.4、§7.5）。
import { LOADER_OPS, UPLOAD_FIELDS } from '../shared/admin-api';
import type { LoaderOp } from '../shared/admin-api';
import { isOwnerOf, sessionEmail } from './auth';
import { isCodeUnreadable, recordFailure, stage } from './failure';
import {
  LAST_UPDATED_AT_PROPERTY,
  STOPPED_AT_PROPERTY,
  createRun,
  openSavedSpreadsheet,
  readPointer,
  readProps,
  type Run,
} from './runtime';
import { adminRejection, isRecord } from './responses';
import { applySystemUpdate, checkSystemUpdate, rollbackSystem } from './update-run';

const LAST_UPDATED_AT_FORM = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+09:00$/;

/** 稼働中のバンドルの見出しが読めないとき（CodeUnreadable）は、失敗にせず null。シートを読む処理の例外は失敗（§7.4） */
function activeVersion(run: Run): string | null {
  try {
    return run.active().version;
  } catch (error) {
    if (isCodeUnreadable(error)) return null;
    throw error;
  }
}

function getSystemVersion(run: Run): unknown {
  const lastUpdatedAt = run.props[LAST_UPDATED_AT_PROPERTY];
  const stoppedAt = run.props[STOPPED_AT_PROPERTY];
  const previousVersion = run.prevVersion();
  return {
    systemVersion: activeVersion(run),
    activeSlot: run.pointer.slot,
    canRollback: previousVersion !== null,
    previousVersion,
    lastUpdatedAt:
      typeof lastUpdatedAt === 'string' && LAST_UPDATED_AT_FORM.test(lastUpdatedAt)
        ? lastUpdatedAt
        : null,
    stoppedAt: typeof stoppedAt === 'string' && stoppedAt !== '' ? stoppedAt : null,
  };
}

function runLoaderOp(op: LoaderOp, run: Run, args: Record<string, unknown>): unknown {
  return stage(`loader.${op}`, () => {
    if (op === 'getSystemVersion') return getSystemVersion(run);
    if (op === 'checkSystemUpdate') return checkSystemUpdate(run);
    if (op === 'applySystemUpdate') {
      return applySystemUpdate(run.spreadsheet, {
        entry: 'adminCall',
        expectedVersion: args.expectedVersion as string,
        menuBundle: null,
      });
    }
    return rollbackSystem(run.spreadsheet, 'adminCall');
  });
}

/** 共通の手順（1〜4: 所有アカウント認証、保存した ID、稼働バンドルの指定）の後に handle を呼ぶ。例外は FAILED にする。 */
function handleAdmin(entry: string, handle: (run: Run) => string): string {
  try {
    const email = stage('auth', sessionEmail);
    if (email === null) return adminRejection('NOT_OWNER', 'not owner');
    const props = readProps();
    const spreadsheet = openSavedSpreadsheet(props);
    if (spreadsheet === null) return adminRejection('NOT_SET_UP', 'not set up');
    if (!stage('auth', () => isOwnerOf(spreadsheet, email))) {
      return adminRejection('NOT_OWNER', 'not owner');
    }
    const pointer = readPointer(props);
    if (pointer === null) return adminRejection('NOT_SET_UP', 'not set up');
    return handle(createRun(props, spreadsheet, pointer));
  } catch (error) {
    return adminRejection('FAILED', recordFailure(entry, error));
  }
}

/** 返り値（ok が真偽の値のオブジェクト）を JSON の文字列にする。 */
function serializeResponse(response: unknown): string {
  if (!isRecord(response) || typeof response.ok !== 'boolean') {
    throw new TypeError('bad module response');
  }
  const json = JSON.stringify(response);
  if (typeof json !== 'string') throw new TypeError('not serializable');
  return json;
}

export function adminCall(json?: unknown): string {
  return handleAdmin('adminCall', (run) => {
    if (typeof json !== 'string') return adminRejection('BAD_REQUEST', 'bad request: json');
    let request: unknown;
    try {
      request = JSON.parse(json);
    } catch {
      return adminRejection('BAD_REQUEST', 'bad request: json');
    }
    if (!isRecord(request)) return adminRejection('BAD_REQUEST', 'bad request: json');
    const op = request.op;
    if (typeof op !== 'string') return adminRejection('BAD_REQUEST', 'bad request: op');
    if ((LOADER_OPS as readonly string[]).includes(op)) {
      if (!isRecord(request.args)) return adminRejection('BAD_REQUEST', 'bad request: args');
      if (op === 'applySystemUpdate' && typeof request.args.expectedVersion !== 'string') {
        return adminRejection('BAD_REQUEST', 'bad request: args');
      }
      const data = runLoaderOp(op as LoaderOp, run, request.args) as { rejection?: string };
      if (data && data.rejection === 'BUSY') return adminRejection('BUSY', 'lock not acquired');
      if (data && data.rejection === 'NOT_SET_UP')
        return adminRejection('NOT_SET_UP', 'not set up');
      return JSON.stringify({ ok: true, data });
    }
    if (typeof request.systemVersion !== 'string' || !isRecord(request.args)) {
      return adminRejection('BAD_REQUEST', 'bad request: args');
    }
    if (request.systemVersion !== run.active().version) {
      return adminRejection('OUTDATED', 'outdated');
    }
    if (!run.list('adminOps').includes(op)) return adminRejection('UNKNOWN_OP', 'unknown op');
    const admin = run.method('admin');
    const ctx = run.ctx();
    return stage('module.admin', () => serializeResponse(admin(ctx, request)));
  });
}

export function adminUpload(form?: unknown): string {
  return handleAdmin('adminUpload', (run) => {
    if (!isRecord(form)) return adminRejection('BAD_REQUEST', 'bad request: form');
    const op = form[UPLOAD_FIELDS.op];
    const systemVersion = form[UPLOAD_FIELDS.systemVersion];
    if (typeof op !== 'string' || typeof systemVersion !== 'string') {
      return adminRejection('BAD_REQUEST', 'bad request: form');
    }
    if (systemVersion !== run.active().version) return adminRejection('OUTDATED', 'outdated');
    if (!run.list('uploadOps').includes(op)) return adminRejection('UNKNOWN_OP', 'unknown op');
    const upload = run.method('upload');
    const ctx = run.ctx();
    return stage('module.upload', () => serializeResponse(upload(ctx, op, form)));
  });
}
