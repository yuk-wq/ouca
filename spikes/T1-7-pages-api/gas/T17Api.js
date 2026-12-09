// T1-7 検証: doPost（JSON の API）、ログに書く処理、準備。
// 判断は T17Logic.js の純粋な関数に任せ、ここは GAS を呼んで値を集めて渡すだけにする。
// 書く値は文字列にし、ログの列を書式なしテキストにしてから書く（数式にならない）。

const T17_LOG = 'T1-7 検証ログ';
const T17_PROP_SSID = 'T17_SSID';
const T17_PROP_VERSION = 'T17_VERSION';
const T17_HEADER = ['日時', '送り元', '端末', 'ビルド', 'rid', '操作', '事実', '値', '詳細'];

function t17Json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

// 準備で保存した ID でログのタブを開く。準備の前は null（Web アプリの中では getActiveSpreadsheet が null になる）
function t17Sheet_() {
  const id = PropertiesService.getScriptProperties().getProperty(T17_PROP_SSID);
  if (!id) return null;
  return SpreadsheetApp.openById(id).getSheetByName(T17_LOG);
}

function t17Now_() {
  return new Date().toISOString();
}

// ロックを取り、書く範囲を書式なしテキストにして書き、flush の後で必ず放す
function t17Append_(sheet, rows) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const start = sheet.getLastRow() + 1;
    const need = start + rows.length - 1;
    if (need > sheet.getMaxRows())
      sheet.insertRowsAfter(sheet.getMaxRows(), need - sheet.getMaxRows());
    const range = sheet.getRange(start, 1, rows.length, T17_HEADER.length);
    range.setNumberFormat('@');
    range.setValues(rows);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}

function doPost(e) {
  const started = Date.now();
  const contents =
    e && e.postData && typeof e.postData.contents === 'string' ? e.postData.contents : '';
  const parsed = t17ParseRequest_(contents);
  if (!parsed.ok) return t17Json_({ ok: false, error: 'bad-request' });
  const req = parsed.req;
  const sheet = t17Sheet_();
  if (!sheet) return t17Json_({ ok: false, error: 'not-setup' });
  const serverMs = () => Date.now() - started;

  if (req.op === 'summary') {
    const last = sheet.getLastRow();
    const rows = last >= 2 ? sheet.getRange(2, 1, last - 1, T17_HEADER.length).getValues() : [];
    return t17Json_({ ok: true, summary: t17Summarize_(rows) });
  }
  if (req.op === 'report') {
    const checked = t17CheckFacts_(req.facts, t17Now_());
    if (!checked.ok) return t17Json_({ ok: false, error: checked.error });
    t17Append_(sheet, checked.rows);
    return t17Json_({ ok: true, written: checked.rows.length });
  }

  const type = t17Mask_(String((e.postData && e.postData.type) || '')).slice(0, 200);
  t17Append_(sheet, [[t17Now_(), 'server', '', '', req.rid, req.op, 'received', '', type]]);

  if (req.op === 'version') {
    const version = PropertiesService.getScriptProperties().getProperty(T17_PROP_VERSION) || 'v1';
    return t17Json_({ ok: true, version, serverMs: serverMs() });
  }
  if (req.op === 'ping' || req.op === 'ping-json') {
    return t17Json_({
      ok: true,
      echo: typeof req.text === 'string' ? req.text : '',
      serverMs: serverMs(),
    });
  }
  if (req.op === 'caught') {
    try {
      throw new Error('T17 caught: 意図した例外');
    } catch (err) {
      return t17Json_({ ok: false, error: String(err), serverMs: serverMs() });
    }
  }
  // throw: 捕まえない
  throw new Error('T17 throw: 意図した例外');
}

// メニューの「準備」。スプレッドシートの ID を保存し、ログのタブと見出しを作り、列を書式なしテキストにする
function t17Setup_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  PropertiesService.getScriptProperties().setProperty(T17_PROP_SSID, ss.getId());
  const sheet = ss.getSheetByName(T17_LOG) || ss.insertSheet(T17_LOG);
  sheet.getRange('A:I').setNumberFormat('@');
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, T17_HEADER.length).setValues([T17_HEADER]);
  }
}
