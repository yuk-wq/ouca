// 文書が引く根拠と参照が実在するかを確認する（npm run check:docs の一部）。
// ここの関数は純粋関数。ファイルを読む部分は check-docs.mjs にある。
import { parseClosedIssues } from './check-trace.mjs';

const FENCE = /^\s*(```|~~~)/;

// コードブロックの中の行を null にした行の配列を返す（インラインのコードは残す）
function linesOutsideFences(text) {
  let fence = null;
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => {
      const m = FENCE.exec(line);
      if (fence) {
        if (m && m[1] === fence) fence = null;
        return null;
      }
      if (m) {
        fence = m[1];
        return null;
      }
      return line;
    });
}

// 行番号つきでコードブロックの外の行を回す
function eachLine(text, fn) {
  linesOutsideFences(text).forEach((line, i) => {
    if (line !== null) fn(line, i + 1);
  });
}

// ---------- 資料の一覧（sources.md） ----------

export const SOURCES_PATH = 'docs/to-be/sources.md';
export const SPIKES_PATH = 'docs/to-be/spikes.md';
const SOURCES_HEADER = ['ID', '資料と節', 'URL', '取得日', '原文', '主張'];
// 資料の ID は「-」を1つ以上含む（小文字の英単語を ID と読まないため）
const SOURCE_ID = /^[a-z][a-z0-9]*(-[a-z0-9]+)+$/;
const SOURCE_URL_PREFIXES = ['https://developers.google.com/', 'https://support.google.com/'];
const QUOTE_MIN_LEN = 10;

function splitCells(line) {
  const s = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

// 表を読む。rows は行ごとの内容、error は読めなかった理由
export function parseSources(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const h = lines.findIndex((l) => /^##\s+一覧\s*$/.test(l));
  if (h < 0) return { rows: [], error: '見出し「## 一覧」がない' };
  let t = -1;
  for (let i = h + 1; i < lines.length; i++) {
    if (/^#{1,6}\s/.test(lines[i])) break;
    if (lines[i].trim().startsWith('|')) {
      t = i;
      break;
    }
  }
  if (t < 0) return { rows: [], error: '「## 一覧」の下に表がない' };
  const header = splitCells(lines[t]);
  if (header.join('|') !== SOURCES_HEADER.join('|')) {
    return { rows: [], error: `表の見出し行は | ${SOURCES_HEADER.join(' | ')} | にする` };
  }
  const rows = [];
  for (let i = t + 2; i < lines.length && lines[i].trim().startsWith('|'); i++) {
    const [id, section, url, date, quote, claim] = splitCells(lines[i]);
    rows.push({
      line: i + 1,
      id: id ?? '',
      section: section ?? '',
      url: url ?? '',
      date: date ?? '',
      quote: quote ?? '',
      claim: claim ?? '',
    });
  }
  return { rows, error: null };
}

function isRealDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

// text が null のときは、sources.md がない
export function checkSources(text) {
  const v = (line, message) => ({ line, rule: 'source-format', message });
  if (text === null) return [v(1, `${SOURCES_PATH} がない`)];
  const { rows, error } = parseSources(text);
  if (error) return [v(1, error)];
  const out = [];
  const seen = new Set();
  for (const r of rows) {
    const bad = (m) => out.push(v(r.line, m));
    if (!SOURCE_ID.test(r.id))
      bad(`ID「${r.id}」は小文字の英数字とハイフンで、ハイフンを1つ以上含めて書く`);
    else if (seen.has(r.id)) bad(`ID「${r.id}」が重なっている`);
    seen.add(r.id);
    if (r.section === '') bad('資料と節が空');
    if (!SOURCE_URL_PREFIXES.some((p) => r.url.startsWith(p))) {
      bad(`URL は ${SOURCE_URL_PREFIXES.join(' か ')} で始める`);
    }
    if (!isRealDate(r.date)) bad(`取得日「${r.date}」は実在する YYYY-MM-DD で書く`);
    if ([...r.quote].length < QUOTE_MIN_LEN) bad(`原文は${QUOTE_MIN_LEN}字以上にする`);
    if (r.quote.includes('`'))
      bad('原文に逆引用符（`）を入れない。原文はページの文の写しで、書式の記号を含めない');
    if (r.claim === '') bad('主張が空');
  }
  return out;
}

export function sourceIds(text) {
  return new Set(text === null ? [] : parseSources(text).rows.map((r) => r.id));
}

// ---------- 技術検証の項目（spikes.md） ----------

const ITEM = '[A-Z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*'; // S12、P3-throw、D-consent、README
const SYMBOL_ITEM = new RegExp(`^${ITEM}$`);

function expandRange(a, b) {
  const ma = /^([A-Z]+)(\d+)$/.exec(a);
  const mb = /^([A-Z]+)(\d+)$/.exec(b);
  if (!ma || !mb || ma[1] !== mb[1]) return [a, b];
  const width = ma[2].length;
  const out = [];
  for (let n = +ma[2]; n <= +mb[2]; n++) out.push(ma[1] + String(n).padStart(width, '0'));
  return out;
}

function labelKeys(title) {
  const keys = [];
  let m;
  if ((m = /^(\d+)\./.exec(title))) keys.push(m[1]);
  else if ((m = /^(読み込み方式 \d+)\./.exec(title))) keys.push(m[1]);
  else if (/^追加の確認\./.test(title)) keys.push('追加の確認');
  else {
    const lead = new RegExp(`^(${ITEM}(?:〜${ITEM})?(?:、${ITEM}(?:〜${ITEM})?)*)(?=\\s|$)`).exec(
      title,
    );
    if (lead) {
      for (const part of lead[1].split('、')) {
        const [a, b] = part.split('〜');
        keys.push(...(b ? expandRange(a, b) : [a]));
      }
    }
  }
  // 見出しの途中で「、」の後ろに書いた記号（P3 の見出しの P3-throw）
  for (const x of title.matchAll(new RegExp(`、(${ITEM})(?=\\s|、|$)`, 'g'))) {
    if (/[\d-]/.test(x[1])) keys.push(x[1]);
  }
  return keys;
}

// 節（T1-3 など）から項目の鍵の集合への対応
export function parseSpikes(text) {
  const map = new Map();
  let cur = null;
  eachLine(text, (line) => {
    const sec = /^##\s+(T\d+-\d+)(?=\s|$)/.exec(line);
    if (sec) {
      cur = new Set();
      map.set(sec[1], cur);
      return;
    }
    if (/^##\s/.test(line)) {
      cur = null;
      return;
    }
    const h = /^#{3,4}\s+(.*?)\s*$/.exec(line);
    if (h && cur) for (const k of labelKeys(h[1])) cur.add(k);
  });
  return map;
}

// 引用の項目の並び。数、追加の確認、記号（数か「-」を含むもの。T1-6 のような節は除く）、範囲
const SYM =
  '(?!T\\d+-\\d+(?![A-Za-z0-9]))[A-Z][A-Za-z]*(?:\\d[A-Za-z0-9]*(?:-[A-Za-z0-9]+)*|(?:-[A-Za-z0-9]+)+)';
const CITE_ITEM = `(?:追加の確認|\\d+|${SYM}(?:〜${SYM})?)`;
const CITE_SEP = '(?:、|\\s?と\\s?)';
const SPIKE_CITE = new RegExp(
  `T(\\d+)-(\\d+)(?:（[^）]*）)?\\s?の\\s?(${CITE_ITEM}(?:${CITE_SEP}${CITE_ITEM})*)`,
  'g',
);
const LOAD_CITE = /読み込み方式 (\d+)/g;

// 項目の並びを、1つずつの引用に分ける。範囲は1つの引用にまとめ、鍵はその全部
function citedItems(list) {
  const items = [];
  for (const part of list.split(new RegExp(CITE_SEP))) {
    const [a, b] = part.split('〜');
    if (/^\d+$/.test(a) || a === '追加の確認') items.push({ label: a, keys: [a] });
    else if (SYMBOL_ITEM.test(a) && /[\d-]/.test(a)) {
      items.push({ label: part, keys: b ? expandRange(a, b) : [a] });
    }
  }
  return items;
}

// 「資料 ID」「資料 `ID`」「資料: ID」「資料：ID」
const SOURCE_ID_PATTERN = '[a-z][a-z0-9]*(?:-[a-z0-9]+)+';
const SOURCE_CITE = new RegExp(
  `資料(?:\\s|[:：]\\s?)\`?(${SOURCE_ID_PATTERN})(?![A-Za-z0-9-])`,
  'g',
);

// ctx: { spikes: parseSpikes の結果, sourceIds: Set }
export function checkCitations(text, { spikes, sourceIds: ids }) {
  const out = [];
  eachLine(text, (line, no) => {
    for (const m of line.matchAll(SPIKE_CITE)) {
      const sec = `T${m[1]}-${m[2]}`;
      const keys = spikes.get(sec);
      if (!keys) {
        out.push({
          line: no,
          rule: 'unknown-spike',
          message: `spikes.md に節「${sec}」がない（「${m[0]}」）`,
        });
        continue;
      }
      for (const item of citedItems(m[3])) {
        if (!item.keys.every((k) => keys.has(k))) {
          out.push({
            line: no,
            rule: 'unknown-spike',
            message: `spikes.md の ${sec} に項目「${item.label}」がない（「${m[0]}」）`,
          });
        }
      }
    }
    for (const m of line.matchAll(LOAD_CITE)) {
      const keys = spikes.get('T1-1');
      if (!keys || !keys.has(`読み込み方式 ${m[1]}`)) {
        out.push({
          line: no,
          rule: 'unknown-spike',
          message: `spikes.md の T1-1 に項目「読み込み方式 ${m[1]}」がない`,
        });
      }
    }
    for (const m of line.matchAll(SOURCE_CITE)) {
      if (!ids.has(m[1])) {
        out.push({
          line: no,
          rule: 'unknown-source',
          message: `${SOURCES_PATH} の一覧にない資料「資料 ${m[1]}」`,
        });
      }
    }
  });
  return out;
}

export function checkSourceUrls(text) {
  const out = [];
  eachLine(text, (line, no) => {
    for (const m of line.matchAll(
      /https?:\/\/(?:developers|support)\.google\.com[^\s)\]>`'"、。）」]*/g,
    )) {
      out.push({
        line: no,
        rule: 'source-url',
        message: `公式の資料の URL「${m[0]}」を直接書かない。公式の資料は sources.md に載せ、\`資料 <ID>\` で引く`,
      });
    }
  });
  return out;
}

// ---------- 文書の参照 ----------

const ALIASES = [
  ['設計書', 'docs/to-be/design.md'],
  ['受け渡しの文書', 'docs/to-be/delivery-flow.md'],
];
const SECTION_LIST = '§\\d+(?:\\.\\d+)*(?:、§\\d+(?:\\.\\d+)*)*';
const MD_PATH = '(?<![\\w./-])`?((?:[\\w.-]+/)*[\\w-]+\\.md)`?'; // 文章の中のパス（コードにしなくてもよい）
const PATH_SECTION = new RegExp(`${MD_PATH}\\s?[（(]?(${SECTION_LIST})`, 'g');
const ALIAS_SECTION = new RegExp(
  `(${ALIASES.map((a) => a[0]).join('|')})\\s?(${SECTION_LIST})`,
  'g',
);
const PATH_QUOTE = new RegExp(`${MD_PATH} の((?:「[^」]+」)+)`, 'g');
const SAME_SECTION = new RegExp(`同\\s?(${SECTION_LIST})`, 'g');
const ANY_SECTION = /§(\d+(?:\.\d+)*)/g;

function hasSection(docText, num) {
  const re = new RegExp(`^#{1,6}\\s+${num.replace(/\./g, '\\.')}(?=\\.?(?:\\s|$))`);
  return docText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .some((l) => re.test(l));
}

// 本文の部分一致で通すのは、引いた文がこの字数以上のときだけ（短い語で節でないものが通らないように）
const QUOTE_BODY_MIN_LEN = 10;

// 見出しの文字列、番号を除いたもの、番号と末尾の括弧書き（「（V4〜V7）」など）を除いたもの
function headingNames(text) {
  const names = new Set();
  for (const l of text.split('\n')) {
    if (!/^#{1,6}\s/.test(l)) continue;
    const h = l.replace(/^#{1,6}\s+/, '').trim();
    const noNum = h.replace(/^\d+(?:\.\d+)*\.?\s+/, '');
    names.add(h);
    names.add(noNum);
    names.add(noNum.replace(/\s*[（(][^）)]*[）)]$/, ''));
  }
  return names;
}

function hasQuote(docText, quote) {
  const text = docText.replace(/\r\n/g, '\n');
  const q = quote.trim();
  if (headingNames(text).has(q)) {
    return true;
  }
  return [...q].length >= QUOTE_BODY_MIN_LEN && text.includes(q);
}

// 前の § に続く § をつなぐ言葉（「設計書 §2.14 の「検証の内容」と、§2.0」の「の「…」と、」など）
const CONNECTOR = /^(?:\s*の「[^」]*」)?\s*(?:、|と、?|か|や)\s*$/;
const OLD_DESIGN_SECTION = new RegExp(`以前の設計\\s?${SECTION_LIST}`, 'g');

// ctx: { resolve(path) -> 文書の本文か null, self: その文書自身の本文か null }
// パスの付かない § は、前の参照に「、」「と」などでつながっていればその文書を、そうでなければその文書自身を指す
// （self が null のときは、自分を指す § は調べない）
export function checkLinks(text, { resolve, self }) {
  const out = [];
  const add = (no, message) => out.push({ line: no, rule: 'broken-ref', message });
  eachLine(text, (line, no) => {
    const items = []; // 番号の並びを持つ参照 { start, end, doc, label }（doc が null なら照らさない）
    const checkNums = (doc, label, list) => {
      for (const n of list.match(/\d+(?:\.\d+)*/g)) {
        if (!hasSection(doc, n)) add(no, `${label} に §${n} の見出しがない`);
      }
    };
    const addRef = (m, path, label, list) => {
      const doc = resolve(path);
      if (doc === null) add(no, `参照先の文書「${path}」が見つからない`);
      else checkNums(doc, label, list);
      items.push({ start: m.index, end: m.index + m[0].length, doc, label });
    };
    for (const m of line.matchAll(PATH_SECTION)) addRef(m, m[1], `\`${m[1]}\``, m[2]);
    for (const m of line.matchAll(ALIAS_SECTION)) {
      const path = ALIASES.find((a) => a[0] === m[1])[1];
      addRef(m, path, `${m[1]}（${path}）`, m[2]);
    }
    for (const m of line.matchAll(OLD_DESIGN_SECTION)) {
      items.push({ start: m.index, end: m.index + m[0].length, doc: null, label: '' });
    }
    for (const m of line.matchAll(PATH_QUOTE)) {
      const doc = resolve(m[1]);
      if (doc === null) add(no, `参照先の文書「${m[1]}」が見つからない`);
      else {
        for (const q of m[2].matchAll(/「([^」]+)」/g)) {
          if (!hasQuote(doc, q[1])) add(no, `\`${m[1]}\` に「${q[1]}」の見出しも文もない`);
        }
      }
    }
    // 「同 §N」は、同じ行の直前のパスの文書を指す
    for (const m of line.matchAll(SAME_SECTION)) {
      const prev = items.filter((r) => r.end <= m.index).sort((x, y) => y.end - x.end)[0];
      const target = prev ?? { doc: self, label: 'この文書' };
      if (target.doc !== null) checkNums(target.doc, target.label, m[1]);
      items.push({ ...target, start: m.index, end: m.index + m[0].length });
    }
    for (const m of line.matchAll(ANY_SECTION)) {
      if (items.some((r) => m.index >= r.start && m.index < r.end)) continue;
      const prev = items.filter((r) => r.end <= m.index).sort((x, y) => y.end - x.end)[0];
      let target;
      if (prev && CONNECTOR.test(line.slice(prev.end, m.index))) target = prev;
      else target = { doc: self, label: 'この文書' };
      if (target.doc !== null && !hasSection(target.doc, m[1])) {
        add(no, `${target.label} に §${m[1]} の見出しがない`);
      }
      items.push({ ...target, start: m.index, end: m.index + m[0].length });
    }
  });
  return out;
}

// ---------- 作業の決まりの写し ----------

export const DUP_MIN_LEN = 40;
// 見出しの名前を「」で囲んだ参照は、写しと読まない。見出しにない名前の「」は比べる
function normalizedLines(text, names) {
  return linesOutsideFences(text).map((line) => {
    if (line === null) return '';
    const s = line
      .replace(/`[^`]*`/g, '')
      .replace(/「([^「」]*)」/g, (m, name) => (names.has(name) ? '' : m))
      .replace(/^\s*(?:[-*+]|\d+\.)\s+/, '')
      .replace(/\|/g, '')
      .replace(/\s+/g, '');
    return /^[-:=*_]*$/.test(s) ? '' : s;
  });
}

// files は正本の順。後ろのファイルの行が、前のファイルと同じ連なりを持てば違反にする
export function checkDuplicates(files, { minLen = DUP_MIN_LEN } = {}) {
  const out = [];
  const names = new Set(files.flatMap(({ text }) => [...headingNames(text)]));
  const seen = new Map(); // 連なり -> 前のファイルの最初の場所
  files.forEach(({ file, text }, idx) => {
    const found = new Map();
    normalizedLines(text, names).forEach((s, i) => {
      if (s.length < minLen) return;
      let hit = null;
      for (let p = 0; p + minLen <= s.length; p++) {
        const g = s.slice(p, p + minLen);
        const prev = seen.get(g);
        if (prev && (hit === null || prev.idx < hit.idx)) hit = prev;
        if (!found.has(g)) found.set(g, { file, line: i + 1, idx });
      }
      if (hit) {
        out.push({
          file,
          line: i + 1,
          rule: 'duplicate-rule',
          message: `${hit.file}:${hit.line} と同じ${minLen}字の連なりがある。正本を1か所にし、ほかは参照にする`,
        });
      }
    });
    for (const [g, loc] of found) if (!seen.has(g)) seen.set(g, loc);
  });
  return out;
}

// ---------- 同じ見出し ----------

export function checkDuplicateHeadings(text) {
  const out = [];
  const seen = new Map();
  eachLine(text, (line, no) => {
    const h = /^(#{1,6})\s+(.*?)\s*$/.exec(line);
    if (!h) return;
    const key = `${h[1].length} ${h[2]}`;
    if (seen.has(key)) {
      out.push({
        line: no,
        rule: 'duplicate-heading',
        message: `${seen.get(key)} 行目と同じ見出し「${h[2]}」がある。1か所にまとめる`,
      });
    } else seen.set(key, no);
  });
  return out;
}

// ---------- 資料を名前で書いた文 ----------

const SOURCE_NAMED = new RegExp(`資料(?:\\s|[:：]\\s?)\`?${SOURCE_ID_PATTERN}`);
const BY_NAME = /Class [A-Z]\w+|の資料|資料（/;
const UNCONFIRMED = '未確認';

export function checkSourceByName(text) {
  const out = [];
  const add = (no, message) => out.push({ line: no, rule: 'source-by-name', message });
  const lines = linesOutsideFences(text);
  let sourceCol = null; // 今の表の「資料」の列の番号
  lines.forEach((line, i) => {
    if (line === null) {
      sourceCol = null;
      return;
    }
    const no = i + 1;
    if (!line.trim().startsWith('|')) {
      sourceCol = null;
      if (/^#{1,6}\s/.test(line)) return; // 見出しの文は、資料の名前として書いた文ではない
      if (BY_NAME.test(line) && !SOURCE_NAMED.test(line) && !line.includes(UNCONFIRMED)) {
        add(no, '資料を名前で書いている。`資料 <ID>` で引くか、「未確認」と書く');
      }
      return;
    }
    const cells = splitCells(line);
    const prevIsTable = i > 0 && lines[i - 1] !== null && lines[i - 1].trim().startsWith('|');
    if (!prevIsTable) {
      const col = cells.indexOf('資料');
      sourceCol = col >= 0 ? col : null;
      return;
    }
    if (/^[\s:|-]+$/.test(line)) return;
    if (sourceCol !== null) {
      const cell = cells[sourceCol] ?? '';
      if (!SOURCE_NAMED.test(cell) && !cell.includes(UNCONFIRMED)) {
        add(no, '「資料」の列には `資料 <ID>` を書く（確認していなければ「未確認」）');
      }
    } else if (BY_NAME.test(line) && !SOURCE_NAMED.test(line) && !line.includes(UNCONFIRMED)) {
      add(no, '資料を名前で書いている。`資料 <ID>` で引くか、「未確認」と書く');
    }
  });
  return out;
}

// ---------- リポジトリの中のパス ----------

const REPO_PATH = /^(?:src|scripts|test|docs|\.claude|\.github)\//;

// exists(パス) は、リポジトリの根からの相対パスが実在するか。
// onlySection を渡すと、その番号の見出し（「## 1. …」）の節の中だけを見る
export function checkMissingPaths(text, { exists, onlySection } = {}) {
  const out = [];
  let activeLevel = onlySection === undefined ? 0 : null;
  eachLine(text, (line, no) => {
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h && onlySection !== undefined) {
      const level = h[1].length;
      if (activeLevel !== null && level <= activeLevel) activeLevel = null;
      const num = /^(\d+(?:\.\d+)*)(?=\.?(?:\s|$))/.exec(h[2]);
      if (activeLevel === null && num && num[1] === onlySection) activeLevel = level;
    }
    if (activeLevel === null) return;
    for (const m of line.matchAll(/`([^`\s]+)`/g)) {
      const path = m[1];
      if (!REPO_PATH.test(path)) continue;
      const glob = path.search(/[*<]/);
      const target = glob < 0 ? path : path.slice(0, path.slice(0, glob).lastIndexOf('/'));
      if (!exists(target)) {
        out.push({
          line: no,
          rule: 'missing-path',
          message: `実在しないパス「${path}」（${glob < 0 ? '' : '手前のフォルダ '}${target}）`,
        });
      }
    }
  });
  return out;
}

// ---------- 根拠のない上限 ----------

// 上限の数が出やすい GAS のサービス名（Utilities、Session、ScriptApp は上限を書く場面がなく、
// 出力の字数などの数が誤検出になるので入れない）
export const GAS_SERVICES = [
  'MailApp',
  'GmailApp',
  'CacheService',
  'PropertiesService',
  'LockService',
  'UrlFetchApp',
  'SpreadsheetApp',
  'DriveApp',
  'HtmlService',
  'ContentService',
];

const UNIT = '(?:通|回|件|KB|MB|秒|分|時間|字)';
const DIGIT = '[0-9０-９]';
// 5万字、4万5千字 のように、漢数字の位が続く書き方も数として読む
const LIMIT_NUMBER = new RegExp(`${DIGIT}+(?:\\s?[万千百十億]\\s?${DIGIT}*)*\\s?${UNIT}`);
// 上限を言う書き方だけを違反にする（プロジェクトが自分で決めた数を誤検出しないため）。
// 数と単位の直後の「まで」「以内」「以下」、または同じ行の「上限」「最大」「最長」「最小」
const LIMIT_BOUNDED = new RegExp(`${LIMIT_NUMBER.source}\\s?(?:まで|以内|以下)`);
const LIMIT_WORD = /上限|最大|最長|最小/;
const SERVICE_RE = new RegExp(`(?<![A-Za-z0-9_])(${GAS_SERVICES.join('|')})(?![A-Za-z0-9_])`);
const SPIKE_CITATION = new RegExp(`T\\d+-\\d+(?:（[^）]*）)?\\s?の\\s?|読み込み方式 \\d+`);

// GAS のサービス名と、数と単位が同じ行にあり、根拠（資料 <ID>、spikes.md の項目、未確認）がない行
export function checkUnsourcedLimits(text) {
  const out = [];
  eachLine(text, (line, no) => {
    if (/^#{1,6}\s/.test(line)) return;
    const service = SERVICE_RE.exec(line);
    if (!service || !LIMIT_NUMBER.test(line)) return;
    if (!LIMIT_BOUNDED.test(line) && !LIMIT_WORD.test(line)) return;
    if (SOURCE_NAMED.test(line) || SPIKE_CITATION.test(line) || line.includes(UNCONFIRMED)) return;
    out.push({
      line: no,
      rule: 'unsourced-limit',
      message: `${service[1]} の数と単位に根拠がない。\`資料 <ID>\` か spikes.md の項目を引くか、「未確認」と書く`,
    });
  });
  return out;
}

// ---------- 用語の表の写し ----------

// 表を、見出し行の1列目で種類を決めて読む。kinds は 見出しの1列目 -> 'define'（語の定義）か 'skip'
// 各行の { cells, line, header } を返す。表の外に出たら、見出し行の読みを忘れる
function* tableRows(text, kinds) {
  let kind = null;
  let header = null;
  const lines = linesOutsideFences(text);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line === null || !/^\s*\|/.test(line)) {
      kind = null;
      header = null;
      continue;
    }
    const cells = splitCells(line);
    if (kind === null && header === null) {
      kind = kinds[cells[0]] ?? 'other';
      header = cells;
      continue;
    }
    if (/^[-:\s|]*$/.test(line)) continue;
    yield { kind, cells, line: i + 1 };
  }
}

// 用語集の定義の行を、語ごとに集める（語 -> [{ line, meaning }]）
function glossaryTerms(glossaryText) {
  const terms = new Map();
  for (const { kind, cells, line } of tableRows(glossaryText, { 言葉: 'define', 用語: 'define' })) {
    if (kind !== 'define') continue;
    if (!terms.has(cells[0])) terms.set(cells[0], []);
    terms.get(cells[0]).push({ line, meaning: cells[1] ?? '' });
  }
  return terms;
}

export function checkTermDuplicates(glossaryText) {
  const out = [];
  for (const [word, defs] of glossaryTerms(glossaryText)) {
    if (defs.length < 2) continue;
    out.push({
      line: defs[1].line,
      rule: 'term-duplicate',
      message: `用語集で「${word}」を ${defs.map((d) => d.line).join('、')} 行目の${defs.length}行で定義している。1行にまとめる`,
    });
  }
  return out;
}

// 文書の「## 用語」の節の表の各行が、用語集の語と意味に合うかを調べる
export function checkTermCopies(text, glossaryText) {
  const terms = glossaryTerms(glossaryText);
  const lines = linesOutsideFences(text);
  // 「## 用語」の節の行だけを残す
  let inSection = false;
  const section = lines.map((line) => {
    const h = line === null ? null : /^##\s+(.*?)\s*$/.exec(line);
    if (h) inSection = h[1] === '用語';
    return inSection ? line : null;
  });
  const out = [];
  for (const { kind, cells, line } of tableRows(section.map((l) => l ?? '').join('\n'), {
    用語: 'define',
  })) {
    if (kind !== 'define') continue;
    const defs = terms.get(cells[0]);
    if (!defs) {
      out.push({ line, rule: 'term-copy', message: `用語「${cells[0]}」が用語集にない` });
    } else if (!defs.some((d) => d.meaning === (cells[1] ?? ''))) {
      out.push({
        line,
        rule: 'term-copy',
        message: `用語「${cells[0]}」の意味が用語集（${defs[0].line} 行目）と違う。用語集の文をそのまま写す`,
      });
    }
  }
  return out;
}

// ---------- 表のセルの数 ----------

const SEPARATOR_CELL = /^:?-+:?$/;

export function checkTableCells(text) {
  const out = [];
  const lines = linesOutsideFences(text);
  const isRow = (l) => l !== null && l.trim().startsWith('|');
  let head = null; // 今の表の見出しのセルの数
  lines.forEach((line, i) => {
    if (!isRow(line)) {
      head = null;
      return;
    }
    const cells = splitCells(line);
    if (head === null) {
      const next = lines[i + 1];
      if (isRow(next) && splitCells(next).every((c) => SEPARATOR_CELL.test(c))) head = cells.length;
      return;
    }
    if (cells.every((c) => SEPARATOR_CELL.test(c))) return;
    if (cells.length !== head) {
      out.push({
        line: i + 1,
        rule: 'table-cells',
        message: `表の行のセルが ${cells.length} 個で、見出しの ${head} 個と違う。GitHub では行が崩れる（コードの囲みの中の縦線も区切りに数える。セルの中の縦線は \\| と書く）`,
      });
    }
  });
  return out;
}

// ---------- 文書の決定の日付の印 ----------

export function checkDecisionDates(text) {
  const out = [];
  eachLine(text, (line, no) => {
    const plain = line.replace(/`[^`]*`/g, (s) => ' '.repeat(s.length));
    if (/(?<![\w-])20\d\d-\d\d-\d\d(?![\d-])/.test(plain)) {
      out.push({
        line: no,
        rule: 'decision-date',
        message:
          '文書に決定の日付を書かない。決めた経緯は Issue と git の履歴に置き、文書は今の設計と理由だけにする',
      });
    }
  });
  return out;
}

// ---------- テストダブルの表の根拠の列 ----------

const FAKE_BASIS_COLUMN = '本物と同じにする点（根拠）';

// テストダブルの表（見出しのセルに根拠の列がある表）で、根拠の列のセルに「未確認」があれば違反にする
export function checkFakeBasis(text) {
  const out = [];
  const lines = linesOutsideFences(text);
  const isRow = (l) => l !== null && l.trim().startsWith('|');
  let col = null; // 今の表の根拠の列の位置（対象の表でなければ null）
  let inTable = false;
  lines.forEach((line, i) => {
    if (!isRow(line)) {
      col = null;
      inTable = false;
      return;
    }
    const cells = splitCells(line);
    if (!inTable) {
      inTable = true;
      const idx = cells.indexOf(FAKE_BASIS_COLUMN);
      const next = lines[i + 1];
      const hasSeparator = isRow(next) && splitCells(next).every((c) => SEPARATOR_CELL.test(c));
      col = idx >= 0 && hasSeparator ? idx : null;
      return;
    }
    if (col === null || cells.every((c) => SEPARATOR_CELL.test(c))) return;
    if ((cells[col] ?? '').includes('未確認')) {
      out.push({
        line: i + 1,
        rule: 'fake-basis-unconfirmed',
        message: `「${FAKE_BASIS_COLUMN}」の列に「未確認」がある。根拠のない点は「違い得る点」の列に移す`,
      });
    }
  });
  return out;
}

// ---------- U-2 へ送った確認 ----------

// 見出し（行頭の「## 名前」）の節の中の行を返す。コードブロックの中は除く
function sectionLines(text, name) {
  const out = [];
  let inside = false;
  for (const line of linesOutsideFences(text)) {
    if (line === null) continue;
    if (/^## /.test(line)) inside = line.replace(/^## /, '').trim() === name;
    else if (inside) out.push(line);
  }
  return out;
}

// PR の本文の「確認していないこと」の範囲。始まりは、箇条書き（番号付きとチェックボックスを含む）、
// 見出し、太字のどれか。終わりは、始まりより上位か同じ階層の見出し、または「## 」の見出し。
function unconfirmedRange(prBody) {
  const lines = linesOutsideFences(prBody).map((l) => l ?? '');
  const KEY = '確認していないこと';
  const startRe = new RegExp(
    `^(?:\\s*(?:[-*]|\\d+\\.)\\s+(?:\\[[ xX]\\]\\s*)?|\\s*\\*\\*|(#{1,6})\\s+)${KEY}`,
  );
  let start = -1;
  let level = 2;
  for (let i = 0; i < lines.length && start < 0; i++) {
    const m = startRe.exec(lines[i]);
    if (m) {
      start = i;
      if (m[1]) level = Math.max(m[1].length, 2);
    }
  }
  if (start < 0) return [];
  const out = [{ no: start + 1, text: lines[start] }];
  for (let i = start + 1; i < lines.length; i++) {
    const h = /^(#{1,6})\s/.exec(lines[i]);
    if (h && h[1].length <= level) break;
    out.push({ no: i + 1, text: lines[i] });
  }
  return out;
}

// PR の本文が U-2 などの実機確認へ送った確認を、実機確認の Issue の受け入れ基準が持つかを確かめる。
// fetchBody は Issue の番号から本文を返す非同期の関数（失敗はそのまま投げる）
export async function checkU2Handoff(prBody, fetchBody) {
  const out = [];
  const range = unconfirmedRange(prBody);
  const numbered = new Set(); // 実機確認の Issue の番号
  const withNumber = new Set(); // 番号が付いた U-<数>
  const bare = new Map(); // 番号が付かない U-<数> と、最初に出る行
  // U の後のハイフンは、半角のほか ‐ ‑ − － も認める。番号は （#M）、(#M)、「、#M」のどれか
  const ref = /U[-‐‑−－](\d+)(\s*[（(]\s*#(\d+)\s*[）)]|\s*、\s*#(\d+))?/g;
  for (const { no, text } of range) {
    for (const m of text.matchAll(ref)) {
      const issue = m[3] ?? m[4];
      if (issue) {
        withNumber.add(m[1]);
        numbered.add(+issue);
      } else if (!bare.has(m[1])) bare.set(m[1], no);
    }
  }
  for (const [id, no] of bare) {
    if (withNumber.has(id)) continue;
    out.push({
      line: no,
      rule: 'u2-issue-number',
      message: `U-${id} の Issue の番号を、U-${id}（#番号）の形で書く`,
    });
  }
  const outsideCode = linesOutsideFences(prBody)
    .map((l) => (l ?? '').replace(/`[^`]*`/g, ''))
    .join('\n');
  const closes = parseClosedIssues(outsideCode);
  for (const m of numbered) {
    if (closes.includes(m)) continue;
    const body = await fetchBody(m);
    const items = sectionLines(body, '受け入れ基準');
    for (const n of closes) {
      if (!items.some((l) => new RegExp(`#${n}(?!\\d)`).test(l))) {
        out.push({
          line: range[0]?.no ?? 1,
          rule: 'u2-handoff-missing',
          message: `#${m} の受け入れ基準に、この PR が閉じる #${n} の番号を付けた確認の項目がない。#${m} の受け入れ基準に項目を足してから、CI の実行をやり直す`,
        });
      }
    }
  }
  return out;
}
