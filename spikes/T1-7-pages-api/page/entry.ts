// アプリの入口のページの JS。doPost の version を呼び、そのバージョンの JS を同じページに読み込む。
import {
  callFact,
  deviceKind,
  entryFact,
  errorMessage,
  errorName,
  newRid,
  versionScriptPath,
  type Fact,
} from './probe';

declare const __T17_API_URL__: string;
declare const __T17_BUILD__: string;

const device = deviceKind(navigator.userAgent);
const build = __T17_BUILD__;

declare global {
  interface Window {
    // 調べる画面（main.ts）が、入口のページの結果を引き継ぐ
    __t17Entry?: { facts: Fact[]; load: { path: string; withV: boolean } };
  }
}

async function callVersion(): Promise<{ fact: Fact; version: string }> {
  const rid = newRid();
  const t0 = performance.now();
  try {
    const res = await fetch(__T17_API_URL__, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ op: 'version', rid }),
    });
    const bodyText = await res.text();
    let version = '';
    try {
      version = String((JSON.parse(bodyText) as { version?: unknown }).version ?? '');
    } catch {
      version = '';
    }
    const fact = callFact({
      device,
      build,
      rid,
      op: 'version',
      n: 1,
      ms: Math.round(performance.now() - t0),
      response: {
        status: res.status,
        type: res.type,
        redirected: res.redirected,
        url: res.url,
        contentType: res.headers.get('Content-Type') ?? '',
      },
      bodyText,
    });
    return { fact, version };
  } catch (err) {
    const fact = callFact({
      device,
      build,
      rid,
      op: 'version',
      n: 1,
      ms: Math.round(performance.now() - t0),
      error: { name: errorName(err), message: errorMessage(err) },
    });
    return { fact, version: '' };
  }
}

// 読み込めなかったときは、調べる画面が動かないので、入口のページが report を送る
function reportFailure(facts: Fact[]): void {
  void fetch(__T17_API_URL__, {
    method: 'POST',
    mode: 'no-cors',
    headers: { 'Content-Type': 'text/plain' },
    body: JSON.stringify({ op: 'report', facts }),
  }).catch(() => undefined);
}

async function main(): Promise<void> {
  const status = document.getElementById('app');
  const say = (text: string) => {
    if (status) status.textContent = text;
  };
  say('読み込み中');
  const { fact, version } = await callVersion();
  const params = new URLSearchParams(location.search);
  const forced = params.get('v');
  const withV = forced !== null;
  const path = versionScriptPath(withV ? forced : version);
  const ctx = { device, build, rid: newRid() };
  if (path === null) {
    reportFailure([fact, entryFact(ctx, { ok: false, path: '(invalid)', withV })]);
    say('バージョンのパスを決められませんでした');
    return;
  }
  window.__t17Entry = { facts: [fact], load: { path, withV } };
  const script = document.createElement('script');
  script.type = 'module';
  script.src = path;
  script.onerror = () => {
    reportFailure([fact, entryFact(ctx, { ok: false, path, withV })]);
    say('バージョンの画面を読み込めませんでした');
  };
  document.head.appendChild(script);
}

void main();
