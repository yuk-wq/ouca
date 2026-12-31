// #245
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error .mjs には型がない
import { checkRoot, checkStdin } from '../scripts/check-docs.mjs';
// @ts-expect-error .mjs には型がない
import { checkRoleTerms } from '../scripts/check-docs-refs.mjs';

type V = { line: number; rule: string; message: string; file?: string };

const REAL_ROOT = resolve(import.meta.dirname, '..');
const retired = JSON.parse(readFileSync(join(REAL_ROOT, 'scripts/retired-phrases.json'), 'utf8'));
const real = (path: string) => readFileSync(join(REAL_ROOT, path), 'utf8');

const run = (files: Record<string, string>): V[] => {
  const root = mkdtempSync(join(tmpdir(), 'ouca-roles-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return checkRoot(root, [], retired) as V[];
};
const only = (vs: V[], rule: string) => vs.filter((v) => v.rule === rule);

describe('シナリオ: 旧い役割名「PM」を書き戻すと違反になる', () => {
  it.each(['CLAUDE.md', 'docs/to-be/rules/roles.md'])('%s の行と #242 が出る', (path) => {
    const vs = only(run({ [path]: '# Rules\n\n- **PM (Claude)**: Issue order.\n' }), 'retired');
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ file: path, line: 3 });
    expect(vs[0]!.message).toContain('#242');
  });
  it('日本語の文に続けて書いても違反になる', () => {
    expect(only(run({ 'CLAUDE.md': '判断はPMが行う\n' }), 'retired')).toHaveLength(1);
    expect(only(run({ 'CLAUDE.md': '役割名は「PM」とする\n' }), 'retired')).toHaveLength(1);
  });
  it('別の語の一部と、時刻の PM は違反にしない', () => {
    const text = 'RPM と PMO と npm と PM_ID。3 PM に始める。10:00PM に終える\n';
    expect(only(run({ 'CLAUDE.md': text }), 'retired')).toEqual([]);
  });
});

describe('シナリオ: 旧い役割名を残してよい場所では違反にしない', () => {
  const inIssue = (issue: number, comment: boolean) =>
    only(
      checkStdin('PM が決める\n', REAL_ROOT, [], '', { retired, origin: { issue, comment } }),
      'retired',
    );
  it('docs/as-is/ と _work/ の文書', () => {
    const vs = run({ 'docs/as-is/a.md': 'PM が決める\n', '_work/b.md': 'PM が決める\n' });
    expect(only(vs, 'retired')).toEqual([]);
  });
  it('#242 より前からある Issue のコメントと、役割名を説明する #242 と #245', () => {
    expect(inIssue(241, true)).toEqual([]);
    for (const n of [242, 245]) {
      expect(inIssue(n, false), `#${n}`).toEqual([]);
      expect(inIssue(n, true), `#${n} のコメント`).toEqual([]);
    }
  });
  it('#242 より前からある Issue の本文と、後の Issue のコメントは違反にする', () => {
    expect(inIssue(241, false)).toHaveLength(1);
    expect(inIssue(243, true)).toHaveLength(1);
  });
  it('旧い役割名を説明する「旧い役割名「PM」」の形は、PR の本文に書ける', () => {
    const text = 'シナリオ「旧い役割名「PM」を書き戻すと違反になる」\n';
    expect(only(checkStdin(text, REAL_ROOT, [], '', { retired }), 'retired')).toEqual([]);
  });
});

describe('シナリオ: 役割の正本の役割名が用語集にないと違反になる', () => {
  const roles = [
    '# Roles',
    '',
    '## 1. Roles & Authority',
    '- **Decider (開発者 / Developer)**: Asks.',
    '- **Judge (判定役 / Claude Main or Judge worker)**: Order.',
    '- **Reviewer (レビュワー)**: Merge judgment.',
    '',
    '**Who merges (対象外)**',
    '- `reviewer`: the Judge.',
    '',
    '## 2. Assignment',
    '- **Other (別の役)**: Not a role list.',
    '',
  ].join('\n');
  const glossary = (row: string) =>
    [
      '## 1. 書き分けの決まり',
      '',
      '| 言葉 | 使う意味 |',
      '|---|---|',
      '| オーナー、開発者 | 人の呼び方 |',
      '',
      '## 5. 進め方',
      '',
      '| 用語 | 意味 |',
      '|---|---|',
      `| ${row} | 開発の役割 |`,
      '',
    ].join('\n');

  it('役割名と roles.md の行が出る', () => {
    const vs = checkRoleTerms(roles, glossary('決裁、レビュワー')) as V[];
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ line: 5, rule: 'role-term' });
    expect(vs[0]!.message).toContain('判定役');
  });
  it('「、」で並べた見出し語を1語ずつ照らし、すべてあれば違反にしない', () => {
    expect(checkRoleTerms(roles, glossary('決裁、判定役、レビュワー'))).toEqual([]);
  });
  it('見出し語の一部だけが同じ語と、意味の列の語では足りない', () => {
    const vs = checkRoleTerms(roles, glossary('判定役の補助、レビュワー')) as V[];
    expect(vs.map((v) => v.line)).toEqual([5]);
  });
  it('本物の roles.md と用語集から判定役を消すと、npm run check:docs の違反になる', () => {
    const path = 'docs/to-be/rules/roles.md';
    const files = (glossaryText: string) => ({
      [path]: real(path),
      'docs/to-be/glossary.md': glossaryText,
    });
    const text = real('docs/to-be/glossary.md');
    expect(only(run(files(text)), 'role-term')).toEqual([]);
    const vs = only(run(files(text.replace('| 決裁、判定役、', '| 決裁、'))), 'role-term');
    expect(vs).toHaveLength(1);
    expect(vs[0]!.file).toBe(path);
    expect(vs[0]!.message).toContain('判定役');
  });
});
