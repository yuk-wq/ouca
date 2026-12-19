import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error .mjs には型がない
import { checkRoot, checkStdin } from '../scripts/check-docs.mjs';
import {
  DUP_MIN_LEN,
  checkCitations,
  checkDuplicates,
  checkLinks,
  checkSourceUrls,
  checkSources,
  parseSources,
  parseSpikes,
  // @ts-expect-error .mjs には型がない
} from '../scripts/check-docs-refs.mjs';

type V = { line: number; rule: string; message: string; file?: string };

const HEADER = '| ID | 資料と節 | URL | 取得日 | 原文 | 主張 |';
const SEP = '| --- | --- | --- | --- | --- | --- |';
const row = (cells: string[]) => `| ${cells.join(' | ')} |`;
const goodRow = [
  'cache-limit',
  'CacheService の制限',
  'https://developers.google.com/apps-script/reference/cache',
  '2026-12-10',
  'The maximum size of a value is 100KB.',
  '値は 100KB まで',
];
const sourcesDoc = (rows: string[][]) =>
  ['# 資料', '', '## 一覧', '', HEADER, SEP, ...rows.map(row), ''].join('\n');

const spikesDoc = [
  '# 技術検証',
  '## T1-1 自己更新',
  '### 1. 置き換え',
  '#### 読み込み方式 2. 時間',
  '### 補足の確認事項',
  '## T1-2 コピー',
  '### 5. 非表示',
  '### 追加の確認. プロパティ',
  '## T1-3 シート',
  '### S02、S03、S09 トリガー',
  '### S10、S14 メール',
  '### S15〜S18 管理',
  '## T1-7 API',
  '### P3 例外を捕まえて JSON で返す、P3-throw 捕まえない',
  '### D-consent 承認',
  '### A1-u0、A3 URL',
  '',
].join('\n');

const spikes = parseSpikes(spikesDoc);
const ctx = { spikes, sourceIds: new Set(['cache-limit']) };
const cite = (text: string): V[] => checkCitations(text, ctx);

describe('技術検証の項目の鍵', () => {
  it('節ごとに、見出しの先頭のラベルから項目の鍵を作る', () => {
    expect([...spikes.get('T1-1')!].sort()).toEqual(['1', '読み込み方式 2']);
    expect([...spikes.get('T1-2')!].sort()).toEqual(['5', '追加の確認']);
    const t13 = spikes.get('T1-3')!;
    for (const k of ['S02', 'S03', 'S09', 'S10', 'S14']) expect(t13.has(k)).toBe(true);
  });
  it('範囲は展開する', () => {
    const t13 = spikes.get('T1-3')!;
    for (const k of ['S15', 'S16', 'S17', 'S18']) expect(t13.has(k)).toBe(true);
    expect(t13.has('S19')).toBe(false);
  });
  it('ラベルのない見出しは項目にしない', () => {
    expect(spikes.get('T1-1')!.has('補足の確認事項')).toBe(false);
  });
  it('見出しの中の「、」の後ろの記号も項目にする', () => {
    const t17 = spikes.get('T1-7')!;
    expect(t17.has('P3')).toBe(true);
    expect(t17.has('P3-throw')).toBe(true);
    expect(t17.has('D-consent')).toBe(true);
    expect(spikes.get('T1-7')!.has('A1-u0')).toBe(true);
  });
});

describe('シナリオ: ない根拠を引くと、文書の確認で違反になる', () => {
  it('spikes.md にない項目は、場所と引いた名前が出る', () => {
    const vs = cite('前の行\n詳しくは T1-3 の S10、S99 を見る。');
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ line: 2, rule: 'unknown-spike' });
    expect(vs[0]!.message).toContain('S99');
  });
  it('spikes.md にない節は違反になる', () => {
    const vs = cite('T1-9 の S10');
    expect(vs.map((v) => v.rule)).toEqual(['unknown-spike']);
    expect(vs[0]!.message).toContain('T1-9');
  });
  it('ある項目（記号、数、追加の確認、範囲、読み込み方式）は違反にならない', () => {
    expect(cite('T1-3 の S10、S14 と T1-2 の 5、追加の確認')).toEqual([]);
    expect(cite('T1-7 の P3、P3-throw、D-consent')).toEqual([]);
    expect(cite('T1-3 の S15〜S18')).toEqual([]);
    expect(cite('読み込み方式 2 を使う')).toEqual([]);
  });
  it('範囲の中にない項目は違反になる', () => {
    expect(cite('T1-3 の S15〜S19').map((v) => v.rule)).toEqual(['unknown-spike']);
  });
  it('ない読み込み方式は違反になる', () => {
    const vs = cite('読み込み方式 7 を使う');
    expect(vs.map((v) => v.rule)).toEqual(['unknown-spike']);
    expect(vs[0]!.message).toContain('読み込み方式 7');
  });
  it('項目でない語（形、README、PR、手順）は引用に読まない', () => {
    expect(cite('T1-1 の形、T1-7 の README、T1-6 の PR、T1-7 の手順 1')).toEqual([]);
  });
  it('コードブロックの中は読まない', () => {
    expect(cite('```\nT1-3 の S99\n```')).toEqual([]);
  });
  it('一覧にない資料は、場所と引いた名前が出る', () => {
    const vs = cite('a\n根拠は 資料 no-such-id による。');
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ line: 2, rule: 'unknown-source' });
    expect(vs[0]!.message).toContain('no-such-id');
  });
  it('一覧にある資料は違反にならない', () => {
    expect(cite('根拠は 資料 cache-limit による。')).toEqual([]);
  });
  it('「資料」の後ろが空白1つの ID でなければ引用に読まない', () => {
    expect(cite('資料 は多い。資料集 abc。資料  abc。資料 ABC。')).toEqual([]);
  });
  it('ID はハイフン区切りの全体で照合する', () => {
    expect(cite('資料 cache-limit-2').map((v) => v.rule)).toEqual(['unknown-source']);
  });
});

describe('シナリオ: 資料の根拠を、リポジトリの中の原文で確認できる', () => {
  const rules = (rows: string[][]) => (checkSources(sourcesDoc(rows)) as V[]).map((v) => v.rule);
  it('完全な行は違反にならず、行が読める', () => {
    expect(rules([goodRow])).toEqual([]);
    const { rows } = parseSources(sourcesDoc([goodRow]));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 'cache-limit', date: '2026-12-10' });
    expect(rows[0].line).toBe(7);
  });
  it('URL、節、取得日、原文、主張のどれかがなければ違反になる', () => {
    for (const i of [1, 2, 3, 4, 5]) {
      const r = [...goodRow];
      r[i] = '';
      expect(rules([r]), `列 ${i}`).toEqual(['source-format']);
    }
  });
  it('URL が公式の資料でなければ違反になる', () => {
    const r = [...goodRow];
    r[2] = 'https://example.com/a';
    expect(rules([r])).toEqual(['source-format']);
    r[2] = 'https://support.google.com/a/answer/1';
    expect(rules([r])).toEqual([]);
  });
  it('取得日は実在する YYYY-MM-DD でなければ違反になる', () => {
    for (const d of ['2026-02-30', '2026-13-01', '2026/12/10', '2026-1-1']) {
      const r = [...goodRow];
      r[3] = d;
      expect(rules([r]), d).toEqual(['source-format']);
    }
    const r = [...goodRow];
    r[3] = '2028-02-29';
    expect(rules([r])).toEqual([]);
  });
  it('原文は10字以上でなければ違反になる', () => {
    const r = [...goodRow];
    r[4] = '123456789';
    expect(rules([r])).toEqual(['source-format']);
    r[4] = '1234567890';
    expect(rules([r])).toEqual([]);
  });
  it('原文に逆引用符（`）があれば違反になる。主張の列には書ける', () => {
    const r = [...goodRow];
    r[4] = 'It is `setValue` that sets a value.';
    expect(rules([r])).toEqual(['source-format']);
    const claim = [...goodRow];
    claim[5] = '`setValue` は値を書く';
    expect(rules([claim])).toEqual([]);
  });
  it('ID は形が合い、重ならない', () => {
    for (const id of ['Cache', '1abc', 'a_b', 'a--b', 'a-', 'cache', 'form']) {
      const r = [...goodRow];
      r[0] = id;
      expect(rules([r]), id).toEqual(['source-format']);
    }
    const r2 = [...goodRow];
    r2[0] = 'a1-b2-c3';
    expect(rules([r2])).toEqual([]);
    const vs = checkSources(sourcesDoc([goodRow, goodRow])) as V[];
    expect(vs).toHaveLength(1);
    expect(vs[0]!.line).toBe(8);
  });
  it('sources.md がないとき、表が読めないときは、その旨を1件の違反にする', () => {
    expect(checkSources(null)).toHaveLength(1);
    expect(checkSources('# 資料\n\n表がない\n')).toHaveLength(1);
    expect(checkSources(`## 一覧\n\n| ID | 資料 |\n| --- | --- |\n`)).toHaveLength(1);
  });
  it('一覧の見出しより前の表は読まない', () => {
    const text = `${HEADER}\n${SEP}\n${row(['x'])}\n\n${sourcesDoc([goodRow])}`;
    expect((parseSources(text).rows as unknown[]).length).toBe(1);
  });
});

describe('source-url', () => {
  it('developers.google.com と support.google.com の URL は違反になる（インラインのコードの中も）', () => {
    const vs = checkSourceUrls(
      'a\n見る https://developers.google.com/apps-script\n`https://support.google.com/x`',
    ) as V[];
    expect(vs.map((v) => [v.line, v.rule])).toEqual([
      [2, 'source-url'],
      [3, 'source-url'],
    ]);
    expect(vs[0]!.message).toContain('資料 <ID>');
  });
  it('コードブロックの中と、ほかの URL は違反にならない', () => {
    expect(checkSourceUrls('```\nhttps://developers.google.com/a\n```')).toEqual([]);
    expect(checkSourceUrls('https://github.com/x https://script.google.com/y')).toEqual([]);
  });
});

describe('文書の参照 broken-ref', () => {
  const docs: Record<string, string> = {
    'docs/to-be/design.md':
      '# 設計\n## 2. 構成\n### 2.14 画面\n## 12. 終わり\n本文の一文がここにある。\n',
    'docs/to-be/delivery-flow.md': '## 6. 流れ\n### 6.2 更新\n',
    'docs/to-be/spec/data-model.md': '## 4. 型\n### 4.1 注文\n',
    'CLAUDE.md': '# 決まり\n## テスト駆動\n',
  };
  const resolveDoc = (p: string) => {
    for (const base of ['', 'docs/to-be/', 'docs/to-be/spec/']) {
      const t = docs[base + p];
      if (t !== undefined) return t;
    }
    return null;
  };
  const self = '## 1. 自分\n### 1.2 節\n';
  const link = (text: string, withSelf = true): V[] =>
    checkLinks(text, { resolve: resolveDoc, self: withSelf ? self : null });

  it('見出しの番号がある参照は違反にならない', () => {
    expect(link('`docs/to-be/design.md` §2.14、`design.md` §12）')).toEqual([]);
  });
  it('番号がない参照は、場所と引いたものが出る', () => {
    const vs = link('a\n`docs/to-be/design.md` §2.15');
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ line: 2, rule: 'broken-ref' });
    expect(vs[0]!.message).toContain('design.md');
    expect(vs[0]!.message).toContain('§2.15');
  });
  it('番号は先頭が一致した見出しだけに合う（2 は 2.14 に合わない）', () => {
    expect(link('`data-model.md` §4.1').length).toBe(0);
    expect(link('`data-model.md` §4.2').length).toBe(1);
    expect(link('`design.md` §2').length).toBe(0);
    expect(link('`delivery-flow.md` §2').length).toBe(1);
    expect(link('`design.md` §1').length).toBe(1);
    expect(link('`design.md` §14').length).toBe(1);
  });
  it('「、§」で続く番号も同じ文書を指す', () => {
    expect(link('`design.md` §2、§12').length).toBe(0);
    const vs = link('`design.md` §2、§99、§98');
    expect(vs).toHaveLength(2);
  });
  it('文末の「.」は番号に含めない', () => {
    expect(link('`design.md` §2.').length).toBe(0);
  });
  it('指す文書が見つからなければ違反になる', () => {
    const vs = link('`docs/to-be/nothing.md` §1');
    expect(vs).toHaveLength(1);
    expect(vs[0]!.message).toContain('nothing.md');
  });
  it('パスは根、docs/to-be/、docs/to-be/spec/ の順に探す', () => {
    expect(link('`CLAUDE.md` §1').length).toBe(1);
    expect(link('`data-model.md` §4').length).toBe(0);
  });
  it('別名の設計書と受け渡しの文書が指す文書を引く', () => {
    expect(link('設計書 §2.14、§12 と 受け渡しの文書 §6.2')).toEqual([]);
    expect(link('設計書 §2.99').length).toBe(1);
    expect(link('受け渡しの文書 §9').length).toBe(1);
  });
  it('パスの付かない § は、その文書自身を指す', () => {
    expect(link('§1.2 を見る')).toEqual([]);
    const vs = link('x\n§7 を見る');
    expect(vs).toHaveLength(1);
    expect(vs[0]!.line).toBe(2);
  });
  it('パス付きの参照に続く § は、自分を指さない', () => {
    expect(link('`design.md` §2、§12')).toEqual([]);
  });
  it('自分を指す § は、標準入力のときは調べない', () => {
    expect(link('§99', false)).toEqual([]);
    expect(link('`design.md` §99', false)).toHaveLength(1);
  });
  it('「文」の参照は、見出しか本文にあれば違反にならない', () => {
    expect(link('`CLAUDE.md` の「テスト駆動」を見る')).toEqual([]);
    expect(link('`design.md` の「本文の一文がここにある。」')).toEqual([]);
    const vs = link('`CLAUDE.md` の「ない見出し」');
    expect(vs).toHaveLength(1);
    expect(vs[0]!.message).toContain('ない見出し');
  });
  it('コードにしていないパス、括弧つきの番号の並び、「と」でつながる番号も読む', () => {
    expect(link('design.md §2.14 のとおり')).toEqual([]);
    expect(link('design.md §2.15 のとおり')).toHaveLength(1);
    expect(link('`docs/to-be/design.md`（§2、§12）')).toEqual([]);
    expect(link('`docs/to-be/design.md`（§2、§99）')).toHaveLength(1);
    expect(link('`design.md` §2 と §99')).toHaveLength(1);
  });
  it('設計書の「文」の後に「と、」でつながる § は設計書を指す', () => {
    expect(link('設計書 §2.14 の「本文の一文がここにある。」と、§12')).toEqual([]);
    expect(link('設計書 §2.14 の「x」と、§99')[0]!.message).toContain('設計書');
  });
  it('つながらない § は自分を指す（別の文、間に言葉があるとき）', () => {
    expect(link('`design.md` §2。§1.2')).toEqual([]);
    expect(link('`design.md` §2 に従い、§1.2')).toEqual([]);
    expect(link('`design.md` §2 に従い、§12')).toHaveLength(1);
  });
  it('「以前の設計 §」は別の版を指すので照らさない', () => {
    expect(link('以前の設計 §9.9、§9.8')).toEqual([]);
  });
  it('コードブロックの中は読まない', () => {
    expect(link('```\n`design.md` §99\n§99\n```')).toEqual([]);
  });
});

describe('シナリオ: 決まりを1か所で直せる', () => {
  const a = 'あ'.repeat(DUP_MIN_LEN);
  const dup = (files: { file: string; text: string }[], opts = {}) =>
    checkDuplicates(files, opts) as V[];

  it('2つのファイルに同じ決まりの文があると、後ろのファイルの行が違反になり、前の場所が出る', () => {
    const vs = dup([
      { file: 'CLAUDE.md', text: `x\n${a}\n` },
      { file: '.claude/agents/implementer.md', text: `y\nz\n- ${a}\n` },
    ]);
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({
      file: '.claude/agents/implementer.md',
      line: 3,
      rule: 'duplicate-rule',
    });
    expect(vs[0]!.message).toContain('CLAUDE.md:2');
  });
  it('閾値の長さちょうどの連なりで違反になり、1字短いと違反にならない', () => {
    const base = 'い'.repeat(DUP_MIN_LEN);
    const files = (other: string) => [
      { file: 'CLAUDE.md', text: `前${base}後` },
      { file: 'AGENTS.md', text: `別${other}別` },
    ];
    expect(dup(files(base))).toHaveLength(1);
    expect(dup(files(base.slice(1)))).toHaveLength(0);
    expect(dup(files(base.slice(0, -1)))).toHaveLength(0);
  });
  it('同じファイルの中の重なりは違反にしない', () => {
    expect(dup([{ file: 'CLAUDE.md', text: `${a}\n${a}\n` }])).toEqual([]);
  });
  it('箇条書きの記号、表の |、空白の違いは無視する', () => {
    const spaced = a.split('').join(' ');
    const vs = dup([
      { file: 'CLAUDE.md', text: `- ${a}\n` },
      { file: 'AGENTS.md', text: `| ${spaced} | 他 |\n` },
      { file: 'work-plan.md', text: `1. ${a}\n` },
    ]);
    expect(vs.map((v) => v.file)).toEqual(['AGENTS.md', 'work-plan.md']);
  });
  it('コードブロックとインラインのコードは比べない', () => {
    expect(
      dup([
        { file: 'CLAUDE.md', text: `\`\`\`\n${a}\n\`\`\`\n\`${a}\` 他\n` },
        { file: 'AGENTS.md', text: `${a}\n\`${a}\`\n` },
      ]),
    ).toEqual([]);
  });
  it('「」で囲んだ節の名前を並べただけの参照は、写しと読まない', () => {
    const names =
      '「実行役とレビュー役に共通の決まり」「判断の根拠」「書く前と書くときの原則」「点検のループ」';
    expect(names.length).toBeGreaterThan(DUP_MIN_LEN);
    const headingsOf = [
      '実行役とレビュー役に共通の決まり',
      '判断の根拠',
      '書く前と書くときの原則',
      '点検のループ',
    ]
      .map((n) => `## ${n}`)
      .join('\n');
    expect(
      dup([
        {
          file: 'CLAUDE.md',
          text: `${headingsOf}\n${names}\n`,
        },
        { file: '.claude/agents/implementer.md', text: `- 次を読む。${names}に従う\n` },
        { file: '.claude/agents/spec-writer.md', text: `参照: ${names}\n` },
      ]),
    ).toEqual([]);
  });
  it('「」の中に閾値の長さ以上の同じ文を写した2つの文書は、違反になる', () => {
    expect(
      dup([
        { file: 'CLAUDE.md', text: `決まり「${a}」\n` },
        { file: 'AGENTS.md', text: `別の前置き「${a}」\n` },
      ]),
    ).toHaveLength(1);
  });
  it('短い「」の句でできた決まりの行の写しは、違反になる', () => {
    const rule =
      '- 「直す」「足す」は、「再現するテストを書いて通す」「誤った入力のテストを書いて通す」の形に直す（「テスト駆動」）';
    const vs = dup([
      { file: 'CLAUDE.md', text: `## テスト駆動\n${rule}\n` },
      { file: 'AGENTS.md', text: `${rule}\n` },
    ]);
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ file: 'AGENTS.md', line: 1 });
  });
  it('本物の CLAUDE.md の決まりの行は、見出しの名前の「」を除いても閾値以上あれば、写すと違反になる', () => {
    const text = readFileSync(resolve(import.meta.dirname, '..', 'CLAUDE.md'), 'utf8');
    const lines = text.split('\n');
    const headings = new Set(
      lines.filter((l) => /^#+\s/.test(l)).map((l) => l.replace(/^#+\s+/, '').trim()),
    );
    let fenced = false;
    const targets: string[] = [];
    for (const line of lines) {
      if (/^\s*```/.test(line)) fenced = !fenced;
      if (fenced || /^#/.test(line)) continue;
      const rest = line
        .replace(/`[^`]*`/g, '')
        .replace(/「([^「」]*)」/g, (m, n: string) => (headings.has(n) ? '' : m))
        .replace(/^\s*(?:[-*+]|\d+\.)\s+/, '')
        .replace(/[\s|]/g, '');
      if (rest.length >= DUP_MIN_LEN) targets.push(line);
    }
    expect(targets.length).toBeGreaterThan(0);
    const missed = targets.filter(
      (line) =>
        dup([
          { file: 'CLAUDE.md', text },
          { file: 'AGENTS.md', text: `${line}\n` },
        ]).length === 0,
    );
    expect(missed).toEqual([]);
  });
  it('「」の外にある閾値の長さの写しは、「」を含む行でも違反になる', () => {
    expect(
      dup([
        { file: 'CLAUDE.md', text: `「節の名前」${a}「別の節」\n` },
        { file: 'AGENTS.md', text: `「ほかの名前」${a}\n` },
      ]),
    ).toHaveLength(1);
  });
  it('行をまたぐ連なりは比べない', () => {
    const half = 'う'.repeat(DUP_MIN_LEN / 2);
    expect(
      dup([
        { file: 'CLAUDE.md', text: `${half}\n${half}\n` },
        { file: 'AGENTS.md', text: `${half}${half}\n` },
      ]),
    ).toEqual([]);
  });
  it('3つのファイルで重なれば、前にある最初のファイルを指す', () => {
    const vs = dup([
      { file: 'A.md', text: `${a}\n` },
      { file: 'B.md', text: `${a}\n` },
      { file: 'C.md', text: `${a}\n` },
    ]);
    expect(vs.map((v) => [v.file, v.message.includes('A.md:1')])).toEqual([
      ['B.md', true],
      ['C.md', true],
    ]);
  });
});

describe('npm run check:docs への組み込み（仮のリポジトリ）', () => {
  const make = (files: Record<string, string>) => {
    const root = mkdtempSync(join(tmpdir(), 'ouca-refs-'));
    for (const [p, t] of Object.entries(files)) {
      mkdirSync(dirname(join(root, p)), { recursive: true });
      writeFileSync(join(root, p), t);
    }
    return root;
  };
  const rulesOf = (vs: V[]) => vs.map((v) => v.rule).sort();
  const dupLine = 'お'.repeat(DUP_MIN_LEN);

  it('A、B、C、D の規則が動き、ファイルと行が出る', () => {
    const root = make({
      'docs/to-be/sources.md': sourcesDoc([goodRow]),
      'docs/to-be/spikes.md': spikesDoc,
      'docs/to-be/design.md':
        '## 1. 設計\nT1-3 の S99。資料 no-such。https://developers.google.com/x\n',
      'docs/to-be/work-plan.md': '## 1. 計画\n`design.md` §9\n',
      'CLAUDE.md': `${dupLine}\n`,
      'AGENTS.md': `${dupLine}\n`,
    });
    const vs = checkRoot(root, []) as V[];
    expect(rulesOf(vs)).toEqual([
      'broken-ref',
      'duplicate-rule',
      'source-url',
      'unknown-source',
      'unknown-spike',
    ]);
    const unk = vs.find((v) => v.rule === 'unknown-spike')!;
    expect(unk).toMatchObject({ file: 'docs/to-be/design.md', line: 2 });
    expect(vs.find((v) => v.rule === 'duplicate-rule')).toMatchObject({ file: 'AGENTS.md' });
  });
  it('sources.md の違反は、その行に出る', () => {
    const bad = [...goodRow];
    bad[3] = '2026-02-30';
    const root = make({
      'docs/to-be/sources.md': sourcesDoc([bad]),
      'docs/to-be/spikes.md': spikesDoc,
    });
    const vs = checkRoot(root, []) as V[];
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ file: 'docs/to-be/sources.md', line: 7, rule: 'source-format' });
  });
  it('sources.md の中の公式の URL は source-url にしない', () => {
    const root = make({
      'docs/to-be/sources.md': sourcesDoc([goodRow]),
      'docs/to-be/spikes.md': spikesDoc,
    });
    expect(checkRoot(root, [])).toEqual([]);
  });
  it('標準入力では A の引用、B、C のパス付きの参照を調べ、D と自分を指す § は調べない', () => {
    const root = make({
      'docs/to-be/sources.md': sourcesDoc([goodRow]),
      'docs/to-be/spikes.md': spikesDoc,
      'docs/to-be/design.md': '## 1. 設計\n',
      'CLAUDE.md': `${dupLine}\n`,
      'AGENTS.md': `${dupLine}\n`,
    });
    const text = [
      'T1-3 の S99、資料 no-such、https://developers.google.com/x',
      '`design.md` §5、§99',
      '§77 は自分',
      dupLine,
    ].join('\n');
    const vs = checkStdin(text, root, []) as V[];
    expect(rulesOf(vs)).toEqual([
      'broken-ref',
      'broken-ref',
      'source-url',
      'unknown-source',
      'unknown-spike',
    ]);
  });
  it('--stdin でも --root を使い、出力は ファイル:行 [規則] 文 の形', () => {
    const root = make({
      'docs/to-be/sources.md': sourcesDoc([goodRow]),
      'docs/to-be/spikes.md': spikesDoc,
    });
    const r = spawnSync(
      'node',
      [resolve(import.meta.dirname, '../scripts/check-docs.mjs'), '--stdin', '--root', root],
      { input: 'T1-3 の S99\n', encoding: 'utf8' },
    );
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^\(標準入力\):1 \[unknown-spike\] .*S99/m);
  });
});
