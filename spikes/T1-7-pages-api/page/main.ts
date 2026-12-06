// 調べる画面。開くと自分で検証し、結果を画面に出し、doPost の report でサーバーに送る。
import {
  PING_TEXT,
  callFact,
  detectVisitKind,
  deviceKind,
  entryFact,
  errorMessage,
  errorName,
  loadFact,
  newRid,
  saveFact,
  uaFact,
  type Fact,
} from './probe';

declare const __T17_API_URL__: string;
declare const __T17_BUILD__: string;
declare const __T17_VERSION__: string;

const build = __T17_BUILD__;
const device = deviceKind(navigator.userAgent);
const pageRid = newRid();
const ctx = { device, build, rid: pageRid };
const app = document.getElementById('app') as HTMLElement;
let n = 1; // 入口のページの version が 1。この画面の通信は 2 から数える

function el(tag: string, text: string, parent: HTMLElement): HTMLElement {
  const e = document.createElement(tag);
  e.textContent = text;
  parent.appendChild(e);
  return e;
}

// 通信の結果を1つの事実にする。例外は値にする（止まらない）
async function call(
  op: string,
  contentType: string,
  extra: Record<string, unknown> = {},
  sent?: string,
): Promise<Fact> {
  const rid = newRid();
  n += 1;
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);
  try {
    const res = await fetch(__T17_API_URL__, {
      method: 'POST',
      headers: { 'Content-Type': contentType },
      body: JSON.stringify({ op, rid, ...extra }),
    });
    const bodyText = await res.text();
    return callFact({
      device,
      build,
      rid,
      op,
      n,
      ms: ms(),
      sent,
      response: {
        status: res.status,
        type: res.type,
        redirected: res.redirected,
        url: res.url,
        contentType: res.headers.get('Content-Type') ?? '',
      },
      bodyText,
    });
  } catch (err) {
    return callFact({
      device,
      build,
      rid,
      op,
      n,
      ms: ms(),
      sent,
      error: { name: errorName(err), message: errorMessage(err) },
    });
  }
}

// 応答を読めなくても、送った結果がサーバーに届くよう no-cors で送る
async function report(facts: Fact[]): Promise<boolean> {
  try {
    await fetch(__T17_API_URL__, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ op: 'report', facts }),
    });
    return true;
  } catch {
    return false;
  }
}

function render(facts: Fact[], notes: string[], parent: HTMLElement): void {
  parent.textContent = '';
  for (const t of notes) el('p', t, parent);
  const list = el('ul', '', parent);
  for (const f of facts) {
    el('li', `${f.fact} ${f.op} ${f.value} ${f.detail}`.replace(/\s+/g, ' ').trim(), list);
  }
}

async function run(): Promise<void> {
  app.textContent = '';
  const head = el('div', '', app);
  const body = el('div', '', app);
  const facts: Fact[] = [];
  const notes: string[] = [`バージョン ${__T17_VERSION__} / ビルド ${build} / 端末 ${device}`];
  const refresh = () => render(facts, notes, body);

  facts.push(uaFact({ build, rid: pageRid, ua: navigator.userAgent }));
  const visit = detectVisitKind(() => window.sessionStorage);
  facts.push(loadFact(ctx, () => window.localStorage, visit));
  const entry = window.__t17Entry;
  if (entry) {
    facts.push(...entry.facts);
    facts.push(entryFact(ctx, { ok: true, path: entry.load.path, withV: entry.load.withV }));
  }
  refresh();

  const sequence: [string, string, Record<string, unknown>, string | undefined][] = [
    ['ping', 'text/plain', { text: PING_TEXT }, PING_TEXT],
    ['ping', 'text/plain', { text: PING_TEXT }, PING_TEXT],
    ['ping', 'text/plain', { text: PING_TEXT }, PING_TEXT],
    ['ping', 'text/plain', { text: PING_TEXT }, PING_TEXT],
    ['ping', 'text/plain', { text: PING_TEXT }, PING_TEXT],
    ['caught', 'text/plain', {}, undefined],
    ['throw', 'text/plain', {}, undefined],
    ['ping-json', 'application/json', { text: PING_TEXT }, PING_TEXT],
  ];
  // 並べて送らず、順に送る
  for (const [op, ct, extra, sent] of sequence) {
    facts.push(await call(op, ct, extra, sent));
    refresh();
  }

  const pings = facts.filter((f) => f.fact === 'call' && f.op === 'ping');
  const readable = pings.length > 0 && pings.every((f) => f.value === 'ok');
  el('h1', readable ? '読めた' : '読めない', head);

  const sent = await report(facts);
  notes.push(sent ? 'report を送りました（応答は読めません）' : 'report を送れませんでした');
  el('h2', '完了', head);
  refresh();

  const button = el('button', '保存する', head) as HTMLButtonElement;
  button.onclick = () => {
    const token = newRid().slice(0, 12);
    const fact = saveFact({ ...ctx, rid: newRid() }, () => window.localStorage, token);
    facts.push(fact);
    void report([fact]);
    notes.push('タブを閉じ、アプリを終了してから、同じ URL を開き直してください');
    refresh();
  };
}

void run();
