// Issue の要件のシナリオが、テストか実機の手順か決まりの文書で押さえられているかを確認する（npm run check:trace）。
// 判断は純粋関数。Issue の本文の取得（gh）とファイルの読み込みは、その下に分けてある。
import { execFile } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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

const TEST_CALL =
  /\b(?:describe|it|test)(?:\.\w+)*(?:\((?:[^()]|\([^()]*\))*\))?\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;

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

// files: { path, content }[]。シナリオの名前を含むテスト（describe、it、test）を { file, line, name }[] で返す
export function findScenarioTests(scenario, files, { outline = false } = {}) {
  const found = [];
  for (const { path, content } of files) {
    const text = blankComments(content);
    for (const m of text.matchAll(TEST_CALL)) {
      if (includesScenario(m[2], scenario, outline)) {
        const line = text.slice(0, m.index).split('\n').length;
        found.push({ file: path, line, name: m[2] });
      }
    }
  }
  return found;
}

// results の kind: test（テストがある）、missing（テストがない）、device（実機）、document（文書）
export function evaluateTrace(body, files) {
  const scenarios = parseScenarios(body);
  const violations = [];
  if (scenarios.length === 0)
    violations.push('要件のシナリオがない（gherkin のブロックに「シナリオ:」がない）');
  const results = scenarios.map(({ name, tag, outline }) => {
    const tests = findScenarioTests(name, files, { outline });
    if (tag) return { name, kind: TAG_KINDS[tag], tests };
    if (tests.length === 0) {
      violations.push(`シナリオ「${name}」にテストがない`);
      return { name, kind: 'missing', tests };
    }
    return { name, kind: 'test', tests };
  });
  return { results, violations };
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

// PR の本文の「Closes #N」（大文字小文字を問わない。「closes #3, closes #4」「Closes #3, #4」を含む）
export function parseClosedIssues(body) {
  const text = body.replace(/<!--[\s\S]*?-->/g, '');
  const numbers = [];
  for (const m of text.matchAll(/\bcloses\s+#(\d+)((?:\s*,\s*#\d+)*)/gi)) {
    numbers.push(Number(m[1]), ...[...m[2].matchAll(/\d+/g)].map((n) => Number(n[0])));
  }
  return [...new Set(numbers)];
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
  if (prBody !== null) numbers.push(...parseClosedIssues(readFileSync(prBody, 'utf8')));
  if (!stdin && numbers.length === 0) {
    if (prBody !== null) {
      console.log('閉じる Issue がない（PR の本文に Closes #<番号> がない）');
      return;
    }
    fail('Issue の番号がない');
  }
  const files = collectTestFiles(root);
  const targets = [];
  if (stdin) targets.push({ label: '(標準入力)', body: readFileSync(0, 'utf8') });
  for (const n of [...new Set(numbers)]) {
    try {
      targets.push({ label: `#${n}`, body: await fetchIssueBody(n) });
    } catch (e) {
      console.error(`Issue #${n} の本文を取得できない: ${e.message}`);
      process.exit(2);
    }
  }
  let failed = false;
  for (const { label, body } of targets) {
    const { results, violations } = evaluateTrace(body, files);
    console.log(`## ${label}`);
    for (const l of markdown ? formatMarkdown(results) : formatTraceLines(results)) console.log(l);
    for (const v of violations) console.log(`違反: ${v}`);
    if (violations.length > 0) failed = true;
  }
  if (failed) process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
