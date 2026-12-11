// 管理画面の API の入口: adminCall、adminUpload（docs/to-be/spec/loader.md §7.4、§7.5）。
import { LOADER_OPS, UPLOAD_FIELDS } from '../shared/admin-api';
import type { LoaderOp } from '../shared/admin-api';
import { isOwnerOf, sessionEmail } from './auth';
import {
  LAST_UPDATED_AT_PROPERTY,
  STOPPED_AT_PROPERTY,
  createRun,
  openSavedSpreadsheet,
  readPointer,
  readProps,
  type Run,
} from './runtime';
import { adminRejection, failedDetail, isRecord } from './responses';

const LAST_UPDATED_AT_FORM = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+09:00$/;

function getSystemVersion(run: Run): unknown {
  const active = run.active();
  const lastUpdatedAt = run.props[LAST_UPDATED_AT_PROPERTY];
  const stoppedAt = run.props[STOPPED_AT_PROPERTY];
  return {
    systemVersion: active.version,
    activeSlot: run.pointer.slot,
    canRollback: run.prevReadable(),
    usingInitialCode: active.usingInitialCode,
    lastUpdatedAt:
      typeof lastUpdatedAt === 'string' && LAST_UPDATED_AT_FORM.test(lastUpdatedAt)
        ? lastUpdatedAt
        : null,
    stoppedAt: typeof stoppedAt === 'string' && stoppedAt !== '' ? stoppedAt : null,
  };
}

/** ローダーの処理。更新と戻しの中身は T4-7（#32）が作る。それまでは例外として扱い、FAILED になる。 */
function runLoaderOp(op: LoaderOp, run: Run): unknown {
  if (op === 'getSystemVersion') return getSystemVersion(run);
  throw new Error(`${op} is not available yet`);
}

/** 共通の手順（1〜4）の後に、kind ごとの処理を呼ぶ。例外は FAILED にする。 */
function handleAdmin(
  kind: 'call' | 'upload',
  arg: unknown,
  next: (run: Run, setStage: (s: string) => void) => string,
): string {
  let stage = 'auth';
  try {
    const email = sessionEmail();
    if (email === null) return adminRejection('NOT_OWNER', 'not owner');
    stage = 'props';
    const props = readProps();
    stage = 'open';
    const spreadsheet = openSavedSpreadsheet(props);
    if (spreadsheet === null) return adminRejection('NOT_SET_UP', 'not set up');
    if (!isOwnerOf(spreadsheet, email)) return adminRejection('NOT_OWNER', 'not owner');
    const pointer = readPointer(props);
    if (pointer === null) return adminRejection('NOT_SET_UP', 'not set up');
    return next(createRun(props, spreadsheet, pointer), (s) => {
      stage = s;
    });
  } catch (error) {
    return adminRejection('FAILED', failedDetail(`${kind}.${stage}`, error));
  }
}

/** 呼び出した後の返り値（ok が真偽の値のオブジェクト）を JSON の文字列にする。 */
function serializeResponse(response: unknown): string {
  if (!isRecord(response) || typeof response.ok !== 'boolean') {
    throw new TypeError('bad module response');
  }
  const json = JSON.stringify(response);
  if (typeof json !== 'string') throw new TypeError('not serializable');
  return json;
}

export function adminCall(json?: unknown): string {
  return handleAdmin('call', json, (run, setStage) => {
    setStage('request');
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
      setStage(`loader.${op}`);
      return JSON.stringify({ ok: true, data: runLoaderOp(op as LoaderOp, run) });
    }
    if (typeof request.systemVersion !== 'string' || !isRecord(request.args)) {
      return adminRejection('BAD_REQUEST', 'bad request: args');
    }
    setStage('bundle');
    if (request.systemVersion !== run.active().version) {
      return adminRejection('OUTDATED', 'outdated');
    }
    setStage('module.eval');
    const module = run.module();
    if (!Array.isArray(module.adminOps)) throw new Error('adminOps is missing');
    if (!module.adminOps.includes(op)) return adminRejection('UNKNOWN_OP', 'unknown op');
    if (typeof module.admin !== 'function') throw new Error('admin is missing');
    setStage('module.admin');
    return serializeResponse(module.admin(run.ctx(), request));
  });
}

export function adminUpload(form?: unknown): string {
  return handleAdmin('upload', form, (run, setStage) => {
    setStage('request');
    if (!isRecord(form)) return adminRejection('BAD_REQUEST', 'bad request: form');
    const op = form[UPLOAD_FIELDS.op];
    const systemVersion = form[UPLOAD_FIELDS.systemVersion];
    if (typeof op !== 'string' || typeof systemVersion !== 'string') {
      return adminRejection('BAD_REQUEST', 'bad request: form');
    }
    setStage('bundle');
    if (systemVersion !== run.active().version) return adminRejection('OUTDATED', 'outdated');
    setStage('module.eval');
    const module = run.module();
    if (!Array.isArray(module.uploadOps)) throw new Error('uploadOps is missing');
    if (!module.uploadOps.includes(op)) return adminRejection('UNKNOWN_OP', 'unknown op');
    if (typeof module.upload !== 'function') throw new Error('upload is missing');
    setStage('module.upload');
    return serializeResponse(module.upload(run.ctx(), op, form));
  });
}
