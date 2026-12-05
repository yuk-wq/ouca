// T1-7 画面の純粋な関数。DOM と通信は main.ts と entry.ts に置く。
// 事実の名前と値の形は、サーバー（gas/T17Logic.js）と同じにする（test/wiring.test.ts が一覧を比べる）。

export const LISTS = {
  ops: ['version', 'ping', 'ping-json', 'caught', 'throw', 'report', 'summary'],
  facts: ['ua', 'call', 'storage.save', 'storage.load', 'entry.load'],
  devices: ['ios-safari', 'ios-chrome', 'ios-line', 'pc-chrome', 'other'],
  callValues: ['ok', 'echo-mismatch', 'not-json', 'http-error', 'network-error'],
};

export type DeviceKind = 'ios-safari' | 'ios-chrome' | 'ios-line' | 'pc-chrome' | 'other';
export type VisitKind = 'reload' | 'reopen' | 'unknown';

// report で送る1つの事実。サーバーの t17CheckFacts_ が受け付ける形
export interface Fact {
  device: string;
  build: string;
  rid: string;
  op: string;
  fact: string;
  value: string;
  detail: string;
}
export interface FactContext {
  device: string;
  build: string;
  rid: string;
}

// ping と ping-json で送る文字列。日本語、絵文字、</script>、改行、U+2028 を含める
export const PING_TEXT = `あいう こんにちは😀 </script>\n行2 ${String.fromCharCode(0x2028)} end`;

export function deviceKind(ua: string): DeviceKind {
  if (/iPhone/.test(ua)) {
    if (/Line\//.test(ua)) return 'ios-line';
    if (/CriOS\//.test(ua)) return 'ios-chrome';
    if (/FxiOS\/|EdgiOS\//.test(ua)) return 'other';
    if (/Version\/[\d.]+.*Safari\//.test(ua)) return 'ios-safari';
    return 'other';
  }
  if (/Chrome\//.test(ua) && !/Edg\/|OPR\/|iPad|Android/.test(ua)) return 'pc-chrome';
  return 'other';
}

// URL のホスト名だけを返す。読めなければ空
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

const errorName = (err: unknown): string =>
  err && typeof err === 'object' && typeof (err as { name?: unknown }).name === 'string'
    ? (err as { name: string }).name
    : 'Error';
const errorMessage = (err: unknown): string =>
  err && typeof err === 'object' && typeof (err as { message?: unknown }).message === 'string'
    ? (err as { message: string }).message
    : String(err);

export interface CallArgs extends FactContext {
  op: string;
  // ページを開いてからの通信の順番（入口のページの version が 1）
  n: number;
  ms: number;
  // ping と ping-json で送った文字列。caught と throw は渡さない
  sent?: string;
  response?: {
    status: number;
    type: string;
    redirected: boolean;
    url: string;
    contentType: string;
  };
  bodyText?: string;
  error?: { name: string; message: string };
}

// 通信の結果から、call の事実を作る
export function callFact(a: CallArgs): Fact {
  const detail: Record<string, unknown> = { n: a.n, ms: a.ms };
  let value = 'ok';
  if (a.error) {
    value = 'network-error';
    detail.error = `${a.error.name}: ${a.error.message}`.slice(0, 200);
  } else if (a.response) {
    const r = a.response;
    detail.status = r.status;
    detail.type = r.type;
    detail.redirected = r.redirected;
    detail.host = hostOf(r.url);
    detail.contentType = r.contentType.slice(0, 100);
    const body = a.bodyText ?? '';
    let parsed: unknown;
    let readable = true;
    try {
      parsed = JSON.parse(body);
    } catch {
      readable = false;
    }
    if (r.status < 200 || r.status >= 300) value = 'http-error';
    else if (!readable) value = 'not-json';
    else if (
      (a.op === 'ping' || a.op === 'ping-json') &&
      (parsed as { echo?: unknown } | null)?.echo !== a.sent
    ) {
      value = 'echo-mismatch';
    }
    if (readable && parsed && typeof (parsed as { serverMs?: unknown }).serverMs === 'number') {
      detail.serverMs = (parsed as { serverMs: number }).serverMs;
    }
    if (!readable || value === 'http-error') detail.bodyHead = body.slice(0, 300);
  }
  return {
    device: a.device,
    build: a.build,
    rid: a.rid,
    op: a.op,
    fact: 'call',
    value,
    detail: JSON.stringify(detail),
  };
}

export function uaFact(a: { build: string; rid: string; ua: string }): Fact {
  const device = deviceKind(a.ua);
  return {
    device,
    build: a.build,
    rid: a.rid,
    op: '',
    fact: 'ua',
    value: device,
    detail: a.ua.slice(0, 200),
  };
}

const TOKEN_KEY = 't17-token';
interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

// localStorage を取り出す処理も関数で渡す（読むだけで例外になる環境がある）
export function saveFact(ctx: FactContext, getStorage: () => StorageLike, token: string): Fact {
  let value: string;
  try {
    getStorage().setItem(TOKEN_KEY, token);
    value = `saved:${token}`;
  } catch (err) {
    value = `unavailable:${errorName(err)}`;
  }
  return { ...ctx, op: '', fact: 'storage.save', value, detail: '' };
}

export function loadFact(ctx: FactContext, getStorage: () => StorageLike, visit: VisitKind): Fact {
  let value: string;
  try {
    const got = getStorage().getItem(TOKEN_KEY);
    value = got === null ? 'none' : `found:${got}`;
  } catch (err) {
    value = `unavailable:${errorName(err)}`;
  }
  return { ...ctx, op: '', fact: 'storage.load', value, detail: visit };
}

export function entryFact(
  ctx: FactContext,
  a: { ok: boolean; path: string; withV: boolean },
): Fact {
  return {
    ...ctx,
    op: '',
    fact: 'entry.load',
    value: a.ok ? 'ok' : 'error',
    detail: `${a.path} v=${a.withV ? 'yes' : 'no'}`,
  };
}

const VISIT_MARK_KEY = 't17-session-mark';

// sessionStorage の印で、再読み込みか開き直しかを見分ける（T1-4 と同じ）
export function detectVisitKind(getSession: () => StorageLike): VisitKind {
  try {
    const session = getSession();
    const mark = session.getItem(VISIT_MARK_KEY);
    session.setItem(VISIT_MARK_KEY, '1');
    return mark !== null ? 'reload' : 'reopen';
  } catch {
    return 'unknown';
  }
}

export function newRid(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return 'r-' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// バージョンのパス。v1〜v99 だけを受け付ける
export function versionScriptPath(v: unknown): string | null {
  if (typeof v !== 'string' || !/^v[1-9][0-9]?$/.test(v)) return null;
  return `/${v}/probe.js`;
}

export { errorName, errorMessage };
