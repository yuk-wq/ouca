// Issue #177（用語「偽物」を「テストダブル」に置き換える）のテスト。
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
  const root = mkdtempSync(join(tmpdir(), 'ouca-test-double-'));
  mkdirSync(join(root, 'docs/to-be'), { recursive: true });
  writeFileSync(join(root, 'docs/to-be/sources.md'), EMPTY_SOURCES);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return (checkRoot(root, rules, retired) as V[]).filter((v) => v.rule === 'retired');
}

describe('シナリオ: 使わなくなった用語を点検が知らせる', () => {
  it('許す場所の外の文書に「偽物」があると、使わなくなった言い回しとして知らせる', () => {
    const v = run({ 'docs/to-be/spec/data-model.md': 'GAS の偽物を置く\n' });
    expect(v).toHaveLength(1);
    expect(v[0]!.message).toContain('#177');
  });
  it('「テストダブル」は知らせない', () => {
    expect(run({ 'docs/to-be/spec/data-model.md': 'GAS のテストダブルを置く\n' })).toEqual([]);
  });
  it('T4-7（#32）が変えていた文書も許さず、知らせる', () => {
    for (const path of [
      'docs/to-be/spec/loader.md',
      'docs/to-be/spec/admin-api.md',
      'docs/to-be/delivery-flow.md',
      'docs/to-be/spec/sheets.md',
      'docs/to-be/spec/validation.md',
      'docs/to-be/design.md',
      'spikes/T4-7-lock/DESIGN.md',
    ]) {
      expect(run({ [path]: 'GAS の偽物を置く\n' })).toHaveLength(1);
    }
  });
  it('Issue の本文でも知らせ、#32 の本文も許さない。#177 の本文は許す', () => {
    const at = (issue: number) =>
      (
        checkStdin('GAS の偽物を置く\n', REAL_ROOT, rules, undefined, {
          retired,
          origin: { issue },
        }) as V[]
      ).filter((v) => v.rule === 'retired');
    expect(at(71)).toHaveLength(1);
    expect(at(32)).toHaveLength(1);
    expect(at(177)).toEqual([]);
  });
});
