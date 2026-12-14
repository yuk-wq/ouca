// Issue #127（検証の設計と手順も点検の対象にする）、#130（使わなくなった言い回しの一覧）、
// #125 の点検（設計書に決定の日付の印を戻さない）のテスト。
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkIssueTexts,
  checkRoot,
  checkStdin,
  checkText,
  collectTargets,
  parseIssueArgs,
  // @ts-expect-error .mjs には型がない
} from '../scripts/check-docs.mjs';
import rules from '../scripts/doc-rules.json';

type V = { file: string; line: number; rule: string; message: string; replace?: string };

const EMPTY_SOURCES =
  '## 一覧\n\n| ID | 資料と節 | URL | 取得日 | 原文 | 主張 |\n| --- | --- | --- | --- | --- | --- |\n';
const REAL_ROOT = resolve(import.meta.dirname, '..');

function makeRoot(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'ouca-spikes-retired-'));
  mkdirSync(join(root, 'docs/to-be'), { recursive: true });
  writeFileSync(join(root, 'docs/to-be/sources.md'), EMPTY_SOURCES);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}
const run = (files: Record<string, string>, retired: unknown[] = []) =>
  checkRoot(makeRoot(files), rules, retired) as V[];

// 使わなくなった言い回しの一覧の行の形（実装で決める形の案。一覧のファイルも同じ形）
const PHRASE = {
  pattern: '前回のメニューを先に出す',
  issue: 128,
  note: '前回のメニューを先に出す形はやめた',
  allow: {
    files: ['spikes/'],
    sections: [
      { file: 'docs/to-be/design.md', heading: '4.1' },
      { file: 'docs/to-be/design.md', heading: '4.2' },
    ],
    issues: [128, 33, 130],
    comments: [70],
  },
};

describe('シナリオ: 検証の設計で資料を名前で引くと、違反になる', () => {
  it('spikes の下の DESIGN.md と README.md が対象に入り、ほかの md は入らない', () => {
    const root = makeRoot({
      'spikes/x/DESIGN.md': '',
      'spikes/x/README.md': '',
      'spikes/x/NOTES.md': '',
      'spikes/x/sub/DESIGN.md': '',
    });
    const files: string[] = collectTargets(root).map((p: string) => p.replace(root + '/', ''));
    expect(files).toContain('spikes/x/DESIGN.md');
    expect(files).toContain('spikes/x/README.md');
    expect(files).not.toContain('spikes/x/NOTES.md');
  });
  it('DESIGN.md の「Cache の資料」の行を source-by-name の違反にし、文書と行を出す', () => {
    const v = run({ 'spikes/x/DESIGN.md': '# 設計\n\nCache の資料による。\n' });
    expect(v.map((x) => [x.file, x.line, x.rule])).toEqual([
      ['spikes/x/DESIGN.md', 3, 'source-by-name'],
    ]);
  });
  it('README.md にも同じ規則を当てる', () => {
    const v = run({ 'spikes/x/README.md': 'Cache の資料による。\n' });
    expect(v.map((x) => [x.file, x.line, x.rule])).toEqual([
      ['spikes/x/README.md', 1, 'source-by-name'],
    ]);
  });
});

describe('シナリオ: 表の行のセルの数が見出しと違うと、違反になる', () => {
  const table = (...rows: string[]) =>
    ['| a | b | c |', '| --- | --- | --- |', ...rows].join('\n') + '\n';
  it('見出しが3列で行が2列だと、文書と行と、見出しと行のセルの数を出す', () => {
    const v = run({ 'spikes/x/DESIGN.md': table('| 1 | 2 | 3 |', '| 1 | 2 |') });
    expect(v).toHaveLength(1);
    expect(v[0]!.file).toBe('spikes/x/DESIGN.md');
    expect(v[0]!.line).toBe(4);
    expect(v[0]!.message).toContain('3');
    expect(v[0]!.message).toContain('2');
  });
  it('行が多すぎても違反にする', () => {
    const v = run({ 'docs/to-be/design.md': table('| 1 | 2 | 3 | 4 |') });
    expect(v.map((x) => [x.file, x.line])).toEqual([['docs/to-be/design.md', 3]]);
  });
  it('セルの数が合う表は違反にしない', () => {
    expect(run({ 'spikes/x/DESIGN.md': table('| 1 | 2 | 3 |') })).toEqual([]);
  });
  it('表が終わった後の別の表は、その見出しの列数で数える', () => {
    const text = table('| 1 | 2 | 3 |') + '\n| a | b |\n| --- | --- |\n| 1 | 2 |\n';
    expect(run({ 'spikes/x/DESIGN.md': text })).toEqual([]);
  });
});

describe('シナリオ: セルの中のエスケープした縦線は、区切りに数えない', () => {
  it('`\\|` を含む行は、セルの数の違反にならない', () => {
    const text = '| a | b |\n| --- | --- |\n| x \\| y | z |\n| `p\\|q` | z |\n';
    expect(run({ 'spikes/x/DESIGN.md': text })).toEqual([]);
  });
});

describe('シナリオ: コードの囲みの中の、エスケープしていない縦線も区切りに数える', () => {
  it('コードの囲みの中の縦線でセルが増え、見出しと違えば違反になる', () => {
    const text = '| a | b |\n| --- | --- |\n| `p|q` | z |\n';
    const v = run({ 'spikes/x/DESIGN.md': text });
    expect(v).toHaveLength(1);
    expect(v[0]!.line).toBe(3);
    expect(v[0]!.message).toContain('2');
    expect(v[0]!.message).toContain('3');
  });
  it('縦線を数えた結果が見出しと同じなら、違反にしない', () => {
    const text = '| a | b | c |\n| --- | --- | --- |\n| `p|q` | z |\n';
    expect(run({ 'spikes/x/DESIGN.md': text })).toEqual([]);
  });
});

describe('シナリオ: 今の文書は、広げた点検を通る', () => {
  it('main の文書と spikes の下の DESIGN.md と README.md に、違反が出ない', () => {
    const retired = JSON.parse(
      readFileSync(join(REAL_ROOT, 'scripts/retired-phrases.json'), 'utf8'),
    );
    expect(checkRoot(REAL_ROOT, rules, retired)).toEqual([]);
  });
});

describe('シナリオ: 使わなくなった言い回しが文書にあると、違反になる', () => {
  it('設計書の許す場所の外の言い回しを、文書と行と言い回しと、決め直した Issue の番号つきで出す', () => {
    const v = run({ 'docs/to-be/design.md': '# 設計\n\n前回のメニューを先に出す。\n' }, [PHRASE]);
    expect(v).toHaveLength(1);
    expect(v[0]!.file).toBe('docs/to-be/design.md');
    expect(v[0]!.line).toBe(3);
    expect(v[0]!.message).toContain('前回のメニューを先に出す');
    expect(v[0]!.message).toContain('#128');
  });
  it('正規表現で書いた言い回しも見つける', () => {
    const v = run({ 'docs/to-be/design.md': 'usingInitialCode を使う\n' }, [
      { pattern: 'using[A-Z]\\w*Code', issue: 70, note: '使わない', allow: {} },
    ]);
    expect(v).toHaveLength(1);
    expect(v[0]!.message).toContain('#70');
  });
});

describe('シナリオ: Issue の本文にあっても、違反になる', () => {
  it('check:issue の本文の確認で、行と言い回しが出る', () => {
    const v = checkStdin('# 題\n\n前回のメニューを先に出す\n', REAL_ROOT, rules, '(Issue #62)', {
      retired: [PHRASE],
      origin: { issue: 62, comment: false },
    }) as V[];
    const hit = v.filter((x) => x.message.includes('前回のメニューを先に出す'));
    expect(hit).toHaveLength(1);
    expect(hit[0]!.line).toBe(3);
  });
});

describe('シナリオ: 検証の記録の中は違反にしない', () => {
  it('spikes の下の記録の言い回しは違反にならない', () => {
    const v = run(
      {
        'spikes/x/DESIGN.md': '前回のメニューを先に出す\n',
        'spikes/x/README.md': '前回のメニューを先に出す\n',
      },
      [PHRASE],
    );
    expect(v).toEqual([]);
  });
});

describe('シナリオ: 決定の理由を書いた場所は違反にしない', () => {
  const design = [
    '## 4.1 メニュー',
    '前回のメニューを先に出す形は採らない。',
    '## 4.2 保存',
    '前回のメニューを先に出す形は採らない。',
    '### 4.2.1 細目',
    '前回のメニューを先に出す形は採らない。',
    '## 4.3 別の節',
    '前回のメニューを先に出す。',
    '',
  ].join('\n');
  it('設計書の許す節の中（下位の見出しを含む）は違反にならず、節の外は違反になる', () => {
    const v = run({ 'docs/to-be/design.md': design }, [PHRASE]);
    expect(v.map((x) => [x.file, x.line])).toEqual([['docs/to-be/design.md', 8]]);
  });
  it('許す場所にないファイルの同じ言い回しは違反になる', () => {
    const v = run({ 'docs/to-be/spec/a.md': '前回のメニューを先に出す\n' }, [PHRASE]);
    expect(v.map((x) => x.file)).toEqual(['docs/to-be/spec/a.md']);
  });
  it('許す Issue の本文は違反にならず、許さない Issue の本文は違反になる', () => {
    const at = (issue: number) =>
      (
        checkStdin('前回のメニューを先に出す\n', REAL_ROOT, rules, `(Issue #${issue})`, {
          retired: [PHRASE],
          origin: { issue, comment: false },
        }) as V[]
      ).filter((x) => x.message.includes('前回のメニューを先に出す'));
    for (const n of [128, 33, 130]) expect(at(n), `#${n}`).toEqual([]);
    expect(at(62)).toHaveLength(1);
  });
  it('許すコメントは、その Issue のコメントだけが違反にならない（本文は違反になる）', () => {
    const at = (issue: number, comment: boolean) =>
      (
        checkStdin('前回のメニューを先に出す\n', REAL_ROOT, rules, '(x)', {
          retired: [PHRASE],
          origin: { issue, comment },
        }) as V[]
      ).filter((x) => x.message.includes('前回のメニューを先に出す'));
    expect(at(70, true)).toEqual([]);
    expect(at(70, false)).toHaveLength(1);
    expect(at(71, true)).toHaveLength(1);
  });
});

describe('シナリオ: Issue のコメントも確認できる', () => {
  it('--comments を付けた引数を読む', () => {
    expect(parseIssueArgs(['70', '--comments'])).toEqual({
      numbers: [70],
      comments: true,
      error: null,
    });
    expect(parseIssueArgs(['70'])).toEqual({ numbers: [70], comments: false, error: null });
    expect(parseIssueArgs(['x', '--comments']).error).toContain('x');
  });
  it('本文とコメントを同じ規則で確認し、違反の出どころ（本文かコメントか）を分ける', () => {
    const v = checkIssueTexts(
      { number: 62, body: 'Oka が使う\n', comments: ['何もない\n', '利用者が使う\n'] },
      REAL_ROOT,
      rules,
      { retired: [] },
    ) as V[];
    expect(v.map((x) => x.message.match(/Oka|利用者/)?.[0])).toEqual(['Oka', '利用者']);
    expect(new Set(v.map((x) => x.file)).size).toBe(2);
  });
  it('コメントの中の言い回しは、一覧が許すコメントの Issue なら違反にならない', () => {
    const v = checkIssueTexts(
      { number: 70, body: '', comments: ['前回のメニューを先に出す\n'] },
      REAL_ROOT,
      rules,
      { retired: [PHRASE] },
    ) as V[];
    expect(v).toEqual([]);
  });
});

describe('シナリオ: 一覧の行を足すか消すだけで、点検が変わる', () => {
  it('一覧に行を足すとその言い回しを見つけ、消すと見つけない（コードは同じ）', () => {
    const files = { 'docs/to-be/design.md': '別の言い回しを使う\n' };
    const extra = { pattern: '別の言い回し', issue: 99, note: 'x', allow: {} };
    expect(run(files, [PHRASE])).toEqual([]);
    expect(run(files, [PHRASE, extra])).toHaveLength(1);
  });
  it('実際の一覧のファイルは、各行に正規表現、決め直した Issue の番号、許す場所を持つ', () => {
    const list = JSON.parse(readFileSync(join(REAL_ROOT, 'scripts/retired-phrases.json'), 'utf8'));
    expect(list.length).toBeGreaterThan(0);
    for (const r of list) {
      expect(() => new RegExp(r.pattern)).not.toThrow();
      expect(Number.isInteger(r.issue)).toBe(true);
      expect(typeof r.allow).toBe('object');
    }
  });
});

describe('シナリオ: 今の文書は、一覧の点検を通る', () => {
  it('実際の一覧で、main の文書に使わなくなった言い回しの違反が出ない', () => {
    const retired = JSON.parse(
      readFileSync(join(REAL_ROOT, 'scripts/retired-phrases.json'), 'utf8'),
    );
    const v = (checkRoot(REAL_ROOT, rules, retired) as V[]).filter((x) => x.rule === 'retired');
    expect(v).toEqual([]);
  });
});

describe('#130 のコメント: 「版」を「バージョン」に直す', () => {
  it('「版」を使わない語として見つけ、「バージョン」を置き換えの候補に出す', () => {
    const v = checkText('古い版を使う\n', { kind: 'joutai', rules }) as V[];
    expect(v).toHaveLength(1);
    expect(v[0]!.rule).toBe('word');
    expect(v[0]!.replace).toContain('バージョン');
  });
});

describe('設計書の決定の日付の印（#125）', () => {
  it('設計書の「2026-12-11 決定」の日付を違反にし、経緯は Issue と git の履歴に置くと伝える', () => {
    const v = run({ 'docs/to-be/design.md': '# 設計\n\n方針を決めた（2026-12-11 決定、#108）\n' });
    expect(v).toHaveLength(1);
    expect(v[0]!.file).toBe('docs/to-be/design.md');
    expect(v[0]!.line).toBe(3);
    expect(v[0]!.message).toContain('Issue');
    expect(v[0]!.message).toContain('git');
  });
  it('2026/11/21 の形の例の日付は違反にしない', () => {
    expect(run({ 'docs/to-be/design.md': '| 日付 |\n| --- |\n| 2026/11/21 |\n' })).toEqual([]);
  });
  it('docs/to-be/ の下と spec の下の文書の日付も違反にする', () => {
    for (const f of ['docs/to-be/spec/a.md', 'docs/to-be/work-plan.md', 'docs/to-be/glossary.md']) {
      const v = run({ [f]: '# 題\n\n2026-12-11 に決めた\n' });
      expect(
        v.map((x) => [x.file, x.line, x.rule]),
        f,
      ).toEqual([[f, 3, 'decision-date']]);
    }
  });
  it('違反の文言は設計書に限らず、経緯は Issue と git の履歴に置くと伝える', () => {
    const v = run({ 'docs/to-be/spec/a.md': '2026-12-11 に決めた\n' });
    expect(v[0]!.message).not.toContain('設計書');
    expect(v[0]!.message).toContain('Issue');
    expect(v[0]!.message).toContain('git');
  });
  it('資料の取得日（sources.md）の日付は違反にしない', () => {
    expect(
      run({
        'docs/to-be/sources.md': EMPTY_SOURCES + '\n取得日は 2026-12-11\n',
      }),
    ).toEqual([]);
  });
  it('Issue の本文の日付は違反にしない', () => {
    const v = checkStdin('2026-12-11 に決めた\n', REAL_ROOT, rules, '(Issue #1)') as V[];
    expect(v).toEqual([]);
  });
});

describe('追加の確認（レビューの指示）', () => {
  it('設計書の日付の規則は、インラインのコードの中の日付を違反にしない', () => {
    const text = 'ファイルは `_work/raw/getMenuData_2026-11-21.json` に置く\n';
    expect(run({ 'docs/to-be/design.md': text })).toEqual([]);
  });
  it('設計書の日付の規則は、コードの外の日付を、コードと同じ行でも違反にする', () => {
    const text = '`a` を決めた（2026-12-11 決定）\n';
    expect(run({ 'docs/to-be/design.md': text })).toHaveLength(1);
  });
  it('表のセルの数の規則は、コードの囲みの中の表のような行を数えない', () => {
    const text = [
      '```gherkin',
      '| a | b | c |',
      '| 1 | 2 |',
      '```',
      '```mermaid',
      '| x |',
      '| y | z |',
      '```',
      '',
    ].join('\n');
    expect(run({ 'spikes/x/DESIGN.md': text })).toEqual([]);
  });
  it('許す節の照合は、見出しの節の番号との一致で行う', () => {
    const at = (heading: string) =>
      run({ 'docs/to-be/design.md': `${heading}\n前回のメニューを先に出す\n` }, [PHRASE]);
    expect(at('### 4.1 スプラッシュ')).toEqual([]);
    expect(at('## 4.2. 保存')).toEqual([]);
    expect(at('### 14.1 x')).toHaveLength(1);
    expect(at('### 4.10 x')).toHaveLength(1);
    expect(at('### 4.1.2 x')).toHaveLength(1);
  });
  it('「版」の規則は「出版」「初版」「改版」のような語を巻き込まない', () => {
    for (const t of ['出版する', '初版を出す', '改訂版の話', '版数']) {
      const v = checkText(`${t}\n`, { kind: 'joutai', rules }) as V[];
      expect(
        v.filter((x) => x.message.includes('版')),
        t,
      ).toEqual([]);
    }
    const hit = checkText('版を指定する。新しい版と古い版\n', { kind: 'joutai', rules }) as V[];
    expect(hit.length).toBeGreaterThanOrEqual(2);
  });
  it('表の区切りの行（配置の指定を含む）を、セルの数の違反にしない', () => {
    const text = '| a | b | c |\n| :--- | :---: | ---: |\n| 1 | 2 | 3 |\n';
    expect(run({ 'spikes/x/DESIGN.md': text })).toEqual([]);
  });
});

describe('点検から外す文書（scripts/doc-exclusions.json）は word の規則だけを外す', () => {
  const EXCLUDED_FILE = 'spikes/T1-3-sheet-features/DESIGN.md';
  const list = JSON.parse(readFileSync(join(REAL_ROOT, 'scripts/doc-exclusions.json'), 'utf8'));
  it('各行は、外す規則（word だけ）と理由を持つ', () => {
    expect(list.length).toBeGreaterThan(0);
    for (const e of list) {
      expect(e.rules, e.file).toEqual(['word']);
      expect(e.reason, e.file).not.toBe('');
    }
  });
  it('外した文書でも、使わない語は違反にならない', () => {
    expect(run({ [EXCLUDED_FILE]: '枠を確かめる\n' })).toEqual([]);
  });
  it('外した文書でも、資料を名前で引く行、表のセルの数、ダッシュは違反にする', () => {
    const text = 'Cache の資料による。\n\n| a | b |\n| --- | --- |\n| 1 |\n\n前―後\n';
    expect(
      run({ [EXCLUDED_FILE]: text })
        .map((v) => [v.line, v.rule] as [number, string])
        .sort((a, b) => a[0] - b[0]),
    ).toEqual([
      [1, 'source-by-name'],
      [5, 'table-cells'],
      [7, 'dash'],
    ]);
  });
  it('外した文書でも、パスを書いた § の参照の切れは違反にする', () => {
    const v = run({
      [EXCLUDED_FILE]: '設計書 §99 を見る\n',
      'docs/to-be/design.md': '## 1. a\n',
    });
    expect(v.map((x) => x.rule)).toContain('broken-ref');
  });
  it('外していない spikes の文書は、使わない語も違反にする', () => {
    expect(run({ 'spikes/x/DESIGN.md': '枠を確かめる\n' }).length).toBeGreaterThan(0);
  });
});

describe('コードの囲みと日付の境界', () => {
  it('コードの囲みの中の「# 4.1 …」は見出しと読まず、囲みの後の言い回しは節の外として違反にする', () => {
    const text = '## 4.3 別の節\n```\n# 4.1 見出しに見える行\n```\n前回のメニューを先に出す\n';
    const v = run({ 'docs/to-be/design.md': text }, [PHRASE]);
    expect(v.map((x) => x.line)).toEqual([5]);
  });
  it('囲みの中の言い回しも、囲みの外の許す節の中なら違反にしない', () => {
    const text = '## 4.1 節\n```\n前回のメニューを先に出す\n```\n';
    expect(run({ 'docs/to-be/design.md': text }, [PHRASE])).toEqual([]);
  });
  it('日付の規則は、英数字、アンダースコア、ハイフンに続く日付の形（名前の一部）を違反にしない', () => {
    for (const t of [
      'x2026-12-11',
      'a_2026-12-11.json',
      '12026-12-11',
      'v-2026-12-11',
      '2026-12-110',
    ]) {
      expect(run({ 'docs/to-be/design.md': `${t}\n` }), t).toEqual([]);
    }
  });
  it('日付の規則は、日本語の文字や括弧に続く日付を違反にする', () => {
    for (const t of ['決定（2026-12-11）', '、2026-12-11 に決めた', '2026-12-11']) {
      expect(run({ 'docs/to-be/design.md': `${t}\n` }).length, t).toBe(1);
    }
  });
});

describe('「ローダーにバンドルを埋める」の類の否定', () => {
  const retired = JSON.parse(readFileSync(join(REAL_ROOT, 'scripts/retired-phrases.json'), 'utf8'));
  const at = (t: string) => run({ 'docs/to-be/spec/a.md': `${t}\n` }, retired);
  it('「埋めない」「埋めず」「埋め込まない」「埋めません」は違反にしない', () => {
    for (const t of [
      'ローダーにバンドルを埋めない',
      'ローダーにバンドルを埋めず',
      'ローダーにバンドルを埋め込まない',
      'ローダーにバンドルを埋めません',
      'ローダーにバンドルを埋め込みません',
    ]) {
      expect(at(t), t).toEqual([]);
    }
  });
  it('「埋める」「埋め込む」は違反にする', () => {
    for (const t of ['ローダーにバンドルを埋める', 'ローダーにバンドルを埋め込む']) {
      expect(at(t).length, t).toBe(1);
    }
  });
});

describe('パスのない文書名の参照先（大文字と小文字を区別する）', () => {
  const ref = '`DESIGN.md` §1 を見る\n';
  it('spikes の文書の「DESIGN.md」は、同じフォルダの DESIGN.md を指す', () => {
    expect(run({ 'spikes/x/README.md': ref, 'spikes/x/DESIGN.md': '## 1. 設計\n' })).toEqual([]);
  });
  it('同じフォルダの DESIGN.md に、その § の見出しがなければ違反にする', () => {
    const v = run({
      'spikes/x/README.md': '`DESIGN.md` §9\n',
      'spikes/x/DESIGN.md': '## 1. a\n',
    });
    expect(v.map((x) => x.rule)).toEqual(['broken-ref']);
  });
  it('同じフォルダにないときは違反にする（別のフォルダの DESIGN.md は指さない）', () => {
    const v = run({ 'spikes/x/README.md': ref, 'spikes/y/DESIGN.md': '## 1. 設計\n' });
    expect(v.map((x) => [x.file, x.rule])).toEqual([['spikes/x/README.md', 'broken-ref']]);
  });
  it('大文字と小文字が違う docs/to-be/design.md には当たらない', () => {
    const v = run({ 'spikes/x/README.md': ref, 'docs/to-be/design.md': '## 1. 設計\n' });
    expect(v.map((x) => [x.file, x.rule])).toEqual([['spikes/x/README.md', 'broken-ref']]);
  });
  it('パスの途中にファイルがある参照は、点検を止めずに違反にする', () => {
    const v = run({
      'spikes/x/README.md': '`spikes/x/DESIGN.md/a.md` §1\n',
      'spikes/x/DESIGN.md': '## 1. 設計\n',
    });
    expect(v.map((x) => [x.file, x.rule])).toEqual([['spikes/x/README.md', 'broken-ref']]);
  });
  it('パス付きの参照も、大文字と小文字が違えば見つけない', () => {
    const v = run({
      'spikes/x/README.md': '`docs/to-be/DESIGN.md` §1\n',
      'docs/to-be/design.md': '## 1. 設計\n',
    });
    expect(v.map((x) => x.rule)).toEqual(['broken-ref']);
  });
  it('docs/to-be の文書の、パスのない名前（spikes.md、design.md）は今までどおり見つかる', () => {
    const v = run({
      'docs/to-be/spec/a.md': '`design.md` §1 と `spikes.md` §1\n',
      'docs/to-be/design.md': '## 1. 設計\n',
      'docs/to-be/spikes.md': '## 1. 記録\n',
    });
    expect(v).toEqual([]);
  });
});

describe('作業の決まりの文書に書いたパスの存在は、大文字と小文字を区別して確認する', () => {
  const files = {
    'scripts/check-docs.mjs': '',
    'docs/to-be/spec/loader.md': '',
  };
  const paths = (text: string) =>
    run({ ...files, 'CLAUDE.md': `${text}\n` }).filter((v) => v.rule === 'missing-path');
  it('正しい名前のパスは違反にしない', () => {
    expect(paths('`scripts/check-docs.mjs` と `docs/to-be/spec/loader.md`')).toEqual([]);
  });
  it('ファイル名の大文字と小文字が違うパスは違反にする', () => {
    expect(paths('`scripts/Check-Docs.mjs`')).toHaveLength(1);
  });
  it('フォルダ名の大文字と小文字が違うパスも違反にする', () => {
    expect(paths('`docs/To-be/spec/loader.md`')).toHaveLength(1);
    expect(paths('`docs/to-be/Spec/loader.md`')).toHaveLength(1);
  });
  it('パターンの手前のフォルダも、大文字と小文字を区別する', () => {
    expect(paths('`docs/to-be/spec/*.md`')).toEqual([]);
    expect(paths('`docs/to-be/Spec/*.md`')).toHaveLength(1);
  });
});
