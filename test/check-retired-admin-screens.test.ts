// #274
// 旧い画面の名前（店舗設定、受付状況、注文アプリの表示設定）が文書に戻ったときに、点検が知らせることのテスト。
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
const OLD_NAMES = ['店舗設定', '受付状況', '注文アプリの表示設定'];

function run(files: Record<string, string>): V[] {
  const root = mkdtempSync(join(tmpdir(), 'ouca-admin-screens-'));
  mkdirSync(join(root, 'docs/to-be'), { recursive: true });
  writeFileSync(join(root, 'docs/to-be/sources.md'), EMPTY_SOURCES);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return (checkRoot(root, rules, retired) as V[]).filter((v) => v.rule === 'retired');
}

describe('シナリオ: 旧い画面の名前が文書に戻ると、点検で知らせる', () => {
  it.each(OLD_NAMES)(
    'シナリオ: 旧い画面の名前が文書に戻ると、点検で知らせる（文書の「%s」は違反）',
    (name) => {
      const v = run({ 'docs/to-be/spec/admin-api.md': `${name}の画面で直す\n` });
      expect(v).toHaveLength(1);
      expect(v[0]!.message).toContain('使わなくなった言い回し');
      expect(v[0]!.message).toContain('#271');
    },
  );

  it('今の呼び方は知らせない', () => {
    const text = '注文・アプリの設定、受付の停止・再開、表示設定の画面で直す\n';
    expect(run({ 'docs/to-be/spec/admin-api.md': text })).toEqual([]);
  });

  it('旧い名前を本文に書く Issue（#258、#271、#274）は許し、ほかの Issue では知らせる', () => {
    const at = (issue: number) =>
      (
        checkStdin(`${OLD_NAMES.join('、')}\n`, REAL_ROOT, rules, undefined, {
          retired,
          origin: { issue },
        }) as V[]
      ).filter((v) => v.rule === 'retired');
    for (const issue of [258, 271, 274]) expect(at(issue)).toEqual([]);
    expect(at(62)).toHaveLength(3);
  });
});
