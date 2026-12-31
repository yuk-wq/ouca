// #131
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error .mjs には型がない
import { checkIssueTexts, checkRoot, checkText } from '../scripts/check-docs.mjs';
import {
  checkCitations,
  checkDecisionDates,
  checkLinks,
  checkTableCells,
  checkTermMissing,
  parseSpikes,
  // @ts-expect-error .mjs には型がない
} from '../scripts/check-docs-refs.mjs';

type V = { line: number; rule: string; message: string; file?: string };

const make = (files: Record<string, string>): string => {
  const root = mkdtempSync(join(tmpdir(), 'ouca-consistency-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
};
const only = (vs: V[], rule: string) => vs.filter((v) => v.rule === rule);

const glossary = [
  '## 1. 書き分けの決まり',
  '',
  '| 言葉 | 使う意味 | ほかの意味のときの書き方 |',
  '|---|---|---|',
  '| 公開 | メニューを公開 | 別の書き方 |',
  '| タグ | 豆のタグ | 別の書き方 |',
  '',
  '## 2. コードの置き方',
  '',
  '| 用語 | 意味 |',
  '|---|---|',
  '| ローダー | スクリプト |',
  '| ローダーの処理 | ローダーの操作 |',
  '| 入口 | 直接呼ぶ関数 |',
  '| `adminCall`、`adminUpload` | 管理画面の入口 |',
  '| 保存場所（A、B） | コードの置き場 |',
  '| 表示、非表示 | 豆を出すか |',
  '',
  '## 5. 進め方',
  '',
  '| 用語 | 意味 |',
  '|---|---|',
  '| タグ（@実機、@文書） | Gherkin のタグ |',
  '',
].join('\n');
const doc = (body: string, rows: string[] = []) =>
  ['# 設計書', '', '## 用語', '', '| 用語 | 意味 |', '|---|---|', ...rows, '', '## 1. 本文', body]
    .join('\n')
    .concat('\n');
const missing = (body: string, rows?: string[]): V[] =>
  checkTermMissing(doc(body, rows), glossary) as V[];

describe('シナリオ: 用語集の語を本文が使っているのに、用語の表にないと違反になる', () => {
  it('最初に使った行と、語と、用語集の行が出る', () => {
    const vs = missing('前の行\nローダーの処理を呼ぶ\nローダーの処理を直す');
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ line: 10, rule: 'term-missing' });
    expect(vs[0]!.message).toContain('ローダーの処理');
    expect(vs[0]!.message).toContain('13 行目');
  });
  it('「、」で並べた見出し語は1語ずつ数え、コードの記号と括弧の補足を外して探す', () => {
    expect(missing('`adminUpload` で送る')).toHaveLength(1);
    expect(missing('保存場所に書く')).toHaveLength(1);
  });
  it('設計書、受け渡しの文書、ワークプラン、管理画面の要件定義書を対象にし、仕様は対象にしない', () => {
    const names = ['design', 'delivery-flow', 'work-plan', 'admin-requirements', 'spec/x'];
    const root = make({
      'docs/to-be/glossary.md': glossary,
      ...Object.fromEntries(names.map((n) => [`docs/to-be/${n}.md`, doc('入口を呼ぶ')])),
    });
    expect(
      only(checkRoot(root, []) as V[], 'term-missing')
        .map((v) => v.file)
        .sort(),
    ).toEqual(
      names
        .slice(0, 4)
        .map((n) => `docs/to-be/${n}.md`)
        .sort(),
    );
  });
});

describe('シナリオ: 用語の表に転記してあれば、違反にならない', () => {
  it('転記した行があれば、語の欠けの違反は出ない', () => {
    expect(missing('ローダーの処理を呼ぶ', ['| ローダーの処理 | ローダーの操作 |'])).toEqual([]);
  });
  it('用語の表の中の行に出る語は、本文で使った数に入れない', () => {
    expect(missing('本文', ['| ローダーの処理 | 入口から呼ぶ、ローダーの操作 |'])).toEqual([]);
  });
});

describe('シナリオ: 用語集の §1 の語と、語の一部だけが重なる別の語は、違反にしない', () => {
  it('§1 の語と、§1 の語を含む別の語', () => {
    expect(missing('公開を押す。公開データを読む。タグを付ける')).toEqual([]);
  });
  it('長い語の中の短い語は、短い語として数えない', () => {
    const vs = missing('ローダーの処理を呼ぶ');
    expect(vs.map((v) => v.message).join()).not.toContain('「ローダー」');
  });
  it('漢字、カタカナ、英数字が続く別の語は数えない', () => {
    expect(missing('入口関数と新入口とサブローダーと adminCallback')).toEqual([]);
  });
  it('一般の動詞としても使う「表示」は、「非表示」を使う文書だけで求める', () => {
    expect(missing('結果を表示する')).toEqual([]);
    expect(missing('豆を非表示にする')).toHaveLength(1);
  });
});

describe('シナリオ: 節の見出しの文字で引くと、節の番号を付け直しても参照がずれない', () => {
  const design = (h: string) => `# 設計\n\n## 2. 構成\n\n${h}\n\n本文\n\n### 2.20 別の節（補足）\n`;
  const issue = (body: string, heading: string): V[] => {
    const root = make({ 'docs/to-be/design.md': design(heading) });
    return only(checkIssueTexts({ number: 1, body, comments: [] }, root, []) as V[], 'broken-ref');
  };
  const BODY = '# 題名\n\n設計書 §2.14「初期設定」を読む\n';
  it('番号と見出しの文字が合えば違反にしない', () => {
    expect(issue(BODY, '### 2.14 初期設定')).toEqual([]);
    expect(issue('`docs/to-be/design.md` §2.20「別の節」', '### 2.14 初期設定')).toEqual([]);
  });
  it('見出しの文字が変わると、行と両方の見出しの文字が出る', () => {
    const vs = issue(BODY, '### 2.14 準備');
    expect(vs).toHaveLength(1);
    expect(vs[0]!.line).toBe(3);
    expect(vs[0]!.message).toContain('初期設定');
    expect(vs[0]!.message).toContain('準備');
  });
  it('見出しが別の番号に移り、元の番号が別の節になると違反になる', () => {
    expect(issue(BODY, '### 2.14 更新\n\n### 2.15 初期設定')).toHaveLength(1);
  });
  it('番号の節がないときは、見出しがないことだけを出す', () => {
    const vs = issue(BODY, '### 2.15 初期設定');
    expect(vs.map((v) => v.message)).toEqual([expect.stringContaining('§2.14 の見出しがない')]);
  });
  it('「、」で続く § と、文書自身の § でも照らす', () => {
    const resolveDoc = () => design('### 2.14 初期設定');
    const link = (text: string, self: string | null = null) =>
      checkLinks(text, { resolve: resolveDoc, self }) as V[];
    expect(link('設計書 §2.14「初期設定」、§2.20「別の節」')).toEqual([]);
    expect(link('設計書 §2.14「初期設定」、§2.20「違う」')).toHaveLength(1);
    expect(link('設計書 §2、§2.14「違う」')).toHaveLength(1);
    expect(link('§1「自分」', '## 1. 自分\n')).toEqual([]);
    expect(link('§1「違う」', '## 1. 自分\n')).toHaveLength(1);
  });
});

describe('シナリオ: 見出しの文字のない参照は、これまでどおりに通る', () => {
  it('番号だけの参照と、「の「…」」で節の中の文を引く参照', () => {
    const root = make({ 'docs/to-be/design.md': '## 2. 構成\n### 2.14 初期設定\n本文\n' });
    const body = '設計書 §2.14 を読む。設計書 §2.14 の「検証の内容」と、§2 を読む\n';
    expect(checkIssueTexts({ number: 1, body, comments: [] }, root, [])).toEqual([]);
  });
});

const spikes = parseSpikes('## T1-7 API\n### P5 端末\n## T1-2 コピー\n### 1. 複製\n');
const cite = (text: string): V[] => checkCitations(text, { spikes, sourceIds: new Set() }) as V[];

describe('シナリオ: 検証の項目の記号なしで引いた根拠は、違反になる', () => {
  it.each([
    '端末に残る（検証済み。T1-7）',
    '端末に残ることは検証済み（T1-7）',
    '端末に残ることは検証済み（T1-7 の P5、T1-2（コピー））',
    '| 端末に残る | 検証済み。T1-7 |',
  ])('%s', (text) => {
    const vs = cite(`前の行\n${text}`);
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ line: 2, rule: 'spike-item-missing' });
    expect(vs[0]!.message).toMatch(/T1-[27]/);
  });
});

describe('シナリオ: 項目つきで引いた根拠は、違反にならない', () => {
  it.each([
    '端末に残る（検証済み。T1-7 の P5）',
    '端末に残ることは検証済み（T1-2（コピー）の 1、T1-7 の P5）',
  ])('%s', (text) => {
    expect(cite(text)).toEqual([]);
  });
  it('検証そのものを説明する文と、「検証済み」の根拠でない位置の名前は対象にしない', () => {
    expect(cite('T1-7（API を呼ぶ技術検証）で確認した')).toEqual([]);
    expect(cite('検証済み。T1-7（API を呼ぶ技術検証）で確認した')).toEqual([]);
    expect(cite('検証済み（T1-7 の P5）。ほかの経路は未確認（T1-2）')).toEqual([]);
  });
  it('インラインのコードで囲んだ例は対象にしない', () => {
    expect(cite('`検証済み（T1-7）` の形を直す')).toEqual([]);
  });
});

describe('「。」「、」の直後の半角の空白', () => {
  const space = (text: string) => only(checkText(text) as V[], 'space-after-punctuation');
  it('文の途中の空白は、行を出して違反にする', () => {
    expect(space('前の行\n書く。 次を書く').map((v) => v.line)).toEqual([2]);
    expect(space('豆、 量')).toHaveLength(1);
    expect(space('書く。 `code` を書く')).toHaveLength(1);
  });
  it('表のセルの終わり、行の終わり、コードの前後は違反にしない', () => {
    expect(space('| 書く。 | 次 |\n書く。  \n書く、`a` を。`。 x`\n```\n書く。 次\n```')).toEqual(
      [],
    );
  });
});

describe('表の区切り行の位置', () => {
  const cells = (text: string) => checkTableCells(text) as V[];
  it('見出し行のすぐ後が区切り行でない表は、見出し行を出して違反にする', () => {
    const vs = cells('本文\n\n| 用語 | 意味 |\n| 入口 | 関数 |\n|---|---|\n| 語 | 文 |\n');
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ line: 3, rule: 'table-cells' });
  });
  it('崩れた表が2つあれば、それぞれの見出し行を1件ずつ出す', () => {
    const table = '| 用語 | 意味 |\n| 入口 | 関数 |\n| 語 | 文 |\n';
    expect(cells(`${table}\n${table}`).map((v) => v.line)).toEqual([1, 5]);
  });
  it('文書の最後の行が見出し行のときと、次の行が縦線で始まらないときも違反にする', () => {
    expect(cells('| 語 | 文 |').map((v) => v.line)).toEqual([1]);
    expect(cells('| 語 |\n---\n').map((v) => v.line)).toEqual([1]);
  });
  it('区切り行のない表も違反にし、正しい表とコードブロックの中は違反にしない', () => {
    expect(cells('| 語 | 文 |\n').map((v) => v.line)).toEqual([1]);
    expect(cells('| 用語 | 意味 |\n|---|:-:|\n| 語 | 文 |\n```\n| 語 |\n```\n')).toEqual([]);
  });
});

describe('決定の日付の違反の文言', () => {
  it('例に使う日付の書き方が分かる', () => {
    const vs = checkDecisionDates('2026-12-31 に決めた') as V[];
    expect(vs[0]!.message).toContain('例に使う日付はインラインのコードで囲む');
  });
});
