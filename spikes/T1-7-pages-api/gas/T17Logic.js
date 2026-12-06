// T1-7 検証: サーバーの純粋関数。GAS の API を呼ばない。本文の検証、事実の検証と伏せ方、判定、まとめ。
// 設計は DESIGN.md §2、§3、§4.1。設計への影響の文は、DESIGN.md §2 の表と同じ。

const T17_OPS = ['version', 'ping', 'ping-json', 'caught', 'throw', 'report', 'summary'];
const T17_CALL_OPS = ['version', 'ping', 'ping-json', 'caught', 'throw'];
const T17_FACTS = ['ua', 'call', 'storage.save', 'storage.load', 'entry.load'];
const T17_DEVICES = ['ios-safari', 'ios-chrome', 'ios-line', 'pc-chrome', 'other'];
const T17_CALL_VALUES = ['ok', 'echo-mismatch', 'not-json', 'http-error', 'network-error'];
const T17_MAIN_DEVICES = ['ios-safari', 'ios-chrome', 'pc-chrome'];
const T17_RID = /^[A-Za-z0-9-]{16,64}$/;
const T17_BUILD = /^[A-Za-z0-9]{1,64}$/;
const T17_MAX = { short: 64, value: 200, detail: 1000 };
const T17_FIRST_LIMIT_MS = 3000;
const T17_MAX_FACTS = 50;

const T17_IMPACTS = {
  'P1/読める':
    '#87 の構成のまま。設計書 §3.3 の「公式の資料に明記がない。T1-7 で確認する」を、確認した結果に置き換える',
  'P1/読めない':
    'iPhone の Safari か Chrome で読めない場合は、#87 の構成を見直す。今の HtmlService の構成（アプリの画面を GAS の `doGet` で出す）に戻す方向で、メインのセッションが #87 に判断を書き、開発者に確認する。Cloudflare の機能（Pages Functions）で中継する案は、注文の内容が Cloudflare を通るので採らない（設計書 §1、受け渡しの文書 §7）',
  'P1/回によって違う':
    '失敗した通信の status と応答の種類を見て、メインのセッションが決める。送り直しで済むなら、画面の API 層が送り直す（T5-1）。済まなければ「読めない」と同じに扱う',
  'P1/文字が変わる': '本文の文字コードの扱いを、メインのセッションが決め直す',
  'P1-ctl/拒否される':
    '設計書 §3.3 の決まり（`text/plain`、独自のヘッダーなし）の裏付けとして記録する',
  'P1-ctl/読める': '決まりは変えない（`text/plain` のまま）。結果だけを記録する',
  'P2/1回だけ': '設計書 §3.2 のまま',
  'P2/2回以上':
    '`placeOrder` の本文に送信ごとの ID を持たせ、サーバーが同じ ID の注文を1回だけ受け付ける。設計書 §3.2 に書き、T4-4 の仕様に入れる',
  'P2/サーバーに行がない': 'ログの書き方を見直し、検証をやり直す',
  'P2-err/doPost は動いた':
    '応答を読めなくても注文が入り得る。お客さんが送り直すと二重になるので、「2回以上」と同じ対応をする',
  'P2-err/doPost は動かなかった': '送り直しても二重にならない。設計書 §3.2 のまま',
  'P2-err/該当なし': 'なし',
  'P3/JSON で読める': '設計書 §3.3 のまま（ローダーが例外を捕まえて JSON で返す）',
  'P3/読めない': 'P1 の「読めない」と同じに扱う',
  'P3-throw/HTML が返る':
    'ローダーがすべての例外を捕まえる決まり（§3.3）を残す。画面の API 層は、JSON として読めない応答を「通信の失敗」と同じに扱う（T5-1）',
  'P3-throw/読めない':
    'ローダーがすべての例外を捕まえる決まり（§3.3）を残す。画面の API 層は、`fetch` の失敗を「通信の失敗」として扱う（T5-1）',
  'P3-throw/JSON が返る': '決まりは変えない。GAS が返した JSON の形を記録する',
  'P4/残った':
    '設計書 §4、§4.2、§5.1 の「残る見込み（T1-7 で確認する）」を、確認した結果に置き換える。前回のメニューを先に出す作りのまま。Safari の、サイトを7日を超えて使わないときの削除は確認していないと記録する',
  'P4/消えた':
    'その端末では、前回のメニューを先に出す処理、お気に入り、前回の名前、端末ID が働かない。「残れば使う」扱いのまま、先に出す処理を作るかを、T5-1 の前にメインのセッションが決める',
  'P4/混ざった': '「消えた」と同じに扱う',
  'P4/書けなかった': '「消えた」と同じに扱う。例外の名前を記録する',
  'P5-entry/読み込める': '設計書 §4.1 の流れのまま',
  'P5-entry/読み込めない':
    '入口のページからバージョンのパスへページを移る形に変えるかを、メインのセッションが決める。設計書 §3.4 の取り決めに関わる',
  'P5-entry-missing/失敗を見分けられる':
    '入口のページは、JS の読み込みの失敗で案内を出す（設計書 §1。T5-1）',
  'P5-entry-missing/見分けられない':
    '入口のページが JS を読み込む前に、パスがあるかを確認する方法を T5-1 で決める',
  'P6/1回目が3秒以内':
    '前回のメニューを先に出す処理の要否と、スプラッシュの最低表示時間を、T5-1 で決める',
  'P6/1回目が3秒を超える': '前回のメニューを先に出す処理を、T5-1 で必須にする',
};

function t17Lists_() {
  return {
    ops: T17_OPS.slice(),
    facts: T17_FACTS.slice(),
    devices: T17_DEVICES.slice(),
    callValues: T17_CALL_VALUES.slice(),
  };
}

// 本文を検証し、{ok: true, req} か {ok: false} を返す
function t17ParseRequest_(contents) {
  let req = null;
  try {
    req = JSON.parse(contents);
  } catch (err) {
    return { ok: false };
  }
  if (req === null || typeof req !== 'object' || Array.isArray(req)) return { ok: false };
  if (typeof req.op !== 'string' || !T17_OPS.includes(req.op)) return { ok: false };
  if (req.op !== 'report' && req.op !== 'summary') {
    if (typeof req.rid !== 'string' || !T17_RID.test(req.rid)) return { ok: false };
  }
  return { ok: true, req };
}

// メールアドレスを伏せ、URL をホスト名だけにする
function t17Mask_(text) {
  return String(text)
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '(メール)')
    .replace(/https?:\/\/([^/\s?#"\\<>]+)[^\s"\\<>]*/g, '$1');
}

// report の事実を検証し、書く行の配列か、拒否の理由を返す。1つでも拒否すれば、行は返さない
function t17CheckFacts_(facts, receivedAt) {
  if (!Array.isArray(facts) || facts.length === 0 || facts.length > T17_MAX_FACTS)
    return { ok: false, error: 'facts-invalid' };
  const rows = [];
  for (const f of facts) {
    if (f === null || typeof f !== 'object' || Array.isArray(f))
      return { ok: false, error: 'fact-invalid' };
    for (const k of ['device', 'build', 'rid', 'op', 'fact', 'value', 'detail']) {
      if (typeof f[k] !== 'string') return { ok: false, error: 'fact-invalid:' + k };
    }
    if (!T17_DEVICES.includes(f.device)) return { ok: false, error: 'device-unknown' };
    if (!T17_FACTS.includes(f.fact)) return { ok: false, error: 'fact-unknown' };
    if (f.op !== '' && !T17_CALL_OPS.includes(f.op)) return { ok: false, error: 'op-unknown' };
    if (!T17_BUILD.test(f.build)) return { ok: false, error: 'build-invalid' };
    if (!T17_RID.test(f.rid)) return { ok: false, error: 'rid-invalid' };
    if (f.value.length > T17_MAX.value) return { ok: false, error: 'value-too-long' };
    if (f.detail.length > T17_MAX.detail) return { ok: false, error: 'detail-too-long' };
    rows.push([
      receivedAt,
      'page',
      f.device,
      f.build,
      f.rid,
      f.op,
      f.fact,
      t17Mask_(f.value),
      t17Mask_(f.detail),
    ]);
  }
  return { ok: true, rows };
}

// ---------------------------------------------------------------- まとめ

function t17Median_(nums) {
  if (nums.length === 0) return null;
  const s = nums.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function t17Detail_(text) {
  try {
    const v = JSON.parse(text);
    return v !== null && typeof v === 'object' ? v : {};
  } catch (err) {
    return {};
  }
}

// 行（9列）を、扱いやすい形にする
function t17ToRecord_(r) {
  const rec = {
    source: String(r[1]),
    device: String(r[2]),
    build: String(r[3]),
    rid: String(r[4]),
    op: String(r[5]),
    fact: String(r[6]),
    value: String(r[7]),
    detail: String(r[8]),
  };
  rec.json = rec.fact === 'call' ? t17Detail_(rec.detail) : {};
  return rec;
}

function t17Result_(scenario, browser, verdict, basis) {
  const impact = verdict === '確認していない' ? '' : T17_IMPACTS[scenario + '/' + verdict];
  if (impact === undefined) throw new Error('判定の表にない: ' + scenario + ' / ' + verdict);
  return { scenario, browser, verdict, basis, impact };
}
function t17Unknown_(scenario, browser, missing) {
  return t17Result_(scenario, browser, '確認していない', '足りない事実: ' + missing);
}

function t17Summarize_(rows) {
  const all = rows.map(t17ToRecord_);
  const pageAll = all.filter((r) => r.source === 'page');
  const build = pageAll.length > 0 ? pageAll[pageAll.length - 1].build : '';
  const page = pageAll.filter((r) => r.build === build);
  const droppedPageRows = pageAll.length - page.length;
  const received = {};
  for (const r of all) {
    if (r.source === 'server' && r.fact === 'received')
      received[r.rid] = (received[r.rid] || 0) + 1;
  }
  const seenDevices = new Set(page.map((r) => r.device));
  const devices = T17_DEVICES.filter((d) => T17_MAIN_DEVICES.includes(d) || seenDevices.has(d));
  const calls = (device, op) =>
    page.filter(
      (r) => r.fact === 'call' && r.op === op && (device === null || r.device === device),
    );
  const values = (list) => list.map((r) => r.value);
  const results = [];
  const timings = [];

  for (const d of devices) {
    // P1
    const ping = values(calls(d, 'ping'));
    if (ping.length === 0) results.push(t17Unknown_('P1', d, 'ping の call の行'));
    else {
      const ok = ping.filter((v) => v === 'ok').length;
      let verdict = '回によって違う';
      if (ping.includes('echo-mismatch')) verdict = '文字が変わる';
      else if (ok === ping.length) verdict = '読める';
      else if (ok === 0) verdict = '読めない';
      results.push(t17Result_('P1', d, verdict, 'ping の call の行: ' + ping.length));
    }
    // P1-ctl
    const ctl = values(calls(d, 'ping-json'));
    if (ctl.length === 0) results.push(t17Unknown_('P1-ctl', d, 'ping-json の call の行'));
    else if (ctl.includes('network-error'))
      results.push(t17Result_('P1-ctl', d, '拒否される', 'ping-json の call の行: ' + ctl.length));
    else if (ctl.every((v) => v === 'ok'))
      results.push(t17Result_('P1-ctl', d, '読める', 'ping-json の call の行: ' + ctl.length));
    else results.push(t17Unknown_('P1-ctl', d, 'ping-json の ok か network-error の行'));
    // P3
    const caught = values(calls(d, 'caught'));
    if (caught.length === 0) results.push(t17Unknown_('P3', d, 'caught の call の行'));
    else {
      const verdict = caught.every((v) => v === 'ok') ? 'JSON で読める' : '読めない';
      results.push(t17Result_('P3', d, verdict, 'caught の call の行: ' + caught.length));
    }
    // P3-throw
    const thrown = values(calls(d, 'throw'));
    if (thrown.length === 0) results.push(t17Unknown_('P3-throw', d, 'throw の call の行'));
    else {
      let verdict = 'JSON が返る';
      if (thrown.some((v) => v === 'not-json' || v === 'http-error')) verdict = 'HTML が返る';
      else if (thrown.includes('network-error')) verdict = '読めない';
      results.push(t17Result_('P3-throw', d, verdict, 'throw の call の行: ' + thrown.length));
    }
    // P4
    const mine = page.filter(
      (r) => r.device === d && (r.fact === 'storage.save' || r.fact === 'storage.load'),
    );
    const firstSave = mine.findIndex((r) => r.fact === 'storage.save');
    const reopens =
      firstSave < 0
        ? []
        : mine.slice(firstSave).filter((r) => r.fact === 'storage.load' && r.detail === 'reopen');
    if (mine.some((r) => r.value.indexOf('unavailable') === 0)) {
      results.push(t17Result_('P4', d, '書けなかった', 'storage の行: ' + mine.length));
    } else if (firstSave < 0 || reopens.length === 0) {
      results.push(
        t17Unknown_('P4', d, firstSave < 0 ? 'storage.save の行' : 'storage.load（reopen）の行'),
      );
    } else {
      const found = reopens.filter((r) => r.value.indexOf('found:') === 0).length;
      const verdict = found === reopens.length ? '残った' : found === 0 ? '消えた' : '混ざった';
      results.push(
        t17Result_(
          'P4',
          d,
          verdict,
          '開き直しの読み込み: ' + reopens.length + '回中 ' + found + '回見つかった',
        ),
      );
    }
    // P5-entry
    const entry = page.filter(
      (r) => r.device === d && r.fact === 'entry.load' && / v=no$/.test(r.detail),
    );
    if (entry.length === 0) results.push(t17Unknown_('P5-entry', d, 'entry.load（?v= なし）の行'));
    else {
      const verdict = entry.every((r) => r.value === 'ok') ? '読み込める' : '読み込めない';
      results.push(t17Result_('P5-entry', d, verdict, 'entry.load の行: ' + entry.length));
    }
    // P6
    const mineCalls = page.filter((r) => r.device === d && r.fact === 'call');
    const first = mineCalls.filter((r) => r.json.n === 1 && typeof r.json.ms === 'number');
    const later = mineCalls.filter((r) => r.json.n !== 1 && typeof r.json.ms === 'number');
    if (first.length === 0) results.push(t17Unknown_('P6', d, '1回目（n が 1）の call の行'));
    else {
      const max = Math.max.apply(
        null,
        first.map((r) => r.json.ms),
      );
      const verdict = max <= T17_FIRST_LIMIT_MS ? '1回目が3秒以内' : '1回目が3秒を超える';
      results.push(
        t17Result_(
          'P6',
          d,
          verdict,
          '1回目の通信: ' + first.length + '回、最大 ' + max + ' ミリ秒',
        ),
      );
    }
    if (mineCalls.length > 0) {
      const firstMs = first.map((r) => r.json.ms);
      const laterMs = later.map((r) => r.json.ms);
      const serverMs = mineCalls
        .filter((r) => typeof r.json.serverMs === 'number')
        .map((r) => r.json.serverMs);
      timings.push({
        browser: d,
        first: {
          max: firstMs.length ? Math.max.apply(null, firstMs) : null,
          median: t17Median_(firstMs),
        },
        later: {
          median: t17Median_(laterMs),
          max: laterMs.length ? Math.max.apply(null, laterMs) : null,
        },
        serverMsMedian: t17Median_(serverMs),
      });
    }
  }

  // 端末の種類に関わらないシナリオ
  const answered = page.filter(
    (r) => r.fact === 'call' && ['ok', 'echo-mismatch', 'not-json', 'http-error'].includes(r.value),
  );
  const rids = [...new Set(answered.map((r) => r.rid))];
  if (rids.length === 0) results.push(t17Unknown_('P2', '', '応答を読めた call の行'));
  else {
    const counts = rids.map((rid) => received[rid] || 0);
    let verdict = '1回だけ';
    if (counts.some((n) => n >= 2)) verdict = '2回以上';
    else if (counts.some((n) => n === 0)) verdict = 'サーバーに行がない';
    results.push(t17Result_('P2', '', verdict, '通信の rid: ' + rids.length));
  }

  const failed = page.filter(
    (r) =>
      r.fact === 'call' && r.value === 'network-error' && r.op !== 'ping-json' && r.op !== 'throw',
  );
  if (failed.length === 0)
    results.push(t17Result_('P2-err', '', '該当なし', 'network-error の通信: 0'));
  else {
    const ran = failed.some((r) => (received[r.rid] || 0) > 0);
    results.push(
      t17Result_(
        'P2-err',
        '',
        ran ? 'doPost は動いた' : 'doPost は動かなかった',
        'network-error の通信: ' + failed.length,
      ),
    );
  }

  const missing = page.filter((r) => r.fact === 'entry.load' && / v=yes$/.test(r.detail));
  if (missing.length === 0)
    results.push(t17Unknown_('P5-entry-missing', '', 'entry.load（?v= あり）の行'));
  else {
    const verdict = missing.every((r) => r.value === 'error')
      ? '失敗を見分けられる'
      : '見分けられない';
    results.push(t17Result_('P5-entry-missing', '', verdict, 'entry.load の行: ' + missing.length));
  }

  // メインのセッションが、シートを見ずに判断できるよう、失敗した通信の詳細を出す
  const failedCalls = page
    .filter((r) => r.fact === 'call' && (r.value !== 'ok' || r.op === 'throw'))
    .map((r) => {
      const detail = {};
      for (const k of [
        'status',
        'type',
        'redirected',
        'host',
        'contentType',
        'error',
        'bodyHead',
      ]) {
        if (r.json[k] !== undefined) detail[k] = r.json[k];
      }
      return { browser: r.device, op: r.op, n: r.json.n, value: r.value, detail };
    });

  return { build, droppedPageRows, results, timings, failedCalls };
}
