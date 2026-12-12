// T1-6 検証: 入口（doGet、画面から呼ぶ3つ）、メニュー、ログに書く処理、ドライブの操作。
// 判断は T16Logic.js の純粋な関数に任せ、ここは GAS を呼んで値を集めて渡すだけにする。
// 書く値は文字列にし、ログの列を書式なしテキストにしてから書く（数式にならない）。

const T16_LOG = 'T1-6 検証ログ';
const T16_PROP_SSID = 'T16_SSID';
const T16_PROP_FILES = 'T16_FILES';
const T16_HEADER = ['日時', '送り元', 'ビルド', 'vid', '開き方', 'URL の形', '事実', '値', '詳細'];
const T16_DUMMY_VALUE = 'T1-6 のダミーの値';
const T16_PHOTO_PREFIX = 'data:image/png;base64,';

// ---------------------------------------------------------------- ログ

function t16Json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

// 準備で保存した ID でスプレッドシートを開く（Web アプリの中では getActiveSpreadsheet が null になる）
function t16Ss_() {
  const id = PropertiesService.getScriptProperties().getProperty(T16_PROP_SSID);
  if (!id) return null;
  try {
    return SpreadsheetApp.openById(id);
  } catch (err) {
    return null;
  }
}

function t16Sheet_(ss) {
  return ss ? ss.getSheetByName(T16_LOG) : null;
}

function t16Now_() {
  return new Date().toISOString();
}

function t16Vid_() {
  const rnd = () => Math.random().toString(36).slice(2, 10).padEnd(8, '0');
  return 'v-' + Date.now().toString(36) + '-' + rnd() + rnd();
}

// 詳細の JSON。文字列の値は、伏せてから入れる（伏せた後も JSON として読める）
function t16DetailJson_(obj) {
  const out = {};
  for (const k of Object.keys(obj)) {
    if (obj[k] !== undefined) out[k] = obj[k];
  }
  return JSON.stringify(out);
}

function t16Row_(source, build, vid, c, f, fact, value, detail) {
  return [
    t16Now_(),
    source,
    build,
    vid,
    c,
    f,
    fact,
    String(value).slice(0, 200),
    String(detail).slice(0, 1000),
  ];
}
function t16ServerRow_(vid, c, f, fact, value, detail) {
  return t16Row_('server', T16_BUILD, vid, c, f, fact, value, detail === undefined ? '' : detail);
}

// 書く範囲を書式なしテキストにして書く。呼ぶ側がロックを取っている
function t16AppendLocked_(sheet, rows) {
  const start = sheet.getLastRow() + 1;
  const need = start + rows.length - 1;
  if (need > sheet.getMaxRows())
    sheet.insertRowsAfter(sheet.getMaxRows(), need - sheet.getMaxRows());
  const range = sheet.getRange(start, 1, rows.length, T16_HEADER.length);
  range.setNumberFormat('@');
  range.setValues(rows);
  SpreadsheetApp.flush();
}

// ロックを取り、書き、flush の後で必ず放す
function t16WithLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    fn();
  } finally {
    lock.releaseLock();
  }
}

function t16Append_(sheet, rows) {
  t16WithLock_(() => t16AppendLocked_(sheet, rows));
}

// 準備の前（シートがない）は、何も書かない
function t16Write_(rows) {
  const sheet = t16Sheet_(t16Ss_());
  if (!sheet) return false;
  t16Append_(sheet, rows);
  return true;
}

// ---------------------------------------------------------------- 所有アカウント認証、デプロイの印

function t16Email_(getter) {
  try {
    const v = getter();
    return typeof v === 'string' ? v : '';
  } catch (err) {
    return '';
  }
}

// 所有アカウント認証の結果。メールアドレスは返さない
function t16Auth_(ss) {
  let owner = null;
  try {
    const o = ss ? ss.getOwner() : null;
    owner = o ? o.getEmail() : null;
  } catch (err) {
    owner = null;
  }
  const active = t16Email_(() => Session.getActiveUser().getEmail());
  const effective = t16Email_(() => Session.getEffectiveUser().getEmail());
  return {
    verdict: t16OwnerVerdict_(owner, active, effective),
    detail: {
      active: t16ActiveKind_(owner, active),
      effectiveIsOwner: !!owner && effective === owner,
    },
  };
}

// デプロイの ID の SHA-256 の先頭8字（16進）
function t16DepMark_(id) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, id);
  return bytes
    .slice(0, 4)
    .map((b) => (b < 0 ? b + 256 : b).toString(16).padStart(2, '0'))
    .join('');
}

// geturl の行の種類、デプロイの印、/u/0/ に直せたか
function t16UrlFact_(url, from) {
  const kind = t16UrlKind_(url);
  const id = kind === 'exec' || kind === 'dev' ? t16DeploymentId_(url) : null;
  return {
    kind,
    detail: t16DetailJson_({
      from,
      dep: id ? t16DepMark_(id) : undefined,
      u0: t16ToU0_(url) !== null,
    }),
  };
}

// 準備で作れたファイルの ID と、公開できたか。{ driveapp: { id, shared }, advanced: { ... } }
function t16Files_() {
  const raw = PropertiesService.getScriptProperties().getProperty(T16_PROP_FILES);
  try {
    const v = JSON.parse(raw || '{}');
    return v !== null && typeof v === 'object' ? v : {};
  } catch (err) {
    return {};
  }
}

// 公開できたファイルの ID（なければ空）
function t16SharedId_(files, method) {
  const x = files[method];
  return x && x.shared === true && typeof x.id === 'string' ? x.id : '';
}

// ---------------------------------------------------------------- デプロイの入口

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.t16 === 'summary') return t16SummaryOutput_();
  const ss = t16Ss_();
  if (!ss || !t16Sheet_(ss)) {
    return HtmlService.createHtmlOutput(
      '<p>準備がまだです。メニューの「検証 ▸ T1-6 ▸ 準備」を押してください。</p>',
    );
  }
  const c = T16_C.includes(p.login) ? p.login : 'none'; // 引数 c は GAS の予約なので login で受ける
  const f = T16_F.includes(p.f) ? p.f : 'plain';
  const vid = t16Vid_();
  const auth = t16Auth_(ss);
  const urlFact = t16UrlFact_(ScriptApp.getService().getUrl(), 'doget');
  t16Write_([
    t16ServerRow_(vid, c, f, 'doget', auth.verdict, t16DetailJson_(auth.detail)),
    t16ServerRow_(vid, c, f, 'geturl', urlFact.kind, urlFact.detail),
  ]);
  const files = t16Files_();
  const tpl = HtmlService.createTemplateFromFile('T16Page');
  tpl.vid = vid;
  tpl.build = T16_BUILD;
  tpl.c = c;
  tpl.f = f;
  tpl.fileDriveapp = t16SharedId_(files, 'driveapp');
  tpl.fileAdvanced = t16SharedId_(files, 'advanced');
  return tpl
    .evaluate()
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setTitle('T1-6 検証');
}

function t16SummaryOutput_() {
  const sheet = t16Sheet_(t16Ss_());
  let rows = [];
  if (sheet && sheet.getLastRow() >= 2) {
    rows = sheet
      .getRange(2, 1, sheet.getLastRow() - 1, T16_HEADER.length)
      .getValues()
      .map((r) => r.map((v) => String(v)));
  }
  return t16Json_(t16Summarize_(rows));
}

// ---------------------------------------------------------------- 画面から呼ぶ関数（誰でも呼べる）

function t16AdminCall(arg) {
  const parsed = t16ParseAdminArg_(arg);
  if (!parsed.ok) return JSON.stringify({ ok: false, error: 'bad-request' });
  const ss = t16Ss_();
  const auth = t16Auth_(ss);
  t16Write_([
    t16ServerRow_(
      parsed.vid,
      parsed.c,
      parsed.f,
      'admincall',
      auth.verdict,
      t16DetailJson_(auth.detail),
    ),
  ]);
  if (auth.verdict === 'ok') return JSON.stringify({ ok: true, value: T16_DUMMY_VALUE });
  return JSON.stringify({ ok: false, error: 'forbidden' });
}

function t16Report(arg) {
  const parsed = t16ParseReport_(arg);
  if (!parsed.ok) return JSON.stringify({ ok: false, error: 'bad-request' });
  const rows = parsed.records.map((r) =>
    t16Row_('page', r.build, r.vid, r.c, r.f, r.fact, r.value, r.detail),
  );
  const written = t16Write_(rows);
  return JSON.stringify({ ok: written, count: written ? rows.length : 0 });
}

function t16PhotoData(arg) {
  const parsed = t16ParsePhotoArg_(arg);
  if (!parsed.ok) return JSON.stringify({ ok: false });
  const x = t16Files_()[parsed.file];
  const id = x && typeof x.id === 'string' ? x.id : '';
  if (id === '') return JSON.stringify({ ok: false });
  try {
    const bytes = t16ReadBytes_(parsed.file, id);
    return JSON.stringify({ ok: true, data: T16_PHOTO_PREFIX + Utilities.base64Encode(bytes) });
  } catch (err) {
    return JSON.stringify({ ok: false });
  }
}

// ---------------------------------------------------------------- ドライブの操作

function t16ReadBytes_(method, id) {
  if (method === 'driveapp') return DriveApp.getFileById(id).getBlob().getBytes();
  // 高度なサービスで中身を読む方法（alt: 'media'）は、実機では読めなかった（docs/to-be/spikes.md の T1-6 の D3）。記録のために残す
  return t16ToBytes_(Drive.Files.get(id, { alt: 'media' }));
}

function t16Errored_(err) {
  const name = err && err.name ? err.name : 'Error';
  const message = err && err.message !== undefined ? err.message : String(err);
  return { text: t16ErrText_(name, message), kind: t16ErrorKind_(message) };
}

function t16NoteRow_(fact, value, detailObj) {
  return t16ServerRow_('', 'none', 'plain', fact, value, t16DetailJson_(detailObj));
}

function t16Setup_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  PropertiesService.getScriptProperties().setProperty(T16_PROP_SSID, ss.getId());
  const sheet = ss.getSheetByName(T16_LOG) || ss.insertSheet(T16_LOG);
  // 見出しと準備の行は、ロックの中で、列を書式なしテキストにしてから書く
  t16WithLock_(() => {
    sheet.getRange('A:I').setNumberFormat('@');
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, T16_HEADER.length).setValues([T16_HEADER]);
    }
    t16AppendLocked_(sheet, [t16ServerRow_('', 'none', 'plain', 'setup', '', '')]);
  });

  const bytes = Utilities.base64Decode(T16_PNG_BASE64);
  const created = {};
  const files = {};
  const rows = [];
  for (const method of T16_FILES) {
    const name = 'T1-6 検証 ' + method + '.png';
    try {
      const blob = Utilities.newBlob(bytes, 'image/png', name);
      if (method === 'driveapp') {
        files.driveapp = DriveApp.createFile(blob);
        created.driveapp = files.driveapp.getId();
      } else {
        created.advanced = Drive.Files.create({ name, mimeType: 'image/png' }, blob).id;
      }
      rows.push(t16NoteRow_('drive.create', 'ok', { method }));
    } catch (err) {
      rows.push(t16NoteRow_('drive.create', 'error', { method, error: t16Errored_(err).text }));
    }
  }
  const shared = {};
  for (const method of T16_FILES) {
    if (!created[method]) continue;
    try {
      if (method === 'driveapp') {
        files.driveapp.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      } else {
        Drive.Permissions.create({ role: 'reader', type: 'anyone' }, created.advanced);
      }
      shared[method] = created[method];
      rows.push(t16NoteRow_('drive.share', 'ok', { method }));
    } catch (err) {
      rows.push(t16NoteRow_('drive.share', 'error', { method, error: t16Errored_(err).text }));
    }
  }
  for (const method of T16_FILES) {
    if (!created[method]) continue;
    try {
      const bytes = t16ReadBytes_(method, created[method]);
      rows.push(
        t16NoteRow_('drive.read', 'ok', { method, bytes: bytes.length, png: t16IsPng_(bytes) }),
      );
    } catch (err) {
      rows.push(t16NoteRow_('drive.read', 'error', { method, error: t16Errored_(err).text }));
    }
  }
  for (const method of T16_FILES) {
    rows.push(t16TryOpen_('container', method, ss.getId()));
  }
  const saved = {};
  for (const method of T16_FILES) {
    if (created[method]) saved[method] = { id: created[method], shared: !!shared[method] };
  }
  PropertiesService.getScriptProperties().setProperty(T16_PROP_FILES, JSON.stringify(saved));
  t16Append_(sheet, rows);
  t16Notify_('準備ができました。公開できた写真: ' + (Object.keys(shared).join('、') || 'なし'));
}

// ID のファイルを、方法を指定して開けるかを試し、drive.other の行を返す（ID と名前は行に書かない）
function t16TryOpen_(target, method, id) {
  try {
    if (method === 'driveapp') DriveApp.getFileById(id).getName();
    else Drive.Files.get(id, { fields: 'id' });
    return t16NoteRow_('drive.other', 'ok', { target, method });
  } catch (err) {
    const e = t16Errored_(err);
    return t16NoteRow_('drive.other', e.kind, { target, method, error: e.text });
  }
}

function t16Notify_(message) {
  try {
    SpreadsheetApp.getUi().alert('T1-6 検証', message, SpreadsheetApp.getUi().ButtonSet.OK);
  } catch (err) {
    // ダイアログを出せない文脈では、何もしない
  }
}

// ---------------------------------------------------------------- メニュー

function t16AskText_(title, message) {
  const ui = SpreadsheetApp.getUi();
  const res = ui.prompt(title, message, ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return null;
  return String(res.getResponseText() || '').trim();
}

function t16ShowUrls_() {
  const fact = t16UrlFact_(ScriptApp.getService().getUrl(), 'menu');
  t16Write_([t16ServerRow_('', 'none', 'plain', 'geturl', fact.kind, fact.detail)]);
  let exec = fact.kind === 'exec' ? ScriptApp.getService().getUrl() : null;
  if (exec === null) {
    const pasted = t16AskText_(
      'T1-6 URL を出す',
      'getUrl() が /exec の形ではありませんでした。デプロイの URL（/exec で終わるもの）を貼ってください。',
    );
    if (!pasted) return;
    if (t16UrlKind_(pasted) !== 'exec') {
      t16Notify_('/exec で終わる URL ではありません。');
      return;
    }
    exec = pasted;
  }
  const marks = ['①', '②', '③', '④', '⑤'];
  const list = t16OpenUrls_(exec)
    .map((u, i) => '<p>' + marks[i] + ' ' + u.c + ' / ' + u.f + '<br>' + t16Html_(u.url) + '</p>')
    .join('');
  SpreadsheetApp.getUi().showModalDialog(
    HtmlService.createHtmlOutput(
      '<div style="font-size:13px;word-break:break-all">' + list + '</div>',
    )
      .setWidth(640)
      .setHeight(420),
    'T1-6 URL',
  );
}

function t16Html_(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function t16OpenOther_() {
  const text = t16AskText_(
    'T1-6 ほかのファイルを開く',
    'このシステムが作っていないファイル（手で作った文書など）の URL か ID を貼ってください。',
  );
  if (text === null) return;
  const id = t16ExtractFileId_(text);
  if (id === null) {
    t16Notify_('ファイルの URL か ID を読み取れませんでした。');
    return;
  }
  const rows = T16_FILES.map((method) => t16TryOpen_('manual', method, id));
  t16Write_(rows);
  t16Notify_('結果をログのタブに書きました。');
}

// T1-7 のメニューの項目。T1-7 の t17AddMenuItems_ は onOpen と同じ T17Menu.js にあり、送れないので、
// 同じ項目を T1-6 の側で足す（同じであることは wiring.test.ts で確認する。DESIGN.md §6）
function t16AddT17MenuItems_(menu) {
  return menu.addItem('準備', 't17Setup_');
}

function onOpen() {
  const ui = SpreadsheetApp.getUi();
  const sub16 = ui
    .createMenu('T1-6')
    .addItem('準備', 't16Setup_')
    .addItem('URL を出す', 't16ShowUrls_')
    .addItem('ほかのファイルを開く', 't16OpenOther_');
  const sub17 = t16AddT17MenuItems_(ui.createMenu('T1-7'));
  ui.createMenu('検証').addSubMenu(sub16).addSubMenu(sub17).addToUi();
}
