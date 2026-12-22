// Issue の要件のシナリオが、テストか実機の手順か決まりの文書で押さえられているかを確認する（npm run check:trace）。
// 判断は純粋関数。Issue の本文の取得（gh）とファイルの読み込みは、その下に分けてある。
import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'vite';
import { isTestFile } from './test-files.mjs';

const REPO = 'yuk-wq/ouca';

// タグ → 判定の種類
const TAG_KINDS = { 実機: 'device', 文書: 'document' };

// Issue の本文の、gherkin のブロックの「シナリオ:」の名前と、直前の行のタグを取り出す
export function parseScenarios(body) {
  const scenarios = [];
  let inBlock = false;
  let prev = '';
  for (const raw of body.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trim();
    const fence = /^```(.*)$/.exec(line);
    if (fence) {
      inBlock = !inBlock && fence[1].trim() === 'gherkin';
      prev = '';
      continue;
    }
    if (!inBlock) continue;
    const m = /^シナリオ(?:アウトライン)?:\s*(.+)$/.exec(line);
    if (m) {
      const tags = prev.startsWith('@') ? prev.split(/\s+/).map((t) => t.replace(/^@/, '')) : [];
      const tag = tags.find((t) => t in TAG_KINDS) ?? null;
      scenarios.push({ name: m[1].trim(), tag, outline: line.startsWith('シナリオアウトライン') });
    }
    if (line !== '') prev = line;
  }
  return scenarios;
}

// コメントを空白にする（文字列の中は残す。改行は残して行を保つ）
function blankComments(text) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const two = text.slice(i, i + 2);
    if (two === '//') {
      while (i < text.length && text[i] !== '\n') ((out += ' '), i++);
    } else if (two === '/*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end < 0 ? text.length : end + 2;
      out += text.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
    } else if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < text.length && text[j] !== c) j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

// 実行しないテスト（todo、skip、skipIf）は数えない
const TEST_CALL =
  /\b(?:describe|it|test)((?:\.\w+)*)(?:\((?:[^()]|\([^()]*\))*\))?\(\s*(['"`])((?:\\.|(?!\2)[^\\])*)\2/g;
const NOT_RUN = /^(?:todo|skip|skipIf)$/;

// テストの名前に、シナリオの名前がそのまま入っているか（名前の続きが文字なら、一部だけの一致とみなす）
function includesScenario(testName, scenario, outline) {
  const keys = [`シナリオ: ${scenario}`, ...(outline ? [`シナリオアウトライン: ${scenario}`] : [])];
  return keys.some((key) => {
    let at = testName.indexOf(key);
    while (at >= 0) {
      const next = testName[at + key.length];
      if (next === undefined || !/[\p{L}\p{N}]/u.test(next)) return true;
      at = testName.indexOf(key, at + 1);
    }
    return false;
  });
}

// files: { path, content }[]。シナリオの名前を含むテスト（describe、it、test）を { file, line, name }[] で返す。
// others: 同じ Issue のほかのシナリオ。この名前で始まる、より長い名前のシナリオに当たるテストは、数えない
export function findScenarioTests(scenario, files, { outline = false, others = [] } = {}) {
  const longer = others.filter(
    (o) => o.name.length > scenario.length && o.name.startsWith(scenario),
  );
  const found = [];
  for (const { path, content } of files) {
    const text = blankComments(content);
    for (const m of text.matchAll(TEST_CALL)) {
      if (m[1].split('.').some((mod) => NOT_RUN.test(mod))) continue;
      const name = m[3];
      if (!includesScenario(name, scenario, outline)) continue;
      if (longer.some((o) => includesScenario(name, o.name, o.outline))) continue;
      const line = text.slice(0, m.index).split('\n').length;
      found.push({ file: path, line, name });
    }
  }
  return found;
}

const ISSUE_REF = /(?<![0-9A-Za-z_])#(\d+)(?![0-9A-Za-z_])/g;
const LEADING_ISSUE = /^\s*\/\/\s*#(\d+)(?![0-9A-Za-z_])/;
const SCENARIO_REF = /シナリオ(?:アウトライン)?:\s+\S/;
const TEST_ROOTS = new Set(['describe', 'it', 'test']);

// 1 行目のコメントに #<番号> がちょうど 1 つあるときだけ、ファイル既定の Issue 番号にする
function parseFileDefaultIssue(lines) {
  const first = lines[0] ?? '';
  if (!/^\s*\/\//.test(first)) return null;
  const nums = [...new Set([...first.matchAll(ISSUE_REF)].map((m) => Number(m[1])))];
  return nums.length === 1 ? nums[0] : null;
}

// describe、it、test の直前 1 行だけが // #<番号> で始まるとき、所属を切り替える
function parseLeadingIssue(lines, callLine) {
  if (callLine <= 2) return null;
  const m = LEADING_ISSUE.exec(lines[callLine - 2] ?? '');
  return m ? Number(m[1]) : null;
}

function buildLineStarts(src) {
  const starts = [0];
  for (let i = 0; i < src.length; i++) {
    if (src[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

function offsetToLine(starts, offset) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

function unwrapMemberChain(node) {
  if (!node) return null;
  if (node.type === 'Identifier') return { root: node.name, mods: [] };
  if (node.type === 'MemberExpression' && !node.computed && node.property?.type === 'Identifier') {
    const base = unwrapMemberChain(node.object);
    if (!base) return null;
    base.mods.push(node.property.name);
    return base;
  }
  return null;
}

function classifyTestCallee(callee) {
  if (!callee) return null;
  const res =
    callee.type === 'CallExpression'
      ? callee.callee?.type === 'MemberExpression'
        ? unwrapMemberChain(callee.callee)
        : null
      : unwrapMemberChain(callee);
  return res && TEST_ROOTS.has(res.root) ? res : null;
}

function extractTestName(arg, src) {
  if (!arg) return null;
  if (arg.type === 'Literal' && typeof arg.value === 'string') return arg.value;
  if (arg.type === 'TemplateLiteral') return src.slice(arg.start + 1, arg.end - 1);
  return null;
}

// 構文エラーで読み取れないファイルは null を返す（parseSync は例外を投げず、空の program を返す）
function extractTestCalls(path, content) {
  const src = content.replace(/\r\n?/g, '\n');
  const lines = src.split('\n');
  const defaultIssue = parseFileDefaultIssue(lines);
  const starts = buildLineStarts(src);
  const parsed = parseSync(path, src);
  if (parsed.errors.length > 0) return null;
  const calls = [];
  function walk(node, currentIssue) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, currentIssue);
      return;
    }
    if (node.type === 'CallExpression') {
      const cls = classifyTestCallee(node.callee);
      if (cls) {
        if (cls.mods.some((m) => NOT_RUN.test(m))) return;
        const line = offsetToLine(starts, node.start);
        const nextIssue = parseLeadingIssue(lines, line) ?? currentIssue;
        const name = extractTestName(node.arguments?.[0], src);
        if (name !== null) calls.push({ line, name, issue: nextIssue });
        walk(node.arguments, nextIssue);
        return;
      }
    }
    for (const [k, v] of Object.entries(node)) {
      if (k !== 'type' && k !== 'start' && k !== 'end' && v && typeof v === 'object') {
        walk(v, currentIssue);
      }
    }
  }
  walk(parsed.program, defaultIssue);
  return calls;
}

// violations: issue に結び付くテストにある、要件にないシナリオの名前
// notices: 要件のシナリオの名前を書いたのに、どの Issue にも結び付かないテストのファイル
function checkScenarioNames(scenarios, files, issue) {
  const violations = [];
  const unlinked = new Set();
  for (const { path, content } of files) {
    if (!SCENARIO_REF.test(content)) continue;
    const calls = extractTestCalls(path, content);
    if (calls === null) {
      violations.push(`構文エラーで読み取れないテストのファイルがある: ${path}`);
      continue;
    }
    for (const { line, name, issue: callIssue } of calls) {
      if (callIssue !== issue && callIssue !== null) continue;
      if (!SCENARIO_REF.test(name)) continue;
      const known = scenarios.some((sc) => includesScenario(name, sc.name, sc.outline));
      if (callIssue === null) {
        if (known) unlinked.add(path);
      } else if (!known) {
        violations.push(`Issue にないシナリオの名前がある: ${path}:${line} ${name}`);
      }
    }
  }
  const notices = [...unlinked].map((p) => `結び付けがないので名前を点検していない: ${p}`);
  return { violations, notices };
}

// results の kind: test（テストがある）、missing（テストがない）、device（実機）、document（文書）
// issue を渡すと、シナリオの名前と Issue の結び付きも確認する（違反と注意は checkScenarioNames）
export function evaluateTrace(body, files, { issue } = {}) {
  const scenarios = parseScenarios(body);
  const violations = [];
  if (scenarios.length === 0)
    violations.push('要件のシナリオがない（gherkin のブロックに「シナリオ:」がない）');
  const results = scenarios.map(({ name, tag, outline }) => {
    const tests = findScenarioTests(name, files, { outline, others: scenarios });
    if (tag) return { name, kind: TAG_KINDS[tag], tests };
    if (tests.length === 0) {
      violations.push(`シナリオ「${name}」にテストがない`);
      return { name, kind: 'missing', tests };
    }
    return { name, kind: 'test', tests };
  });
  const notices = [];
  if (issue !== undefined && issue !== null) {
    const names = checkScenarioNames(scenarios, files, issue);
    violations.push(...names.violations);
    notices.push(...names.notices);
  }
  return { results, violations, notices };
}

export function formatTraceLines(results) {
  return results.map(({ name, kind, tests }) => {
    if (kind === 'test')
      return `✔ ${name} → ${tests.map((t) => `${t.file}:${t.line} ${t.name}`).join('、')}`;
    if (kind === 'missing') return `✘ ${name} → テストがない`;
    return `${kind === 'device' ? '実機' : '文書'} ${name}`;
  });
}

export function formatMarkdown(results) {
  return results.map(({ name, kind, tests }) => {
    const head = `  - シナリオ「${name}」: `;
    if (kind === 'test') return head + tests.map((t) => `\`${t.file}\` の「${t.name}」`).join('、');
    if (kind === 'missing') return `${head}テストがない`;
    if (kind === 'device') return `${head}実機で確認（手順は「手で確認したこと」に書く）`;
    return `${head}決まりの文書で満たす（場所を書く）`;
  });
}

// GitHub が Issue を閉じるキーワード
const KW = '(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)';
const CLOSES = new RegExp(`\\b${KW}:?[ \\t]+#(\\d+)`, 'gi');

// from 以降で、空行をまたがずに、ちょうど ticks 個の極大なバッククォート列を探す
function findClosingBackticks(src, from, ticks) {
  let j = from;
  while (j < src.length) {
    if (src[j] === '\n') {
      let k = j + 1;
      while (k < src.length && (src[k] === ' ' || src[k] === '\t')) k++;
      if (src[k] === '\n') return -1;
      j++;
      continue;
    }
    if (src[j] === '`') {
      let end = j;
      while (end < src.length && src[end] === '`') end++;
      if (end - j === ticks) return j;
      j = end;
      continue;
    }
    j++;
  }
  return -1;
}

// HTML コメントとコード表記を除いた文字列を返す（改行は保ち、コード表記は空白以外の文字 \0 に置き換える）
function stripCodeAndComments(body) {
  const src = body.replace(/\r\n?/g, '\n');
  let out = '';
  let i = 0;
  let atLineStart = true;
  while (i < src.length) {
    if (atLineStart) {
      const nl = src.indexOf('\n', i);
      const lineEnd = nl < 0 ? src.length : nl;
      const line = src.slice(i, lineEnd);
      // 箇条書きと引用の行で始まるコードブロックも読む
      const fence = /^(?:[ \t>]|(?:[-*+]|\d+[.)])[ \t])*(`{3,}|~{3,})(.*)$/.exec(line);
      const closeRe = fence && new RegExp(`^[ \\t>]*${fence[1][0]}{${fence[1].length},}[ \\t]*$`);
      // 終わりの記号がなければコードブロックとして扱わない（後ろの Closes を読み落とさないため）
      if (
        fence &&
        !(fence[1][0] === '`' && fence[2].includes('`')) &&
        src
          .slice(lineEnd + 1)
          .split('\n')
          .some((l) => closeRe.test(l))
      ) {
        out += '\0';
        i = lineEnd;
        while (i < src.length) {
          out += '\n';
          i++;
          const nextNl = src.indexOf('\n', i);
          const nextEnd = nextNl < 0 ? src.length : nextNl;
          const nextLine = src.slice(i, nextEnd);
          out += '\0';
          i = nextEnd;
          if (closeRe.test(nextLine)) break;
        }
        atLineStart = false;
        continue;
      }
    }
    if (src.startsWith('<!--', i)) {
      const close = src.indexOf('-->', i + 4);
      if (close >= 0) {
        out += src.slice(i, close + 3).replace(/[^\n]/g, '');
        i = close + 3;
        atLineStart = false;
        continue;
      }
    }
    const c = src[i];
    if (c === '`') {
      let openEnd = i;
      while (openEnd < src.length && src[openEnd] === '`') openEnd++;
      const ticks = openEnd - i;
      const close = findClosingBackticks(src, openEnd, ticks);
      if (close >= 0) {
        out += src
          .slice(i, close + ticks)
          .split('\n')
          .map(() => '\0')
          .join('\n');
        i = close + ticks;
      } else {
        out += src.slice(i, openEnd);
        i = openEnd;
      }
      atLineStart = false;
      continue;
    }
    out += c;
    atLineStart = c === '\n';
    i++;
  }
  return out;
}

function extractClosedIssues(text) {
  const numbers = [];
  for (const m of text.matchAll(CLOSES)) {
    numbers.push(Number(m[1]));
  }
  return [...new Set(numbers)];
}

// PR の本文の「Closes #N」（GitHub の閉じるキーワード。番号ごとにキーワードが要る。「Closes #3, #4」は 3 だけ）
export function parseClosedIssues(body) {
  return extractClosedIssues(stripCodeAndComments(body));
}

// 閉じるキーワードで始まるのに番号を読めない1行目なら、違反の文を返す
export function checkClosesLine(body) {
  const first = stripCodeAndComments(body).split('\n')[0] ?? '';
  const starts = new RegExp(`^\\s*${KW}\\b:?\\s*(?:#|issue|\\d|https?:)`, 'i');
  const read = extractClosedIssues(first);
  if (starts.test(first) && read.length === 0) {
    const label = first.replace(/\0/g, '').trim();
    return `1行目「${label}」から閉じる Issue の番号を読めない（「Closes #<番号>」の形にする）`;
  }
  const readSet = new Set(read);
  const unread = [...first.matchAll(/#(\d+)/g)]
    .map((m) => Number(m[1]))
    .filter((n) => !readSet.has(n));
  if (unread.length > 0) {
    return `1行目の ${unread.map((n) => `#${n}`).join('、')} は閉じるキーワードがないので閉じない（${unread.map((n) => `closes #${n}`).join('、')} と書く）`;
  }
  return null;
}

// PR のテンプレートの「## 」の見出し
export function parseHeadings(templateText) {
  return templateText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => /^##\s+(.+?)\s*$/.exec(l))
    .filter(Boolean)
    .map((m) => m[1]);
}

// PR の本文の確認。issues: { number, body }[]（PR が閉じる Issue の本文）
export function evaluatePr({ prBody, issues, files, templateText }) {
  const violations = [];
  if (parseClosedIssues(prBody).length === 0) {
    violations.push('閉じる Issue がない（PR の本文に Closes #<番号> がない）');
  }
  const closes = checkClosesLine(prBody);
  if (closes) violations.push(closes);
  const lines = prBody
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim());
  for (const h of parseHeadings(templateText)) {
    if (!lines.includes(`## ${h}`))
      violations.push(`PR の本文にテンプレートの見出し「${h}」がない`);
  }
  const perIssue = issues.map(({ number, body }) => {
    const r = evaluateTrace(body, files, { issue: number });
    const v = r.violations.map((x) => `#${number}: ${x}`);
    for (const sc of parseScenarios(body)) {
      if (sc.tag && !prBody.includes(sc.name)) {
        v.push(
          `#${number}: @${sc.tag} のシナリオ「${sc.name}」の名前が PR の本文にない（${sc.tag === '実機' ? '確認の手順' : '満たす場所'}を、名前を付けて書く）`,
        );
      }
    }
    violations.push(...v);
    return { number, results: r.results, violations: v, notices: r.notices };
  });
  return { violations, issues: perIssue };
}

// テストのファイルの範囲は scripts/test-files.mjs の一覧（vitest.config.ts と同じ）
function walk(root, dir, out) {
  for (const name of readdirSync(dir)) {
    if (['node_modules', 'dist', '.git'].includes(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(root, p, out);
    else if (isTestFile(relative(root, p).split('\\').join('/'))) out.push(p);
  }
}

export function collectTestFiles(root) {
  const paths = [];
  walk(root, root, paths);
  return paths.map((p) => ({
    path: relative(root, p).split('\\').join('/'),
    content: readFileSync(p, 'utf8'),
  }));
}

function fetchIssueBody(n) {
  return new Promise((res, rej) => {
    execFile(
      'gh',
      ['api', `repos/${REPO}/issues/${n}`, '--jq', '.body'],
      { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 },
      (err, stdout) => (err ? rej(err) : res(stdout)),
    );
  });
}

const USAGE = [
  '使い方',
  '  npm run check:trace -- <Issue番号>...',
  '  オプション: --stdin（Issue の本文を標準入力から）、--pr-body <ファイル>（Closes の Issue を確認）、',
  '  --markdown（PR の本文に貼る形）、--root <フォルダ>',
].join('\n');

async function prMode(prBodyFile, extra, root, markdown) {
  const prBody = readFileSync(prBodyFile, 'utf8');
  const templateFile = join(root, '.github/pull_request_template.md');
  if (!existsSync(templateFile)) {
    console.error(`PR のテンプレートがない: ${templateFile}`);
    process.exit(2);
  }
  const numbers = [...new Set([...parseClosedIssues(prBody), ...extra])];
  const issues = [];
  for (const n of numbers) {
    try {
      issues.push({ number: n, body: await fetchIssueBody(n) });
    } catch (e) {
      console.error(`Issue #${n} の本文を取得できない: ${e.message}`);
      process.exit(2);
    }
  }
  const r = evaluatePr({
    prBody,
    issues,
    files: collectTestFiles(root),
    templateText: readFileSync(templateFile, 'utf8'),
  });
  for (const i of r.issues) {
    console.log(`## #${i.number}`);
    for (const l of markdown ? formatMarkdown(i.results) : formatTraceLines(i.results))
      console.log(l);
    for (const n of i.notices) console.log(`注意: ${n}`);
  }
  for (const v of r.violations) console.log(`違反: ${v}`);
  if (r.violations.length > 0) process.exit(1);
  console.log('違反なし');
}

async function main() {
  const args = process.argv.slice(2);
  const fail = (msg) => {
    console.error(`${msg}\n${USAGE}`);
    process.exit(2);
  };
  let stdin = false;
  let markdown = false;
  let prBody = null;
  let root = resolve(fileURLToPath(new URL('..', import.meta.url)));
  const numbers = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--stdin') stdin = true;
    else if (a === '--markdown') markdown = true;
    else if (a === '--pr-body' || a === '--root') {
      const v = args[++i];
      if (v === undefined || v.startsWith('--')) fail(`${a} に値がない`);
      if (a === '--root') root = resolve(v);
      else prBody = v;
    } else if (/^#?\d+$/.test(a)) numbers.push(Number(a.replace('#', '')));
    else fail(`知らない引数: ${a}`);
  }
  if (prBody !== null) return prMode(prBody, numbers, root, markdown);
  if (!stdin && numbers.length === 0) fail('Issue の番号がない');
  const files = collectTestFiles(root);
  const targets = [];
  if (stdin)
    targets.push({ number: undefined, label: '(標準入力)', body: readFileSync(0, 'utf8') });
  for (const n of [...new Set(numbers)]) {
    try {
      targets.push({ number: n, label: `#${n}`, body: await fetchIssueBody(n) });
    } catch (e) {
      console.error(`Issue #${n} の本文を取得できない: ${e.message}`);
      process.exit(2);
    }
  }
  let failed = false;
  for (const { number, label, body } of targets) {
    const { results, violations, notices } = evaluateTrace(body, files, { issue: number });
    console.log(`## ${label}`);
    for (const l of markdown ? formatMarkdown(results) : formatTraceLines(results)) console.log(l);
    for (const n of notices) console.log(`注意: ${n}`);
    for (const v of violations) console.log(`違反: ${v}`);
    if (violations.length > 0) failed = true;
  }
  if (failed) process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
