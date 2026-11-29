// 文書が書き方の規則と用語集に沿っているかを確認する（npm run check:docs）。
// checkText は純粋関数。ファイルを読んで結果を出す部分は、その下に分けてある。
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DASH = /[—―]/;
const HEADING = /^(#{1,6})\s+(.*)$/;
const FENCE = /^\s*(```|~~~)/;

// 語の検査から外す節の見出し（用語集の「書き分けの決まり」の節。書き分けの表と使わない語の表がある）
const GLOSSARY_SKIP_HEADINGS = ['書き分けの決まり'];

// コードブロックを空行にし、インラインのコードを同じ長さの空白にする（列と行を保つ）
function maskCode(text) {
  let fence = null;
  let fenceLine = 0;
  const lines = text.split('\n').map((line, i) => {
    const m = FENCE.exec(line);
    if (fence) {
      if (m && m[1] === fence) fence = null;
      return { masked: '', plain: '', inFence: true };
    }
    if (m) {
      fence = m[1];
      fenceLine = i + 1;
      return { masked: '', plain: '', inFence: true };
    }
    return {
      masked: line.replace(/`[^`]*`/g, (s) => ' '.repeat(s.length)),
      // 見出しの末尾の確認用。コードの位置に文字を残し、直前の記号を末尾と読まない
      plain: line.replace(/`[^`]*`/g, (s) => 'x'.repeat(s.length)),
      inFence: false,
    };
  });
  return { lines, unclosedAt: fence ? fenceLine : null };
}

function toRegExp(rule) {
  return new RegExp(rule.pattern ?? rule.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
}

export function checkText(text, { kind = 'joutai', rules = [], skipWordHeadings = [] } = {}) {
  const violations = [];
  text = text.replace(/\r\n/g, '\n');
  const lines = text.split('\n');
  const { lines: masked, unclosedAt } = maskCode(text);
  const compiled = rules.map((rule) => ({ rule, re: toRegExp(rule) }));
  let skipLevel = null; // 語の検査を外している節の見出しの階層

  lines.forEach((raw, i) => {
    const lineNo = i + 1;
    const { masked: line, plain, inFence } = masked[i];
    if (inFence) return;
    const add = (rule, message, replace) =>
      violations.push({ line: lineNo, rule, message, ...(replace ? { replace } : {}) });

    const h = HEADING.exec(line);
    if (h) {
      const level = h[1].length;
      if (skipLevel !== null && level <= skipLevel) skipLevel = null;
      if (skipLevel === null && skipWordHeadings.some((s) => h[2].includes(s))) skipLevel = level;
      if (/[:：]\s*$/.test(plain)) add('heading-colon', '見出しの末尾にコロンを付けない');
    }

    if (DASH.test(line) || line.includes('──')) {
      add('dash', 'ダッシュ記号（—、―、──）を使わない。挿入は括弧に、言い換えは別の文にする');
    }

    if (kind === 'joutai' && !/^\s*>/.test(line)) {
      // 「」で囲んだ画面の文言は、文末の確認から外す
      const target = line.replace(/「[^」]*」/g, (s) => ' '.repeat(s.length));
      if (/(です|ます|ません|ました|でした|ましょう|ください|でしょう)か?[。？?]/.test(target)) {
        add('desu-masu', '常体の文書では、文末を「です。」「ます。」にしない');
      }
    }

    if (skipLevel !== null) return;
    for (const { rule, re } of compiled) {
      re.lastIndex = 0;
      for (const m of line.matchAll(re)) {
        const start = m.index;
        const end = start + m[0].length;
        const excluded = (rule.exclude ?? []).some((ex) => {
          for (let p = line.indexOf(ex); p !== -1; p = line.indexOf(ex, p + 1)) {
            if (start >= p && end <= p + ex.length) return true;
          }
          return false;
        });
        if (excluded) continue;
        add('word', `使わない語「${rule.word}」（${rule.note}）`, rule.replace);
      }
    }
  });
  if (unclosedAt !== null) {
    violations.push({
      line: unclosedAt,
      rule: 'unclosed-code-block',
      message: 'コードブロックが閉じていない。以降の行は検査できない',
    });
  }
  return violations;
}

// 対象の文書（ルートからの相対パスで決める）
function listMd(dir, recursive) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return recursive ? listMd(p, true) : [];
    return name.endsWith('.md') ? [p] : [];
  });
}

export function collectTargets(root) {
  const toBe = join(root, 'docs/to-be');
  const named = [
    'design.md',
    'delivery-flow.md',
    'work-plan.md',
    'admin-requirements.md',
    'glossary.md',
  ].map((f) => join(toBe, f));
  const files = [
    ...named,
    ...listMd(join(toBe, 'spec'), true),
    join(root, 'AGENTS.md'),
    join(root, 'CLAUDE.md'),
    join(root, 'README.md'),
    ...listMd(join(root, '.claude/agents'), false),
    ...listMd(join(root, '.github/ISSUE_TEMPLATE'), false),
    join(root, '.github/pull_request_template.md'),
  ];
  return files.filter((f) => existsSync(f));
}

function optionsFor(file) {
  return file.endsWith('docs/to-be/glossary.md')
    ? { skipWordHeadings: GLOSSARY_SKIP_HEADINGS }
    : {};
}

export function checkRoot(root, rules) {
  return collectTargets(root).flatMap((file) =>
    checkText(readFileSync(file, 'utf8'), { kind: 'joutai', rules, ...optionsFor(file) }).map(
      (v) => ({ file: relative(root, file), ...v }),
    ),
  );
}

const USAGE = [
  '使い方',
  '  文書の確認: npm run check:docs（--root <フォルダ> で対象のフォルダを変える）',
  '  Issue の本文の確認: gh issue view <番号> --repo yuk-wq/ouca --json title,body --jq \'"# "+.title+"\\n\\n"+.body\' | npm run check:issue',
].join('\n');

function main() {
  const args = process.argv.slice(2);
  if (process.env.npm_config_stdin) {
    console.error(
      `npm run check:docs --stdin では --stdin が npm に渡る。npm run check:issue を使う\n${USAGE}`,
    );
    process.exit(2);
  }
  const i = args.indexOf('--root');
  const unknown = args.filter(
    (a, k) => a !== '--stdin' && a !== '--root' && args[k - 1] !== '--root',
  );
  if (unknown.length > 0) {
    console.error(`知らない引数: ${unknown.join(' ')}\n${USAGE}`);
    process.exit(2);
  }
  const here = fileURLToPath(new URL('.', import.meta.url));
  if (i >= 0 && (args[i + 1] === undefined || args[i + 1].startsWith('--'))) {
    console.error(`--root に値がない\n${USAGE}`);
    process.exit(2);
  }
  const rules = JSON.parse(readFileSync(join(here, 'doc-rules.json'), 'utf8'));
  let violations;
  if (args.includes('--stdin')) {
    violations = checkText(readFileSync(0, 'utf8'), { kind: 'joutai', rules }).map((v) => ({
      file: '(標準入力)',
      ...v,
    }));
  } else {
    violations = checkRoot(resolve(i >= 0 ? args[i + 1] : join(here, '..')), rules);
  }
  for (const v of violations) {
    console.log(
      `${v.file}:${v.line} [${v.rule}] ${v.message}${v.replace ? ` → 置き換えの候補: ${v.replace}` : ''}`,
    );
  }
  if (violations.length > 0) {
    const counts = {};
    for (const v of violations) counts[v.rule] = (counts[v.rule] ?? 0) + 1;
    console.log(
      `違反 ${violations.length} 件（${Object.entries(counts)
        .map(([k, n]) => `${k}: ${n}`)
        .join('、')}）`,
    );
    process.exit(1);
  }
  console.log('違反なし');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
