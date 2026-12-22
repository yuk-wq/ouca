// マージの前の確認を順に動かす（npm run verify、npm run verify -- --issue <番号>）。
// 1つ落ちても最後まで動かし、手順ごとに1行と、通った手順の注意、落ちた手順の出力の末尾を出す。
// --todo は、仮の実装の印の確認だけ（npm run check:todo）。
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// 仮の実装に残す印（このファイルとテストに書く文字列は除くので、組み立てて持つ）
const TODO_MARK = 'TODO' + '(論点)';
const TODO_DIRS = ['src', 'scripts', 'test', 'spikes'];
const TODO_EXT = /\.(ts|tsx|mjs|js)$/;
const TODO_EXCLUDE = ['scripts/verify.mjs', 'test/verify.test.ts'];
const TAIL = 30;

export function formatStepLine({ name, ok, ms }) {
  return `${ok ? '✔' : '✘'} ${name} ${Math.round(ms / 1000)}s`;
}

export function tailLines(text, n = TAIL) {
  const trimmed = text.replace(/\s+$/, '');
  return trimmed === '' ? [] : trimmed.split('\n').slice(-n);
}

export function summarize(results, { stepLines = true } = {}) {
  const lines = [];
  if (stepLines) for (const r of results) lines.push(formatStepLine(r));
  for (const r of results.filter((x) => x.ok)) {
    const notices = r.output.split('\n').filter((l) => l.startsWith('注意: '));
    if (notices.length > 0) lines.push('', `--- ${r.name} の注意 ---`, ...notices);
  }
  for (const r of results.filter((x) => !x.ok)) {
    lines.push('', `--- ${r.name} の出力の末尾 ---`, ...tailLines(r.output));
  }
  return { lines, exitCode: results.every((r) => r.ok) ? 0 : 1 };
}

// --issue 112 --issue 113 と --issue 112,113 の番号を、重複なしで返す
export function parseIssueArgs(args) {
  const out = [];
  args.forEach((a, i) => {
    if (a !== '--issue') return;
    const v = args[i + 1];
    if (v === undefined || !/^\d+(,\d+)*$/.test(v)) {
      throw new Error(`--issue には番号（112 か 112,113）を渡す: ${v ?? '(値なし)'}`);
    }
    out.push(...v.split(','));
  });
  return [...new Set(out)];
}

export function buildSteps({ issue, issues = issue ? String(issue).split(',') : [] } = {}) {
  const npm = (name, extra = []) => ({
    name,
    cmd: 'npm',
    args: ['run', '--silent', name, ...extra],
  });
  const steps = [
    npm('typecheck'),
    npm('format:check'),
    { name: 'test', cmd: 'npx', args: ['vitest', 'run', '--reporter=dot'] },
    npm('build'),
    npm('check:docs'),
    npm('check:todo'),
  ];
  if (issues.length > 0) steps.push(npm('check:trace', ['--', ...issues.map(String)]));
  return steps;
}

// files: { path, content }[]。印のある行を { path, line }[] で返す
export function findTodoMarks(files, exclude = TODO_EXCLUDE) {
  const out = [];
  for (const { path, content } of files) {
    if (exclude.includes(path)) continue;
    content.split('\n').forEach((l, i) => {
      if (l.includes(TODO_MARK)) out.push({ path, line: i + 1 });
    });
  }
  return out;
}

function walk(dir, out) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (TODO_EXT.test(name)) out.push(p);
  }
}

export function collectTodoFiles(root) {
  const paths = [];
  for (const d of TODO_DIRS) walk(join(root, d), paths);
  return paths.map((p) => ({
    path: relative(root, p).split('\\').join('/'),
    content: readFileSync(p, 'utf8'),
  }));
}

function runTodo(root) {
  const found = findTodoMarks(collectTodoFiles(root));
  for (const f of found) console.log(`${f.path}:${f.line} 仮の実装の印が残っている`);
  if (found.length > 0) {
    console.log(`印が残っている: ${found.length} 件。決めてから外す`);
    process.exit(1);
  }
  console.log('印の残りなし');
}

function main() {
  const args = process.argv.slice(2);
  const take = (flag) => {
    const i = args.indexOf(flag);
    if (i < 0) return undefined;
    const v = args[i + 1];
    if (v === undefined || v.startsWith('--')) {
      console.error(`${flag} に値がない`);
      process.exit(2);
    }
    return v;
  };
  const root = resolve(take('--root') ?? join(fileURLToPath(new URL('.', import.meta.url)), '..'));
  let issues;
  try {
    issues = parseIssueArgs(args);
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
  if (args.includes('--todo')) return runTodo(root);
  const results = buildSteps({ issues }).map((s) => {
    const t = Date.now();
    const r = spawnSync(s.cmd, s.args, {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    const ok = r.status === 0;
    const output = `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? String(r.error) : ''}`;
    const res = { name: s.name, ok, ms: Date.now() - t, output };
    console.log(formatStepLine(res));
    return res;
  });
  const { lines, exitCode } = summarize(results, { stepLines: false });
  if (lines.length > 0) console.log('\n' + lines.join('\n'));
  console.log(exitCode === 0 ? '\n全部通った' : '\n落ちた手順がある');
  process.exit(exitCode);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
