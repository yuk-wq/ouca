// #131
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error .mjs には型がない
import { checkRoot } from '../scripts/check-docs.mjs';
import {
  checkDeferredTargets,
  listDeferredProblems,
  // @ts-expect-error .mjs には型がない
} from '../scripts/check-deferred-plan.mjs';

type V = { line: number; rule: string; message: string; file?: string };
type Issue = { state: string; body: string };

const DESIGN = 'docs/to-be/design.md';
const targets = (text: string): V[] => checkDeferredTargets(text) as V[];
const list = (text: string, issues: Record<number, Issue>, file = DESIGN): Promise<V[]> =>
  listDeferredProblems([{ file, text }], async (n: number) => {
    const issue = issues[n];
    if (!issue) throw new Error(`#${n} は使わないはず`);
    return issue;
  });
const open = (body: string): Issue => ({ state: 'open', body });
const closed = (body: string): Issue => ({ state: 'closed', body });

describe('シナリオ: 決める先の Issue が閉じていると、一覧に出る', () => {
  const text = '## 4. 画面\n\n一覧を作るかは T7-3（アイコンセットの取り込み、#42）で決める\n';
  it('文書と行と Issue の番号が出る', async () => {
    const vs = await list(text, { 42: closed('設計書 §4') });
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ file: DESIGN, line: 3, rule: 'deferred-closed' });
    expect(vs[0]!.message).toContain('#42');
  });
  it('受け渡しの文書など、設計書と仕様のほかの文書でも出る', async () => {
    const vs = await list(text, { 42: closed('') }, 'docs/to-be/delivery-flow.md');
    expect(vs.map((v) => v.rule)).toEqual(['deferred-closed']);
  });
  it('設計書と仕様のほかの文書で、番号がなく調べられない送り先も出す', async () => {
    const vs = await list('T7-3 で決める。T7-3 で作る\n', {}, 'docs/to-be/delivery-flow.md');
    expect(vs.map((v) => v.rule)).toEqual(['deferred-target']);
  });
});

describe('シナリオ: 開いている Issue を指す「で決める」は出さない', () => {
  it('節を引いている開いた Issue なら何も出ない', async () => {
    expect(await list('## 4. 画面\nT4-1（#26）で決める\n', { 26: open('設計書 §4') })).toEqual([]);
  });
});

describe('シナリオ: 後に回した作業の送り先が1つに決まっていないと、違反になる', () => {
  it.each([
    'ビルドを失敗させる仕組みは、T6-1（#36）または別のタスクで作る',
    'T6-1（#36）か、T6-2（#37）で決める',
    'T6-1（リリースの仕組み、#36）、T6-2（#37）で対応する',
    '#36 と #37 のどちらかで直す',
    '別の Issue で対応する',
    '後のタスクで決め、書き足す',
    'T6-1（リリースの仕組み）で決める',
  ])('%s', (sentence) => {
    const vs = targets(`前の文。\n前の文。${sentence}。次の文`);
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ line: 2, rule: 'deferred-target' });
    expect(vs[0]!.message).toContain(`「${sentence}」`);
  });
  it('「後のタスクに渡すこと」の表の送り先は、分担を並べてよいが、番号は要る', () => {
    const table = (cell: string) =>
      `## 8. 後のタスクに渡すこと\n\n| 内容 | 決めるところ |\n|---|---|\n| 処理 | ${cell} |\n`;
    expect(targets(table('T4-4（#29）、T4-7（Issue #32）'))).toEqual([]);
    expect(targets(table('T4-4（#29）、T4-7（更新）')).map((v) => v.line)).toEqual([5]);
    expect(targets(table('持たないと決めた'))).toEqual([]);
  });
  it('済んだこと、ほかのタスクの説明、確認の送り先、コードの中の例は対象にしない', () => {
    const text = [
      'T4-9（復旧用のページ）で直した。T4-2 で作った',
      '設計書は、値を T3-5 で決めるとしている。関数は T3-1 で作ると決めた',
      'T4-1、T4-2 の上に作る。`T6-1 で決める`',
      'U-3 で確認する',
    ].join('\n');
    expect(targets(text)).toEqual([]);
  });
  it('npm run check:docs は、設計書と仕様だけを対象にする', () => {
    const root = mkdtempSync(join(tmpdir(), 'ouca-deferred-'));
    for (const name of ['design', 'spec/x', 'delivery-flow', 'work-plan']) {
      const path = join(root, `docs/to-be/${name}.md`);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, '別のタスクで作る\n');
    }
    const vs = (checkRoot(root, []) as V[]).filter((v) => v.rule === 'deferred-target');
    expect(vs.map((v) => v.file).sort()).toEqual([DESIGN, 'docs/to-be/spec/x.md']);
  });
});

describe('シナリオ: 送り先の Issue の本文に、後に回した作業が書かれていないと一覧に出る', () => {
  const text = '## 1. 入口\n\n### 1.3 ビルド\n\n仕組みは T6-1（リリースの仕組み、#36）で作る\n';
  const SPEC = 'docs/to-be/spec/client-entry.md';
  it('作業を書いた節を本文が引いていなければ、文書と行と Issue の番号が出る', async () => {
    const vs = await list(text, { 36: open('設計書 §1.3\n`client-entry.md` §1.4、§11') }, SPEC);
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ file: SPEC, line: 5, rule: 'deferred-not-in-issue' });
    expect(vs[0]!.message).toContain('#36');
    expect(vs[0]!.message).toContain('§1.3');
  });
  it.each(['設計書 §2.1〜§2.8', '設計書 §2.10〜§2.12', '設計書 §3.1〜§3.10'])(
    '本文が引く範囲「%s」の外の節なら出る',
    async (body) => {
      const vs = await list('### 2.9 文言\n#43 で決める\n', { 43: open(body) });
      expect(vs.map((v) => v.rule)).toEqual(['deferred-not-in-issue']);
    },
  );
  it('同じ節から同じ Issue へ送った作業は、行ごとに出る', async () => {
    const vs = await list(`${text}\n名前も #36 で決める\n`, { 36: open('') }, SPEC);
    expect(vs.map((v) => v.line)).toEqual([5, 7]);
  });
  it('「後のタスクに渡すこと」の表の送り先は、1つずつ調べる', async () => {
    const table =
      '## 8. 後のタスクに渡すこと\n\n| 内容 | 決めるところ |\n|---|---|\n| 処理 | T4-4（#29）、T4-7（#32） |\n';
    const vs = await list(table, { 29: open('設計書 §8'), 32: open('') });
    expect(vs.map((v) => v.message)).toEqual([expect.stringContaining('#32')]);
  });
  it('閉じた Issue は作業が済んでいるので、本文を調べない', async () => {
    expect(await list(text, { 36: closed('') }, SPEC)).toEqual([]);
  });
  it('設計書と仕様のほかの文書は対象にしない', async () => {
    expect(await list(text, { 36: open('') }, 'docs/to-be/delivery-flow.md')).toEqual([]);
  });
});

describe('シナリオ: 送り先が1つに決まっていて、その Issue の本文に作業が書かれていれば、何も出ない', () => {
  const text = '## 2. 表\n\n### 2.9 文言\n\n行の一覧は T7-4（文言の行の確定、#43）で決める\n';
  it.each([
    '`docs/to-be/design.md` §2.9',
    '設計書（`docs/to-be/design.md`）§1、§2.9',
    '- 設計書 §2',
    '設計書 §2.1〜§2.10',
  ])('本文が「%s」と引いている', async (body) => {
    expect(targets(text)).toEqual([]);
    expect(await list(text, { 43: open(body) })).toEqual([]);
  });
});
