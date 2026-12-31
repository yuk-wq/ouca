// 文書が書き方の規則と用語集に沿っているかを確認する（npm run check:docs）。
// checkText は純粋関数。ファイルを読んで結果を出す部分は、その下に分けてある。
import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDeferredTargets, isDesignOrSpec } from './check-deferred-plan.mjs';
import { checkRetired } from './check-retired.mjs';
import {
  ROLES_PATH,
  SOURCES_PATH,
  SPIKES_PATH,
  checkCitations,
  checkDuplicateHeadings,
  checkDuplicates,
  checkMissingPaths,
  checkSourceByName,
  checkTableCells,
  checkDecisionDates,
  checkFakeBasis,
  checkU2Handoff,
  checkUnsourcedLimits,
  checkLinks,
  checkRoleTerms,
  checkSourceUrls,
  checkSources,
  checkTermCopies,
  checkTermDuplicates,
  checkTermMissing,
  parseSpikes,
  sourceIds,
} from './check-docs-refs.mjs';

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
      // 見出しの末尾と、句読点の後の空白の確認用。コードの位置に文字を残し、直前の記号を末尾と読まない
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

    // 表のセルの終わりと、行の終わりの空白は除く
    if (/[。、] +[^ |]/.test(plain)) {
      add('space-after-punctuation', '「。」と「、」の直後に半角の空白を入れない');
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

// 一部の規則を外す文書と、外す規則と理由（scripts/doc-exclusions.json）
const EXCLUDED = JSON.parse(
  readFileSync(fileURLToPath(new URL('./doc-exclusions.json', import.meta.url)), 'utf8'),
);

// 技術検証の設計と手順（spikes の直下のフォルダの DESIGN.md と README.md）
function spikeDocs(root) {
  const dir = join(root, 'spikes');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .sort()
    .flatMap((name) =>
      statSync(join(dir, name)).isDirectory()
        ? ['DESIGN.md', 'README.md'].map((f) => join(dir, name, f))
        : [],
    );
}

export function collectTargets(root) {
  const toBe = join(root, 'docs/to-be');
  const named = [
    'design.md',
    'delivery-flow.md',
    'work-plan.md',
    'admin-requirements.md',
    'glossary.md',
    'sources.md',
  ].map((f) => join(toBe, f));
  const files = [
    ...named,
    ...listMd(join(toBe, 'spec'), true),
    ...listMd(join(toBe, 'rules'), false),
    join(root, 'GEMINI.md'),
    join(root, 'CLAUDE.md'),
    join(root, 'README.md'),
    ...listMd(join(root, '.claude/agents'), false),
    join(root, '.agents/skills/ouca-review/SKILL.md'),
    ...listMd(join(root, '.github/ISSUE_TEMPLATE'), false),
    join(root, '.github/pull_request_template.md'),
    ...spikeDocs(root),
  ];
  return files.filter((f) => existsSync(f));
}

function optionsFor(file) {
  return file.endsWith('docs/to-be/glossary.md')
    ? { skipWordHeadings: GLOSSARY_SKIP_HEADINGS }
    : {};
}

function readOrNull(file) {
  return existsSync(file) && statSync(file).isFile() ? readFileSync(file, 'utf8') : null;
}

// 根からの相対パスを、大文字と小文字を区別して探す（macOS のように区別しないファイルシステムでも、
// Linux と同じ結果にする）。名前は、フォルダの中の一覧にある名前と一致するものだけを辿る。
// 見つかれば絶対パス、なければ null
function findExactCase(root, relPath) {
  let path = root;
  for (const seg of relPath.split('/').filter((x) => x !== '' && x !== '.')) {
    if (seg === '..' || !existsSync(path) || !statSync(path).isDirectory()) return null;
    if (!readdirSync(path).includes(seg)) return null;
    path = join(path, seg);
  }
  return existsSync(path) ? path : null;
}

function readExactCase(root, relPath) {
  const path = findExactCase(root, relPath);
  return path === null ? null : readOrNull(path);
}

// 根拠の一覧、spikes.md、参照先の文書を、リポジトリの根から読む
function refContext(root) {
  const sourcesText = readOrNull(join(root, SOURCES_PATH));
  const spikesText = readOrNull(join(root, SPIKES_PATH));
  return {
    sourcesText,
    cite: {
      spikes: parseSpikes(spikesText ?? ''),
      sourceIds: sourceIds(sourcesText),
    },
    // fromDir は、参照元の文書があるフォルダ（根からの相対）。パスのない名前は、まずそこで探す
    resolve: (path, fromDir = '') => {
      for (const base of [fromDir, '', 'docs/to-be', 'docs/to-be/spec']) {
        const text = readExactCase(root, `${base}/${path}`);
        if (text !== null) return text;
      }
      return null;
    },
  };
}

// 作業の決まりの写しを調べる文書。この順が正本の順
function duplicateTargets(root) {
  return [
    join(root, 'CLAUDE.md'),
    ...listMd(join(root, 'docs/to-be/rules'), false).sort(),
    join(root, 'docs/to-be/work-plan.md'),
    ...listMd(join(root, '.claude/agents'), false).sort(),
    join(root, '.agents/skills/ouca-review/SKILL.md'),
    join(root, 'GEMINI.md'),
    join(root, '.github/pull_request_template.md'),
    ...listMd(join(root, '.github/ISSUE_TEMPLATE'), false).sort(),
  ].filter((f) => existsSync(f));
}

// 用語集の冒頭が、使う語をすべて「用語」の表に写すよう求める文書
const TERM_TABLE_DOCS = [
  'design.md',
  'delivery-flow.md',
  'work-plan.md',
  'admin-requirements.md',
].map((f) => `docs/to-be/${f}`);

// 用語の表を用語集と比べる文書（上の文書と仕様。spikes.md は含めない）
export function termTargets(root) {
  return [
    ...TERM_TABLE_DOCS.map((f) => join(root, f)),
    ...listMd(join(root, 'docs/to-be/spec'), true),
  ].filter((f) => existsSync(f));
}

// 根拠と参照の規則。selfRefs は、パスの付かない § を調べるか（標準入力では調べない）。
// urls は、公式の資料の URL を直接書いていないか（sources.md では調べない）
function checkRefs(text, ctx, { selfRefs, urls = true, fromDir = '' }) {
  return [
    ...checkCitations(text, ctx.cite),
    ...(urls ? checkSourceUrls(text) : []),
    ...checkLinks(text, { resolve: (p) => ctx.resolve(p, fromDir), self: selfRefs ? text : null }),
  ];
}

export const rel = (root, f) => relative(root, f).split('\\').join('/');

// 決定の日付の印を書かない文書（docs/to-be/ と spec の下。資料の取得日を書く sources.md は除く。
// 検証の記録の spikes.md は、そもそも collectTargets の対象に入らない）
const DATE_EXEMPT = ['docs/to-be/sources.md'];
const datedDoc = (path) => path.startsWith('docs/to-be/') && !DATE_EXEMPT.includes(path);
const ENGLISH_HARNESS_RE =
  /^(?:CLAUDE\.md|GEMINI\.md|docs\/to-be\/rules\/[^/]+\.md|\.claude\/agents\/[^/]+\.md|\.agents\/skills\/ouca-review\/SKILL\.md)$/;
const isEnglishHarness = (path) => ENGLISH_HARNESS_RE.test(path);

export function checkRoot(root, rules, retired = []) {
  const ctx = refContext(root);
  // 検証の文書の「§」は設計書や仕様を指すので、この文書の見出しとは照らさない
  const inSpikes = (file) => rel(root, file).startsWith('spikes/');
  const perFile = collectTargets(root).flatMap((file) => {
    const text = readFileSync(file, 'utf8');
    const pathRel = rel(root, file);
    const isSources = pathRel === SOURCES_PATH;
    const harnessEn = isEnglishHarness(pathRel);
    const skipped = EXCLUDED.filter((e) => join(root, e.file) === file).flatMap((e) => e.rules);
    return [
      ...checkText(text, {
        kind: harnessEn ? 'english' : 'joutai',
        rules,
        ...optionsFor(file),
      }),
      ...checkRefs(text, ctx, {
        selfRefs: !inSpikes(file),
        urls: !isSources,
        fromDir: dirname(pathRel),
      }),
      ...(isDesignOrSpec(pathRel)
        ? [...checkSourceByName(text), ...checkUnsourcedLimits(text), ...checkDeferredTargets(text)]
        : []),
      ...(inSpikes(file) ? checkSourceByName(text) : []),
      ...checkTableCells(text),
      ...checkFakeBasis(text),
      ...(datedDoc(pathRel) ? checkDecisionDates(text) : []),
      ...checkRetired(text, retired, { file: pathRel }),
    ]
      .filter((v) => !skipped.includes(v.rule))
      .map((v) => ({ file: pathRel, ...v }));
  });
  const glossaryPath = 'docs/to-be/glossary.md';
  const glossaryText = readOrNull(join(root, glossaryPath));
  const termDups = checkTermDuplicates(glossaryText ?? '').map((v) => ({
    file: glossaryPath,
    ...v,
  }));
  const terms =
    glossaryText === null
      ? []
      : termTargets(root).flatMap((file) => {
          const text = readFileSync(file, 'utf8');
          const pathRel = rel(root, file);
          return [
            ...checkTermCopies(text, glossaryText),
            ...(TERM_TABLE_DOCS.includes(pathRel) ? checkTermMissing(text, glossaryText) : []),
          ].map((v) => ({ file: pathRel, ...v }));
        });
  const roles = checkRoleTerms(readOrNull(join(root, ROLES_PATH)) ?? '', glossaryText ?? '').map(
    (v) => ({ file: ROLES_PATH, ...v }),
  );
  const sources = checkSources(ctx.sourcesText).map((v) => ({ file: SOURCES_PATH, ...v }));
  const harness = duplicateTargets(root);
  const dups = checkDuplicates(
    harness.map((f) => ({ file: rel(root, f), text: readFileSync(f, 'utf8') })),
  );
  const exists = (p) => findExactCase(root, p) !== null;
  const perHarness = harness.flatMap((file) => {
    const text = readFileSync(file, 'utf8');
    // 作業計画の §2 以降には、これから作るファイルの名前が予定として出る
    const onlySection = rel(root, file) === 'docs/to-be/work-plan.md' ? '1' : undefined;
    return [
      ...checkDuplicateHeadings(text),
      ...checkMissingPaths(text, { exists, onlySection }),
    ].map((v) => ({ file: rel(root, file), ...v }));
  });
  return [...perFile, ...sources, ...dups, ...perHarness, ...termDups, ...terms, ...roles];
}

// Issue の本文など、標準入力の文章を確認する（写しと § だけの参照は調べない）
// options.retired は使わなくなった言い回しの一覧、options.origin は { issue, comment }（Issue の本文かコメントか）
export function checkStdin(text, root, rules, label = '(標準入力)', options = {}) {
  const { retired = [], origin = {} } = options;
  return [
    ...checkText(text, { kind: 'joutai', rules }),
    ...checkRefs(text, refContext(root), { selfRefs: false }),
    ...checkRetired(text, retired, origin),
  ].map((v) => ({ file: label, ...v }));
}

// 引数を読む。Issue の番号（1 以上の整数）と --comments。読めないものがあれば error に理由を入れる
export function parseIssueArgs(args) {
  const numbers = [];
  let comments = false;
  for (const a of args) {
    if (a === '--comments') {
      comments = true;
      continue;
    }
    if (!/^[1-9]\d*$/.test(a)) {
      return {
        numbers: [],
        comments,
        error: `Issue の番号は数で書く: 「${a === '' ? '（空）' : a}」`,
      };
    }
    if (!numbers.includes(+a)) numbers.push(+a);
  }
  return { numbers, comments, error: null };
}

// 取得したコメント（{ isMinimized, body }）のうち、Outdated で非表示にしていないものを順に返す
// position は非表示のものも数えた Issue の上での位置（1 から）。違反の「コメント M」に使う
export function visibleComments(nodes) {
  return nodes.flatMap((n, i) => (n.isMinimized ? [] : [{ position: i + 1, body: n.body }]));
}

// ラベル「タスク」の Issue の本文に、必須の節（行頭の「## 名前」）が欠けていれば違反にする。コードブロックの中は数えない
const TASK_SECTIONS = ['前提条件一覧', '参照範囲'];
export function checkTaskSections(body, labels) {
  if (!labels.includes('タスク')) return [];
  const found = new Set();
  let fence = null;
  for (const line of body.split('\n')) {
    const m = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (m) {
      if (fence === null) fence = m[1][0];
      else if (m[1][0] === fence) fence = null;
      continue;
    }
    if (fence === null) {
      const h = line.match(/^## (.+?)\s*$/);
      if (h) found.add(h[1]);
    }
  }
  return TASK_SECTIONS.filter((name) => !found.has(name)).map((name) => ({
    line: 1,
    rule: 'missing-task-section',
    message: `ラベル「タスク」の Issue に「${name}」の節（## ${name}）がない`,
  }));
}

// Issue の本文とコメントを同じ規則で確認する。コメントは「(Issue #N コメント M)」のラベルで分ける
// コメントは文字列か { position, body }。M は position があればそれ、なければ並びの位置
// labels（ラベル名の並び）があれば、本文の節の欠けも確認する
export function checkIssueTexts(
  { number, body, comments, labels = [] },
  root,
  rules,
  { retired = [] } = {},
) {
  return [
    ...checkStdin(body, root, rules, `(Issue #${number})`, {
      retired,
      origin: { issue: number, comment: false },
    }),
    ...checkTaskSections(body, labels).map((v) => ({ file: `(Issue #${number})`, ...v })),
    ...comments.flatMap((c, i) =>
      checkStdin(
        typeof c === 'string' ? c : c.body,
        root,
        rules,
        `(Issue #${number} コメント ${typeof c === 'string' ? i + 1 : c.position})`,
        {
          retired,
          origin: { issue: number, comment: true },
        },
      ),
    ),
  ];
}

export function gh(args) {
  return new Promise((done, fail) => {
    execFile('gh', args, { maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) =>
      err ? fail(new Error((stderr || err.message).trim().split('\n')[0])) : done(stdout),
    );
  });
}

async function fetchIssue(number) {
  const out = await gh([
    'api',
    `repos/yuk-wq/ouca/issues/${number}`,
    '--jq',
    '{text: ("# "+.title+"\\n\\n"+.body), labels: [.labels[].name]} | @json',
  ]);
  const { text, labels } = JSON.parse(out);
  return { body: text, labels };
}

const COMMENTS_QUERY =
  'query($n:Int!,$after:String){repository(owner:"yuk-wq",name:"ouca"){issue(number:$n){comments(first:100,after:$after){pageInfo{hasNextPage endCursor} nodes{isMinimized body}}}}}';

// コメントをすべて取り、非表示（Outdated）のものを除いて返す
async function fetchComments(number) {
  const nodes = [];
  let after = null;
  for (;;) {
    const args = ['api', 'graphql', '-F', `n=${number}`, '-f', `query=${COMMENTS_QUERY}`];
    if (after) args.push('-f', `after=${after}`);
    const { comments } = JSON.parse(await gh(args)).data.repository.issue;
    nodes.push(...comments.nodes);
    if (!comments.pageInfo.hasNextPage) break;
    after = comments.pageInfo.endCursor;
  }
  return visibleComments(nodes);
}

const USAGE = [
  '使い方',
  '  文書の確認: npm run check:docs（--root <フォルダ> で対象のフォルダを変える）',
  '  Issue の本文の確認: npm run check:issue -- <番号>... [--comments]（gh api で本文を取る。--comments でコメントも見る。非表示（Outdated）のコメントは除き、コメントの番号は非表示のものも数える）',
  '  標準入力の文章の確認: <文章を出すコマンド> | npm run check:issue（PR の本文なら、「確認していないこと」の U-2（#番号）へ送った確認が、その Issue の受け入れ基準にあるかも照らす）',
].join('\n');

async function main() {
  const args = process.argv.slice(2);
  if (process.env.npm_config_stdin) {
    console.error(
      `npm run check:docs --stdin では --stdin が npm に渡る。npm run check:issue を使う\n${USAGE}`,
    );
    process.exit(2);
  }
  const i = args.indexOf('--root');
  const rest = args.filter((a, k) => a !== '--stdin' && a !== '--root' && args[k - 1] !== '--root');
  const unknown = args.includes('--stdin')
    ? rest.filter((a) => a.startsWith('--') && a !== '--comments')
    : rest;
  if (unknown.length > 0) {
    console.error(`知らない引数: ${unknown.join(' ')}\n${USAGE}`);
    process.exit(2);
  }
  const issues = args.includes('--stdin')
    ? parseIssueArgs(rest)
    : { numbers: [], comments: false, error: null };
  if (issues.error) {
    console.error(`${issues.error}\n${USAGE}`);
    process.exit(2);
  }
  const here = fileURLToPath(new URL('.', import.meta.url));
  if (i >= 0 && (args[i + 1] === undefined || args[i + 1].startsWith('--'))) {
    console.error(`--root に値がない\n${USAGE}`);
    process.exit(2);
  }
  const rules = JSON.parse(readFileSync(join(here, 'doc-rules.json'), 'utf8'));
  const retired = JSON.parse(readFileSync(join(here, 'retired-phrases.json'), 'utf8'));
  const root = resolve(i >= 0 ? args[i + 1] : join(here, '..'));
  let violations;
  if (issues.numbers.length > 0) {
    violations = [];
    for (const n of issues.numbers) {
      let issue;
      let comments = [];
      try {
        issue = await fetchIssue(n);
        if (issues.comments) comments = await fetchComments(n);
      } catch (e) {
        console.error(`Issue #${n} を取得できない（${e.message}）`);
        process.exit(2);
      }
      violations.push(
        ...checkIssueTexts(
          { number: n, body: issue.body, comments, labels: issue.labels },
          root,
          rules,
          {
            retired,
          },
        ),
      );
    }
  } else if (args.includes('--stdin')) {
    const input = readFileSync(0, 'utf8');
    violations = checkStdin(input, root, rules, undefined, { retired });
    try {
      violations.push(
        ...(await checkU2Handoff(input, async (n) => (await fetchIssue(n)).body)).map((v) => ({
          file: '(標準入力)',
          ...v,
        })),
      );
    } catch (e) {
      console.error(`実機確認の Issue を取得できない（${e.message}）`);
      process.exit(2);
    }
  } else {
    violations = checkRoot(root, rules, retired);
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

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
