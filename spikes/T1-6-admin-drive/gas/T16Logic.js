// T1-6 検証: サーバーの純粋関数（GAS の API を呼ばない）。DESIGN.md §3、§4。
// 判断はここに置き、T16Main.js が GAS を呼んで値を集めて渡す。

const T16_BUILD = 't16b1';
const T16_VID = /^[A-Za-z0-9-]{16,64}$/;
const T16_BUILD_RE = /^[A-Za-z0-9]{1,64}$/;
const T16_C = ['a', 'b', 'b-def', 'a-def', 'none'];
const T16_F = ['plain', 'u0'];
const T16_FILES = ['driveapp', 'advanced'];
const T16_PHOTO_METHODS = ['lh3', 'thumbnail', 'uc', 'data'];
const T16_PUBLIC_METHODS = ['lh3', 'thumbnail', 'uc'];
const T16_REFERRERS = ['default', 'none'];
const T16_PAGE_FACTS = ['ua', 'client', 'guidance', 'photo'];
const T16_VALUES = {
  client: ['value', 'rejected', 'failure', 'timeout'],
  guidance: ['shown', 'none'],
  photo: ['load', 'error', 'timeout'],
};
const T16_MAX = { value: 200, detail: 1000, ua: 200, facts: 40 };
const T16_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAeklEQVR4nO3PUQkAIBTAwBfMYEY0liH8OITBAtzm7PV1wwUNaEEDWtCAFjSgBQ1oQQNa0IAWNKAFDWhBA1rQgBY0oAUNaEEDWtCAFjSgBQ1oQQNa0IAWNKAFDWhBA1rQgBY0oAUNaEEDWtCAFjSgBQ1oQQNa0IAWPHYBhT7BWl2NbrcAAAAASUVORK5CYII=';

// 設計への影響の文。キーは「シナリオ/判定」。DESIGN.md §2.2 の表と同じ（テストが表と突き合わせる）
const T16_IMPACTS = {
  'A1/通る':
    'R-1 のまま（管理画面は、アプリの API と同じデプロイの URL に引数を付けて開く）。設計書 §3.3、§11、`admin-requirements.md` R-1、§5.1、受け渡しの文書 §4.1、§8 の「T1-6 で検証する」を、確認した結果に置き換える',
  'A1/通らない':
    '管理画面と復旧用のページを2つ目のデプロイ（アクセスは所有アカウントだけ）にする設計の変更点を、論点として開発者に報告する。変わる箇所は設計書 §3.3、§3.4、受け渡しの文書 §4.1 の手順 4 と 5、§5.2、`admin-requirements.md` R-1、R-12、§5.1。初期設定の2回目が出す URL の作り方は、G2 の結果と合わせて決め直す',
  'A1/回によって違う':
    '通らなかった回の区分を見て、メインのセッションが決める。理由が分からなければ「通らない」と同じに扱う',
  'A1-u0/開けて通る': 'スマホのブックマークも `/u/0/` の形でよい（R-12 のまま）',
  'A1-u0/開けたが通らない':
    '初期設定の2回目が、`/u/0/` の形と、そうでない形の2つを出すかを、メインのセッションが決める（R-12）',
  'A1-chrome/通る':
    '参考として記録する。オーナーの手順書（T6-3）で、スマホでは Safari で開くと書くかを、メインのセッションが決める',
  'A1-chrome/通らない': '同上',
  'A2/拒否される': '設計書 §3.3 のまま（所有アカウント認証で、値を返さずに拒否する）',
  'A2/通ってしまう':
    '所有アカウント認証の条件を見直す。テンプレートの前に、メインのセッションが原因を調べ、開発者に報告する',
  'A3/開ける': 'R-12 のまま（管理画面のブックマークは `/u/0/` の形にする）',
  'A5/通る': 'R-12 のまま（所有アカウントが既定なら、ほかのアカウントが入っていても使える）',
  'A5/通らない':
    '複数ログインのブラウザでは、所有アカウントが既定でも使えない。オーナーの手順書（T6-3）に、管理画面は所有アカウントだけでログインしたブラウザ（PC なら管理画面用の Chrome のプロフィール）で開くと書く。R-12 と §5.1 の案内の2つ目の文を直す',
  'A4/案内を出せる':
    'R-12 と §5.1 のまま（Google のエラーの画面でなく管理画面が開き、3つの案内を出す）',
  'A4/通ってしまう':
    '`/u/0/` の形でも A として動いたことになる。結果を記録し、R-12 の案内の要否をメインのセッションが決める',
  'A6/通らず、案内を出せる': '§5.1 の3つ目の案内（Safari か Chrome で開き直す）のまま',
  'A6/通る': '結果を記録する。3つ目の案内は、ログインしていない LINE の中のブラウザのために残す',
  'G1/使うデプロイの /exec':
    '設計書 §2.14 と受け渡しの文書 §4.1 の手順 5 のまま（初期設定の2回目は、`getUrl()` を `/u/0/` の形に直して出す）',
  'G1/別のデプロイの /exec':
    'デプロイが複数あるときに、どれを返すかが決まらない。初期設定の2回目の作り方を、メインのセッションが決め直す（`doGet` の中の `getUrl()` を保存して使う案など）',
  'G1//dev か空':
    'メニューからは `/exec` の URL を作れない。初期設定の2回目の作り方を、メインのセッションが決め直す（同上）。この処理はローダーに入るので、テンプレートの前に決める',
  'G1/ほかの形': '直し方を、メインのセッションが決める',
  'G2/1つ目を返す':
    'A1 が「通る」なら影響はない。「通らない」なら、メニューから2つ目のデプロイの URL を作れないので、初期設定の2回目の作り方を決め直す',
  'G2/2つ目を返す':
    'A1 が「通る」なら影響はない（デプロイは1つだけ作る）。「通らない」なら、メニューからアプリの API の URL を作れないので、初期設定の2回目の作り方を決め直す',
  'G2/ほかの値': 'メインのセッションが決める',
  'D1/作れる': '`DriveApp` で写真を扱える。D2 と合わせて、使う方法を決める',
  'D1/作れない': '`DriveApp` は使わない',
  'D2/作れる':
    'D1 が「作れない」なら、高度なサービスの Drive をマニフェストに入れる（テンプレートの後に足せない。設計書 §3.4）。D1 と D2 がどちらも「作れない」なら、ドライブ全体の許可を入れるか、写真をあきらめるかを、論点として開発者に報告する',
  'D2/作れない': '同上',
  'D-share/公開できる': 'D3 の公開リンクの方法を使える',
  'D-share/公開できない':
    'D3 の公開リンクの方法は使えない。写真は API で返す方法（`data`）だけになる',
  'D3/公開リンクで出せる':
    '写真は、その方法の URL を画面の `img` に入れて出す。参照元を送らない形（`referrerpolicy="no-referrer"`）でも出せたかを記録し、Cloudflare Pages の画面から読むときの設定にする。設計書 §4、§4.4 に書く',
  'D3/API で返せば出せる':
    '写真は API（`doPost`）が中身を返して出す。応答の大きさと、端末への保存を、写真を足すときの仕様で決める',
  'D3/出せない':
    '写真の置き場を、ドライブ以外（Cloudflare Pages に画面と一緒に出すなど）にするか、ドライブ全体の許可を入れるか、写真をあきらめるかを、論点として開発者に報告する',
  'D4/読めない':
    '`drive.file` の許可は、このシステムが作ったファイルだけに効く。オーナーの手順書（T6-3）の承認の説明に書ける',
  'D4/読める': '承認の画面の項目（§2.3）と合わせて、メインのセッションが判断する',
};

// ---------------------------------------------------------------- 所有アカウント認証

// 判定の順は設計書 §3.3 と同じ
function t16OwnerVerdict_(owner, active, effective) {
  if (!owner) return 'owner-unknown';
  if (!active) return 'active-empty';
  if (active !== effective) return 'active-not-effective';
  if (active !== owner) return 'active-not-owner';
  return 'ok';
}

function t16ActiveKind_(owner, active) {
  if (!active) return 'empty';
  if (owner && active === owner) return 'owner';
  return 'other';
}

// ---------------------------------------------------------------- 端末、URL

// T1-7 の page/probe.ts の deviceKind と同じ
function t16DeviceKind_(ua) {
  if (typeof ua !== 'string') return 'other';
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

const T16_EXEC_RE = /^https:\/\/script\.google\.com\/macros\/s\/([A-Za-z0-9_-]+)\/(exec|dev)$/;

function t16UrlKind_(url) {
  if (typeof url !== 'string' || url === '') return 'none';
  const m = T16_EXEC_RE.exec(url);
  return m ? m[2] : 'other';
}

function t16DeploymentId_(url) {
  if (typeof url !== 'string') return null;
  const m = T16_EXEC_RE.exec(url);
  return m ? m[1] : null;
}

function t16ToU0_(url) {
  if (t16UrlKind_(url) !== 'exec') return null;
  return 'https://script.google.com/macros/u/0/s/' + t16DeploymentId_(url) + '/exec';
}

// 開き方ごとの URL。順は DESIGN.md §2.1 の番号 ①〜⑤
function t16OpenUrls_(execUrl) {
  if (t16UrlKind_(execUrl) !== 'exec') return [];
  const plain = execUrl;
  const u0 = t16ToU0_(execUrl);
  const list = [
    ['a', 'plain'],
    ['a', 'u0'],
    ['b', 'plain'],
    ['b-def', 'u0'],
    ['a-def', 'u0'],
  ];
  return list.map(([c, f]) => ({
    c,
    f,
    // 開き方の引数は login。GAS の Web アプリは c と sid を予約していて、使うと開けない
    url: (f === 'u0' ? u0 : plain) + '?t16=admin&login=' + c + '&f=' + f,
  }));
}

function t16ExtractFileId_(text) {
  if (typeof text !== 'string') return null;
  const t = text.trim();
  if (/^[A-Za-z0-9_-]{10,}$/.test(t)) return t;
  if (!/^https:\/\/(drive|docs)\.google\.com\//.test(t)) return null;
  let m = /\/d\/([A-Za-z0-9_-]{10,})/.exec(t);
  if (m) return m[1];
  m = /[?&]id=([A-Za-z0-9_-]{10,})/.exec(t);
  return m ? m[1] : null;
}

// 権限がないことを表す例外は denied。文言の見本はテストの中にある。本物の文言は D4 の確認で分かる
function t16ErrorKind_(message) {
  const m = String(message);
  // その方法そのものを呼ぶ許可がない例外は、ファイルの権限の問題ではないので error
  if (/Required permissions/.test(m)) return 'error';
  if (
    /do not have permission|insufficient authentication scopes|access denied|file not found|not found/i.test(
      m,
    )
  )
    return 'denied';
  return 'error';
}

// ---------------------------------------------------------------- 伏せ方

// メールアドレスを伏せ、URL をホスト名だけにする。JSON の文字列の中でも JSON が壊れない
function t16Mask_(text) {
  return String(text)
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '(メール)')
    .replace(/https?:\/\/([^/\s?#"\\<>]+)[^\s"\\<>]*/g, '$1');
}

// 例外の文言。メールアドレスと URL を伏せ、ID らしい長い文字列（数字か _ を含む20字以上）を伏せる
function t16ErrText_(name, message) {
  const text = String(name || 'Error') + ': ' + String(message === undefined ? '' : message);
  return t16Mask_(text)
    .replace(/[A-Za-z0-9_-]{20,}/g, (tok) => (/[0-9_]/.test(tok) ? '(id)' : tok))
    .slice(0, 300);
}

// 先頭が PNG の印と一致するか（バイトは符号つきでもよい）
function t16IsPng_(bytes) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!bytes || bytes.length < sig.length) return false;
  return sig.every((b, i) => (bytes[i] & 255) === b);
}

// 高度なサービスの Drive.Files.get(id, {alt: 'media'}) の戻り値（Blob でも文字列でも）を、バイトの配列にする
function t16ToBytes_(res) {
  if (res && typeof res.getBytes === 'function') return res.getBytes();
  if (typeof res === 'string') {
    const out = [];
    for (let i = 0; i < res.length; i++) out.push(res.charCodeAt(i) & 255);
    return out;
  }
  return [];
}

// ---------------------------------------------------------------- 引数の検証

function t16ParseJson_(arg) {
  if (typeof arg !== 'string') return null;
  let v = null;
  try {
    v = JSON.parse(arg);
  } catch (err) {
    return null;
  }
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return null;
  return v;
}

function t16ParseAdminArg_(arg) {
  const v = t16ParseJson_(arg);
  if (v === null) return { ok: false };
  if (typeof v.vid !== 'string' || !T16_VID.test(v.vid)) return { ok: false };
  return {
    ok: true,
    vid: v.vid,
    c: T16_C.includes(v.c) ? v.c : 'none',
    f: T16_F.includes(v.f) ? v.f : 'plain',
  };
}

function t16ParsePhotoArg_(arg) {
  const v = t16ParseJson_(arg);
  if (v === null) return { ok: false };
  if (typeof v.file !== 'string' || !T16_FILES.includes(v.file)) return { ok: false };
  return { ok: true, file: v.file };
}

function t16CheckPhotoDetail_(detail) {
  const d = t16ParseJson_(detail);
  if (d === null) return false;
  if (!T16_FILES.includes(d.file)) return false;
  if (!T16_PHOTO_METHODS.includes(d.method)) return false;
  if (!T16_REFERRERS.includes(d.referrer)) return false;
  if (d.width !== undefined && typeof d.width !== 'number') return false;
  return true;
}

// 画面の事実を検証し、{ok: true, records} か {ok: false, error} を返す。1つでも拒否すれば、記録は返さない
function t16ParseReport_(arg) {
  const v = t16ParseJson_(arg);
  if (v === null) return { ok: false, error: 'not-object' };
  if (typeof v.vid !== 'string' || !T16_VID.test(v.vid)) return { ok: false, error: 'vid-invalid' };
  if (typeof v.build !== 'string' || !T16_BUILD_RE.test(v.build))
    return { ok: false, error: 'build-invalid' };
  const c = T16_C.includes(v.c) ? v.c : 'none';
  const f = T16_F.includes(v.f) ? v.f : 'plain';
  if (!Array.isArray(v.facts) || v.facts.length === 0 || v.facts.length > T16_MAX.facts)
    return { ok: false, error: 'facts-invalid' };
  const records = [];
  for (const x of v.facts) {
    if (x === null || typeof x !== 'object' || Array.isArray(x))
      return { ok: false, error: 'fact-invalid' };
    if (typeof x.fact !== 'string' || !T16_PAGE_FACTS.includes(x.fact))
      return { ok: false, error: 'fact-unknown' };
    if (typeof x.value !== 'string' || x.value.length > T16_MAX.value)
      return { ok: false, error: 'value-invalid' };
    if (typeof x.detail !== 'string' || x.detail.length > T16_MAX.detail)
      return { ok: false, error: 'detail-invalid' };
    let value = x.value;
    let detail = x.detail;
    if (x.fact === 'ua') {
      detail = detail.slice(0, T16_MAX.ua);
      value = t16DeviceKind_(detail);
    } else {
      if (!T16_VALUES[x.fact].includes(value)) return { ok: false, error: 'value-unknown' };
      if (x.fact === 'photo' && !t16CheckPhotoDetail_(detail))
        return { ok: false, error: 'photo-detail-invalid' };
    }
    records.push({
      vid: v.vid,
      build: v.build,
      c,
      f,
      fact: x.fact,
      value,
      detail: t16Mask_(detail),
    });
  }
  return { ok: true, records };
}

// ---------------------------------------------------------------- まとめ

function t16Detail_(text) {
  try {
    const v = JSON.parse(text);
    return v !== null && typeof v === 'object' ? v : {};
  } catch (err) {
    return {};
  }
}

// 行（9列）を、扱いやすい形にする
function t16ToRecord_(r) {
  return {
    source: String(r[1]),
    build: String(r[2]),
    vid: String(r[3]),
    c: String(r[4]),
    f: String(r[5]),
    fact: String(r[6]),
    value: String(r[7]),
    json: t16Detail_(String(r[8])),
  };
}

function t16Result_(scenario, verdict, basis) {
  const impact = T16_IMPACTS[scenario + '/' + verdict];
  if (impact === undefined) throw new Error('判定の表にない: ' + scenario + ' / ' + verdict);
  return { scenario, verdict, basis, impact };
}
function t16Unknown_(scenario, missing) {
  return {
    scenario,
    verdict: '確認していない',
    basis: '足りない事実: ' + missing,
    impact: '',
  };
}

// 訪問（vid ごとの行）を、最初に現れた順に並べる
function t16Visits_(records) {
  const byVid = new Map();
  for (const r of records) {
    if (r.vid === '') continue;
    let v = byVid.get(r.vid);
    if (!v) {
      v = {
        vid: r.vid,
        c: r.c,
        f: r.f,
        device: '',
        doget: '',
        admincall: '',
        client: '',
        guidance: '',
        dep: '',
        depIndex: -1,
      };
      byVid.set(r.vid, v);
    }
    if (r.fact === 'ua') v.device = r.value;
    else if (r.fact === 'doget') v.doget = r.value;
    else if (r.fact === 'admincall') v.admincall = r.value;
    else if (r.fact === 'client') v.client = r.value;
    else if (r.fact === 'guidance') v.guidance = r.value;
    else if (r.fact === 'geturl' && r.json.from === 'doget') {
      v.dep = typeof r.json.dep === 'string' ? r.json.dep : '';
      v.depIndex = records.indexOf(r);
    }
  }
  return [...byVid.values()];
}

function t16Summarize_(rows) {
  const all = rows.map(t16ToRecord_);
  let setupAt = -1;
  for (let i = 0; i < all.length; i++) if (all[i].fact === 'setup') setupAt = i;
  const build = setupAt >= 0 ? all[setupAt].build : '';
  const used = setupAt >= 0 ? all.slice(setupAt + 1).filter((r) => r.build === build) : [];
  const droppedRows = setupAt >= 0 ? all.length - used.length - 1 : all.length;

  const visits = t16Visits_(used);
  const ok = (v) => v.admincall === 'ok';
  const pick = (device, c, f) =>
    visits.filter(
      (v) =>
        (device === null || v.device === device) &&
        (c === null || v.c === c) &&
        (f === null || v.f === f),
    );
  const count = (list) => '訪問 ' + list.length + ' 件';
  const results = [];

  // A1、A1-u0、A1-chrome、A5
  const allOkScenario = (scenario, list, okVerdict, ngVerdict, mixedVerdict) => {
    if (list.length === 0) return results.push(t16Unknown_(scenario, '該当する訪問の行'));
    const n = list.filter(ok).length;
    let verdict = ngVerdict;
    if (n === list.length) verdict = okVerdict;
    else if (n > 0 && mixedVerdict) verdict = mixedVerdict;
    results.push(t16Result_(scenario, verdict, count(list) + '、admincall が ok: ' + n + ' 件'));
  };
  allOkScenario('A1', pick('ios-safari', 'a', 'plain'), '通る', '通らない', '回によって違う');
  allOkScenario('A1-u0', pick('ios-safari', 'a', 'u0'), '開けて通る', '開けたが通らない');
  allOkScenario('A1-chrome', pick('ios-chrome', 'a', 'plain'), '通る', '通らない');

  // A2
  const b = pick(null, 'b', null);
  if (b.length === 0) results.push(t16Unknown_('A2', 'c が b の訪問の行'));
  else if (b.some(ok)) results.push(t16Result_('A2', '通ってしまう', count(b)));
  else if (b.every((v) => v.client === 'rejected'))
    results.push(t16Result_('A2', '拒否される', count(b)));
  else results.push(t16Unknown_('A2', 'client が rejected の行'));

  // A3
  const aDef = pick(null, 'a-def', 'u0').filter((v) => v.doget !== '');
  if (aDef.length === 0) results.push(t16Unknown_('A3', 'c が a-def、f が u0 の doget の行'));
  else results.push(t16Result_('A3', '開ける', count(aDef)));

  // A5
  allOkScenario('A5', pick(null, 'a-def', 'u0'), '通る', '通らない');

  // A4
  const bDef = pick(null, 'b-def', 'u0');
  if (bDef.length === 0) results.push(t16Unknown_('A4', 'c が b-def、f が u0 の訪問の行'));
  else if (bDef.some(ok)) results.push(t16Result_('A4', '通ってしまう', count(bDef)));
  else if (bDef.every((v) => v.guidance === 'shown'))
    results.push(t16Result_('A4', '案内を出せる', count(bDef)));
  else results.push(t16Unknown_('A4', 'guidance が shown の行'));

  // A6
  const line = pick('ios-line', null, null);
  if (line.length === 0) results.push(t16Unknown_('A6', '端末 ios-line の訪問の行'));
  else if (line.every(ok)) results.push(t16Result_('A6', '通る', count(line)));
  else if (line.some((v) => !ok(v) && v.guidance === 'shown'))
    results.push(t16Result_('A6', '通らず、案内を出せる', count(line)));
  else results.push(t16Unknown_('A6', 'guidance が shown の行'));

  // G1、G2
  const menus = used.filter((r) => r.fact === 'geturl' && r.json.from === 'menu');
  const first = menus[0];
  const mainVisits = visits.filter((v) => ['a', 'b', 'b-def', 'a-def'].includes(v.c) && v.dep);
  if (!first) results.push(t16Unknown_('G1', 'geturl（送り元 menu）の行'));
  else if (first.value === 'exec') {
    if (mainVisits.length === 0) results.push(t16Unknown_('G1', '訪問の doget の geturl の行'));
    else {
      const same = mainVisits.every((v) => v.dep === first.json.dep);
      results.push(
        t16Result_('G1', same ? '使うデプロイの /exec' : '別のデプロイの /exec', count(mainVisits)),
      );
    }
  } else if (first.value === 'dev' || first.value === 'none')
    results.push(t16Result_('G1', '/dev か空', '種類: ' + first.value));
  else results.push(t16Result_('G1', 'ほかの形', '種類: ' + first.value));

  // 2つ目の訪問: c が none の訪問のうち、doget の印が1つ目と違う最初の訪問
  const noneVisit = first
    ? visits.find((v) => v.c === 'none' && v.dep && v.dep !== first.json.dep)
    : undefined;
  if (!first || !noneVisit)
    results.push(t16Unknown_('G2', '1つ目の menu の行と、印が1つ目と違う c が none の訪問'));
  else {
    const after = menus.find((r) => used.indexOf(r) > noneVisit.depIndex);
    if (!after) results.push(t16Unknown_('G2', 'c が none の訪問の後の menu の行'));
    else if (after.value !== 'exec')
      results.push(t16Result_('G2', 'ほかの値', '種類: ' + after.value));
    else if (after.json.dep === first.json.dep) results.push(t16Result_('G2', '1つ目を返す', ''));
    else if (after.json.dep === noneVisit.dep) results.push(t16Result_('G2', '2つ目を返す', ''));
    else results.push(t16Result_('G2', 'ほかの値', '印がどちらとも違う'));
  }

  // D1、D2、D-share、D4
  const drive = used.filter((r) => r.fact.startsWith('drive.'));
  const ofFact = (fact, method, target) =>
    drive.filter(
      (r) =>
        r.fact === fact &&
        (method === null || r.json.method === method) &&
        (target === null || r.json.target === target),
    );
  const createScenario = (scenario, method) => {
    const list = ofFact('drive.create', method, null);
    if (list.length === 0)
      return results.push(t16Unknown_(scenario, 'drive.create の行（' + method + '）'));
    const okCount = list.filter((r) => r.value === 'ok').length;
    results.push(
      t16Result_(scenario, okCount > 0 ? '作れる' : '作れない', 'ok: ' + okCount + ' 件'),
    );
  };
  createScenario('D1', 'driveapp');
  createScenario('D2', 'advanced');
  const shares = ofFact('drive.share', null, null);
  if (shares.length === 0) results.push(t16Unknown_('D-share', 'drive.share の行'));
  else
    results.push(
      t16Result_(
        'D-share',
        shares.some((r) => r.value === 'ok') ? '公開できる' : '公開できない',
        'drive.share: ' + shares.length + ' 件',
      ),
    );

  // D3
  const photos = used.filter((r) => r.fact === 'photo');
  const targets = visits.filter(
    (v) => v.c === 'b' || v.device === 'ios-safari' || v.device === 'ios-line',
  );
  const missingD3 = [];
  if (!targets.some((v) => v.c === 'b')) missingD3.push('c が b の訪問');
  if (!targets.some((v) => v.device === 'ios-safari')) missingD3.push('端末 ios-safari の訪問');
  if (!targets.some((v) => v.device === 'ios-line')) missingD3.push('端末 ios-line の訪問');
  const noPhoto = targets.filter((v) => !photos.some((r) => r.vid === v.vid));
  if (noPhoto.length > 0) missingD3.push('photo の行がない対象の訪問 ' + noPhoto.length + ' 件');
  if (photos.length === 0) missingD3.push('photo の行');
  if (missingD3.length > 0) results.push(t16Unknown_('D3', missingD3.join('、')));
  else {
    const works = (method) =>
      targets.every((v) =>
        photos.some((r) => r.vid === v.vid && r.json.method === method && r.value === 'load'),
      );
    const publicOk = T16_PUBLIC_METHODS.filter(works);
    if (publicOk.length > 0)
      results.push(t16Result_('D3', '公開リンクで出せる', '方法: ' + publicOk.join('、')));
    else if (works('data')) results.push(t16Result_('D3', 'API で返せば出せる', '方法: data'));
    else results.push(t16Result_('D3', '出せない', count(targets)));
  }

  // D4
  const manual = ofFact('drive.other', null, 'manual');
  if (manual.some((r) => r.value === 'ok'))
    results.push(t16Result_('D4', '読める', 'manual: ' + manual.length + ' 件'));
  else if (
    T16_FILES.every((m) => manual.some((r) => r.json.method === m && r.value === 'denied')) &&
    manual.every((r) => r.value === 'denied')
  )
    results.push(t16Result_('D4', '読めない', 'manual: ' + manual.length + ' 件'));
  else results.push(t16Unknown_('D4', 'drive.other（manual）が両方の方法で denied の行'));

  const deviceOf = new Map(visits.map((v) => [v.vid, v.device]));
  return {
    build,
    droppedRows,
    results,
    visits: visits.map((v) => ({
      c: v.c,
      f: v.f,
      device: v.device,
      doget: v.doget,
      admincall: v.admincall,
      client: v.client,
      guidance: v.guidance,
    })),
    photos: photos.map((r) => ({
      c: r.c,
      device: deviceOf.get(r.vid) || '',
      file: r.json.file || '',
      method: r.json.method || '',
      referrer: r.json.referrer || '',
      result: r.value,
      width: typeof r.json.width === 'number' ? r.json.width : null,
    })),
    drive: drive.map((r) => ({
      fact: r.fact,
      target: r.json.target || '',
      method: r.json.method || '',
      value: r.value,
      error: r.json.error || '',
    })),
    urls: used
      .filter((r) => r.fact === 'geturl')
      .map((r) => ({
        from: r.json.from || '',
        kind: r.value,
        dep: r.json.dep || '',
        u0: r.json.u0 === true,
      })),
  };
}
