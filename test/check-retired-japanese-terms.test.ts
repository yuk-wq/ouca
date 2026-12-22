// Issue #181（独自和語や対象が抜けた表現を一般の表現に整える）のテスト。
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error .mjs には型がない
import { checkRoot, checkStdin } from '../scripts/check-docs.mjs';
import rules from '../scripts/doc-rules.json';

type V = { file: string; line: number; rule: string; message: string };

const REAL_ROOT = resolve(import.meta.dirname, '..');
const retired = JSON.parse(readFileSync(join(REAL_ROOT, 'scripts/retired-phrases.json'), 'utf8'));
const EMPTY_SOURCES =
  '## 一覧\n\n| ID | 資料と節 | URL | 取得日 | 原文 | 主張 |\n| --- | --- | --- | --- | --- | --- |\n';

function run(files: Record<string, string>): V[] {
  const root = mkdtempSync(join(tmpdir(), 'ouca-retired-jp-'));
  mkdirSync(join(root, 'docs/to-be'), { recursive: true });
  writeFileSync(join(root, 'docs/to-be/sources.md'), EMPTY_SOURCES);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return (checkRoot(root, rules, retired) as V[]).filter((v) => v.rule === 'retired');
}

describe('使わなくなった独自和語（#181）の点検', () => {
  it.each([
    '点検の道具を足す',
    '点検を育てる',
    '文書の地図を見る',
    '置いた前提を書く',
    '読み方が割れる',
    '開発の道具を入れる',
    'テストの道具で動かす',
    '隠すタブに保存する',
    '止まった所を返す',
    '固定の文を返す',
    '伏せ方を決める',
    '伏せ漏れを見つける',
    'Catalog への写し方',
  ])('許す場所の外の文書に「%s」があると、使わなくなった言い回しとして知らせる', (text) => {
    const v = run({ 'docs/to-be/spec/data-model.md': `${text}\n` });
    expect(v).toHaveLength(1);
    expect(v[0]!.message).toContain('#181');
  });

  it.each([
    'チェックツールを足す',
    '自動チェックを追加・改善する',
    'ドキュメント一覧を見る',
    '補完した前提を書く',
    '解釈が分かれる',
    '開発ツールを入れる',
    'テストツールで動かす',
    'スプレッドシートの非表示タブに保存する',
    '例外の発生箇所を返す',
    'ローダーの固定文言を返す',
    '固定の文字を付ける',
    '個人情報のマスク方法を決める',
    '個人情報のマスク漏れを見つける',
    'Catalog への変換方法',
  ])('置き換え後の表現「%s」は知らせない', (text) => {
    expect(run({ 'docs/to-be/spec/data-model.md': `${text}\n` })).toEqual([]);
  });

  it('design.md と spec/loader.md、#32 の Issue 本文は許さず、知らせる', () => {
    expect(run({ 'docs/to-be/design.md': '隠すタブ\n' })).toHaveLength(1);
    expect(run({ 'docs/to-be/spec/loader.md': '止まった所\n' })).toHaveLength(1);
    const at = (issue: number) =>
      (
        checkStdin('隠すタブに保存する\n', REAL_ROOT, rules, undefined, {
          retired,
          origin: { issue },
        }) as V[]
      ).filter((v) => v.rule === 'retired');
    expect(at(71)).toHaveLength(1);
    expect(at(32)).toHaveLength(1);
    expect(at(181)).toEqual([]);
  });

  it('spikes/ は、既存の検証の記録なので許す', () => {
    expect(run({ 'spikes/T4-7-lock/DESIGN.md': '止まった所\n' })).toEqual([]);
  });
});
