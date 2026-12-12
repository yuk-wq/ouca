import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error .mjs には型がない
import { checkRoot } from '../scripts/check-docs.mjs';
import {
  checkTermCopies,
  checkTermDuplicates,
  // @ts-expect-error .mjs には型がない
} from '../scripts/check-docs-refs.mjs';
import rules from '../scripts/doc-rules.json';

type V = { line: number; rule: string; message: string; file?: string };

const glossary = [
  '# 用語集',
  '',
  '## 1. 書き分けの決まり',
  '',
  '| 言葉 | 使う意味 | ほかの意味のときの書き方 |',
  '|---|---|---|',
  '| メニュー | 豆のメニュー（お客さんが見るもの） | 別の書き方 |',
  '',
  '| 使わない語 | 置き換え |',
  '|---|---|',
  '| 逃げ道 | 復旧手段 |',
  '',
  '## 2. コードの置き方',
  '',
  '| 用語 | 意味 |',
  '|---|---|',
  '| ローダー | スプレッドシートに紐づくスクリプト |',
  '',
].join('\n');

const doc = (rows: string[], head = '## 用語', header = '| 用語 | 意味 |') =>
  ['# 設計書', '', head, '', header, '|---|---|', ...rows, '', '## 1. 本文', ''].join('\n');

const copies = (text: string, g = glossary): V[] => checkTermCopies(text, g);

describe('シナリオ: 用語の表の文が用語集と違うと、文書の確認で違反になる', () => {
  it('同じ文なら違反にならない', () => {
    expect(copies(doc(['| ローダー | スプレッドシートに紐づくスクリプト |']))).toEqual([]);
  });
  it('違う文の行は、行番号と語を出す', () => {
    const vs = copies(doc(['| ローダー | 別の説明 |']));
    expect(vs).toHaveLength(1);
    expect(vs[0]!.rule).toBe('term-copy');
    expect(vs[0]!.line).toBe(7);
    expect(vs[0]!.message).toContain('ローダー');
  });
  it('意味の前後の空白は無視する', () => {
    expect(copies(doc(['|  ローダー  |   スプレッドシートに紐づくスクリプト   |']))).toEqual([]);
  });
  it('末尾の一部が欠けた文は違反になる', () => {
    expect(copies(doc(['| ローダー | スプレッドシートに紐づく |'])).map((v) => v.rule)).toEqual([
      'term-copy',
    ]);
  });
  it('文書側の表が3列以上でも、2列目だけを比べる', () => {
    const text = doc(['| ローダー | スプレッドシートに紐づくスクリプト | 備考 |']);
    expect(copies(text)).toEqual([]);
  });
});

describe('シナリオ: 用語集にない語を用語の表に書くと、違反になる', () => {
  it('用語集にない語の行は、行番号と語を出す', () => {
    const vs = copies(doc(['| ぬけた語 | 説明 |']));
    expect(vs).toHaveLength(1);
    expect(vs[0]!.rule).toBe('term-copy');
    expect(vs[0]!.line).toBe(7);
    expect(vs[0]!.message).toContain('ぬけた語');
  });
  it('使わない語の表の語は、定義でないので用語集にない語として扱う', () => {
    const vs = copies(doc(['| 逃げ道 | 復旧手段 |']));
    expect(vs.map((v) => v.rule)).toEqual(['term-copy']);
  });
});

describe('シナリオ: 書き分けの表の語は、使う意味の列と比べる', () => {
  it('使う意味の列と同じ文なら違反にならない', () => {
    expect(copies(doc(['| メニュー | 豆のメニュー（お客さんが見るもの） |']))).toEqual([]);
  });
  it('ほかの意味のときの書き方の列の文は、違反になる', () => {
    expect(copies(doc(['| メニュー | 別の書き方 |'])).map((v) => v.rule)).toEqual(['term-copy']);
  });
});

describe('用語の表の対象の範囲', () => {
  it('表のない文書は違反にならない', () => {
    expect(copies('# 設計書\n\n## 用語\n\n説明の元は用語集。\n')).toEqual([]);
    expect(copies('')).toEqual([]);
  });
  it('「## 用語」の節の外の表は対象にしない', () => {
    expect(copies(doc(['| ぬけた語 | 説明 |'], '## 1. 別の節'))).toEqual([]);
  });
  it('「## 用語」の節にあっても、見出し行の1列目が「用語」でない表は対象にしない', () => {
    expect(copies(doc(['| ぬけた語 | 説明 |'], '## 用語', '| 名前 | 意味 |'))).toEqual([]);
  });
  it('コードブロックの中の表は対象にしない', () => {
    const text = [
      '## 用語',
      '',
      '```',
      '| 用語 | 意味 |',
      '|---|---|',
      '| ぬけた語 | 説明 |',
      '```',
      '',
    ].join('\n');
    expect(copies(text)).toEqual([]);
  });
});

describe('シナリオ: 用語集の中で同じ語を2行で定義すると、違反になる', () => {
  const dup = [
    '## 1. 書き分けの決まり',
    '',
    '| 言葉 | 使う意味 | ほかの意味のときの書き方 |',
    '|---|---|---|',
    '| 項目 | 一つ目の説明 | x |',
    '',
    '## 2. 別の節',
    '',
    '| 用語 | 意味 |',
    '|---|---|',
    '| 項目 | 二つ目の説明 |',
    '',
  ].join('\n');
  it('語と2つの行番号を出す', () => {
    const vs = checkTermDuplicates(dup) as V[];
    expect(vs).toHaveLength(1);
    expect(vs[0]!.rule).toBe('term-duplicate');
    expect(vs[0]!.message).toContain('項目');
    expect(vs[0]!.message).toContain('5');
    expect(vs[0]!.message).toContain('11');
  });
  it('重複のない用語集は違反にならない', () => {
    expect(checkTermDuplicates(glossary)).toEqual([]);
  });
  it('使わない語の表の語は、定義の重複に数えない', () => {
    const g = glossary + '\n| 使わない語 | 置き換え |\n|---|---|\n| ローダー | 別の語 |\n';
    expect(checkTermDuplicates(g)).toEqual([]);
  });
  it('コードブロックの中の表は、定義にも重複にも数えない', () => {
    const g = [
      glossary,
      '```',
      '| 用語 | 意味 |',
      '|---|---|',
      '| ローダー | コードブロックの中の説明 |',
      '| 書き写しの語 | 説明 |',
      '```',
      '',
    ].join('\n');
    expect(checkTermDuplicates(g)).toEqual([]);
    expect(copies(doc(['| ローダー | スプレッドシートに紐づくスクリプト |']), g)).toEqual([]);
    expect(copies(doc(['| 書き写しの語 | 説明 |']), g).map((v) => v.rule)).toEqual(['term-copy']);
  });
});

describe('npm run check:docs での対象の文書', () => {
  const sources =
    '## 一覧\n\n| ID | 資料と節 | URL | 取得日 | 原文 | 主張 |\n| --- | --- | --- | --- | --- | --- |\n';
  const make = (files: Record<string, string>): string => {
    const root = mkdtempSync(join(tmpdir(), 'ouca-terms-'));
    const all: Record<string, string> = {
      'docs/to-be/sources.md': sources,
      'docs/to-be/glossary.md': glossary,
      ...files,
    };
    for (const [p, t] of Object.entries(all)) {
      mkdirSync(dirname(join(root, p)), { recursive: true });
      writeFileSync(join(root, p), t);
    }
    return root;
  };
  const bad = doc(['| ローダー | 別の説明 |']);
  const termVs = (root: string): V[] =>
    (checkRoot(root, rules) as V[]).filter(
      (v) => v.rule === 'term-copy' || v.rule === 'term-duplicate',
    );

  it('シナリオ: 検証の記録は用語の表の点検から外す', () => {
    const root = make({ 'docs/to-be/spikes.md': bad });
    expect(termVs(root)).toEqual([]);
  });
  it('design.md、delivery-flow.md、work-plan.md、admin-requirements.md、spec/ の下は対象にする', () => {
    const names = [
      'design.md',
      'delivery-flow.md',
      'work-plan.md',
      'admin-requirements.md',
      'spec/x.md',
    ];
    const root = make({
      'docs/to-be/spikes.md': '',
      ...Object.fromEntries(names.map((n) => [`docs/to-be/${n}`, bad])),
    });
    const vs = termVs(root);
    expect(vs.map((v) => v.file).sort()).toEqual(names.map((n) => `docs/to-be/${n}`).sort());
    expect(vs.every((v) => v.rule === 'term-copy' && v.line === 7)).toBe(true);
  });
  it('用語集の重複は、用語集の行として違反になる', () => {
    const root = make({
      'docs/to-be/spikes.md': '',
      'docs/to-be/glossary.md': glossary.replace(
        '| ローダー | スプレッドシートに紐づくスクリプト |',
        '$&\n| ローダー | もう一つの説明 |',
      ),
    });
    const vs = termVs(root);
    expect(vs.map((v) => [v.file, v.rule])).toEqual([['docs/to-be/glossary.md', 'term-duplicate']]);
  });
});

describe('シナリオ: 今の文書の用語の表は、すべて用語集と同じ文である', () => {
  it('本物のリポジトリの文書で、term-copy と term-duplicate の違反が出ない', () => {
    const root = join(__dirname, '..');
    const vs = (checkRoot(root, rules) as V[]).filter(
      (v) => v.rule === 'term-copy' || v.rule === 'term-duplicate',
    );
    expect(vs.map((v) => `${v.file}:${v.line} ${v.message}`)).toEqual([]);
  });
});
