import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error .mjs には型がない
import { checkRoot } from '../scripts/check-docs.mjs';
import {
  checkFakeBasis,
  checkU2Handoff,
  // @ts-expect-error .mjs には型がない
} from '../scripts/check-docs-refs.mjs';

type V = { line: number; rule: string; message: string };

const HEAD = '| テストダブル | 本物と同じにする点（根拠） | 違い得る点 |\n| --- | --- | --- |';
const table = (...rows: string[]) => [HEAD, ...rows].join('\n');

describe('テストダブルの表の根拠の列の「未確認」（checkFakeBasis）', () => {
  describe('シナリオ: テストダブルの表の根拠の列に「未確認」があると知らせる', () => {
    it('根拠の列のセルに「未確認」があれば、その記述の行を知らせ、違い得る点の列に移すよう促す', () => {
      const text = ['# 見出し', '', table('| `A` | 動く（未確認） | 差 |')].join('\n');
      const v: V[] = checkFakeBasis(text);
      expect(v).toHaveLength(1);
      expect(v[0]?.line).toBe(5);
      expect(v[0]?.message).toContain('違い得る点');
    });

    it('複数の記述のうち、根拠の列に「未確認」がある記述の行だけを知らせる', () => {
      const text = table('| `A` | 資料 x | 差 |', '| `B` | 未確認 | 差 |', '| `C` | 資料 y | 差 |');
      expect(checkFakeBasis(text).map((v: V) => v.line)).toEqual([4]);
    });

    it('セルの中の \\| で列がずれない（\\| の後ろの根拠の列を正しく読む）', () => {
      const text = table('| `A\\|B` | 未確認 | 差 |');
      expect(checkFakeBasis(text)).toHaveLength(1);
    });

    it('セルの中の \\| で列がずれない（違い得る点の列の「未確認」を根拠の列と読まない）', () => {
      const text = table('| `A\\|B` | 資料 x | 未確認 |');
      expect(checkFakeBasis(text)).toEqual([]);
    });
  });

  describe('シナリオ: 「違い得る点」の列の「未確認」は知らせない', () => {
    it('違い得る点の列にだけ「未確認」があれば知らせない', () => {
      expect(checkFakeBasis(table('| `A` | 資料 x | 動き（未確認） |'))).toEqual([]);
    });
  });

  describe('対象の表の決め方', () => {
    it('区切りの記述（| --- |）のない表は、テストダブルの表として扱わない', () => {
      const text = [
        '| テストダブル | 本物と同じにする点（根拠） | 違い得る点 |',
        '| `A` | 未確認 | 差 |',
      ].join('\n');
      expect(checkFakeBasis(text)).toEqual([]);
    });

    it('コードブロックの中の表は見ない', () => {
      const text = ['```', table('| `A` | 未確認 | 差 |'), '```'].join('\n');
      expect(checkFakeBasis(text)).toEqual([]);
    });

    it('見出しに「本物と同じにする点（根拠）」のない表は見ない', () => {
      const text = '| 名前 | 理由 | 差 |\n| --- | --- | --- |\n| `A` | 未確認 | 差 |';
      expect(checkFakeBasis(text)).toEqual([]);
    });

    it('表が終わった後の次の表（見出しが違う）は見ない', () => {
      const text = [
        table('| `A` | 資料 x | 差 |'),
        '',
        '| 名前 | 理由 |\n| --- | --- |\n| `B` | 未確認 |',
      ].join('\n');
      expect(checkFakeBasis(text)).toEqual([]);
    });
  });

  describe('今の文書', () => {
    it('loader.md のテストダブルの表は違反なし', () => {
      const text = readFileSync(resolve(__dirname, '../docs/to-be/spec/loader.md'), 'utf8');
      expect(checkFakeBasis(text)).toEqual([]);
    });
  });
});

const prBody = (unconfirmed: string, closes = 'Closes #29') =>
  [
    closes,
    '',
    '## なぜこの変更が必要か',
    '',
    '理由',
    '',
    '## テストは十分か',
    '',
    '- 確認していないことと、その理由',
    ...unconfirmed.split('\n').map((l) => `  ${l}`),
    '',
    '## レビュー',
    '',
    '- U-9（#999）の話',
  ].join('\n');

const U2_PR = prBody('- U-2（#71）で開発者が確認する');
const issue71 = (items: string, section = '受け入れ基準') =>
  [
    '## 目的',
    '',
    '目的',
    '',
    `## ${section}`,
    '',
    ...items.split('\n'),
    '',
    '## 前提条件一覧',
    '',
  ].join('\n');

const run = async (pr: string, bodies: Record<number, string>) => {
  const fetchBody = vi.fn(async (n: number) => {
    if (!(n in bodies)) throw new Error(`no body ${n}`);
    return bodies[n];
  });
  const v: V[] = await checkU2Handoff(pr, fetchBody);
  return { v, fetchBody };
};

describe('U-2 へ送った確認の書き漏れ（checkU2Handoff）', () => {
  describe('シナリオ: U-2 へ送った確認が #71 にないと知らせる', () => {
    it('#71 の受け入れ基準に #29 から送られた確認の項目がなければ知らせる', async () => {
      const { v } = await run(U2_PR, {
        71: issue71('- [ ] T4-3（#28）から送られた確認を行っている'),
      });
      expect(v).toHaveLength(1);
      expect(v[0]?.message).toContain('#71');
      expect(v[0]?.message).toContain('#29');
      // 報告の位置は、PR の本文の「確認していないこと」の項目の行
      expect(v[0]?.line).toBe(U2_PR.split('\n').indexOf('- 確認していないことと、その理由') + 1);
    });

    it('「## 受け入れ基準」の外（「## 補足」など）にだけ項目があるときは知らせる', async () => {
      const body = [
        issue71('- [ ] ほかの項目'),
        '## 補足',
        '',
        '- [ ] T4-4（#29）から送られた確認を行っている',
      ].join('\n');
      const { v } = await run(U2_PR, { 71: body });
      expect(v).toHaveLength(1);
    });

    it('#29 に対して #290 の項目を数えない', async () => {
      const { v } = await run(U2_PR, {
        71: issue71('- [ ] T9-9（#290）から送られた確認を行っている'),
      });
      expect(v).toHaveLength(1);
    });

    it('「から送られた確認」のない項目でも、#29 があれば書かれているとみなして知らせない', async () => {
      const { v } = await run(U2_PR, { 71: issue71('- [ ] #29 の確認') });
      expect(v).toEqual([]);
    });

    it('違反の文は、#71 の受け入れ基準に項目を足して CI をやり直すよう促す', async () => {
      const { v } = await run(U2_PR, { 71: issue71('- [ ] 別の項目') });
      expect(v[0]?.rule).toBe('u2-handoff-missing');
      expect(v[0]?.message).toContain('#71 の受け入れ基準');
      expect(v[0]?.message).toContain('#29');
      expect(v[0]?.message).toContain('CI');
    });

    it('Closes が複数のとき、閉じる Issue ごとに調べ、ない Issue だけを知らせる', async () => {
      const pr = prBody('- U-2（#71）で確認する', 'Closes #3, closes #4');
      const { v } = await run(pr, {
        71: issue71('- [ ] T4-2（#3）から送られた確認を行っている'),
      });
      expect(v).toHaveLength(1);
      expect(v[0]?.message).toContain('#4');
    });

    it('取得に失敗したら、その誤りがそのまま投げられる', async () => {
      await expect(run(U2_PR, {})).rejects.toThrow('no body 71');
    });
  });

  describe('シナリオ: U-2 へ送った確認が #71 にあれば知らせない', () => {
    it('#71 の受け入れ基準に #29 から送られた確認の項目があれば知らせない', async () => {
      const { v, fetchBody } = await run(U2_PR, {
        71: issue71('- [ ] T4-4（#29）から送られた確認を行っている'),
      });
      expect(v).toEqual([]);
      expect(fetchBody).toHaveBeenCalledWith(71);
    });

    it('Closes が複数で、どちらの項目もあれば知らせない', async () => {
      const pr = prBody('- U-2（#71）で確認する', 'Closes #3, closes #4');
      const { v } = await run(pr, {
        71: issue71(
          '- [ ] T4-2（#3）から送られた確認を行っている\n- [ ] T4-3（#4）から送られた確認を行っている',
        ),
      });
      expect(v).toEqual([]);
    });
  });

  describe('取得を使わない場合と、番号の書き方', () => {
    it('範囲に U-<数> がなければ、取得の関数を呼ばない', async () => {
      const { v, fetchBody } = await run(prBody('- 確認していないことはない'), {});
      expect(v).toEqual([]);
      expect(fetchBody).not.toHaveBeenCalled();
    });

    it('「確認していないこと」の範囲の外（次の ## の後）の U-<数> は見ない', async () => {
      const { v, fetchBody } = await run(prBody('- なし'), {});
      expect(v).toEqual([]);
      expect(fetchBody).not.toHaveBeenCalled();
    });

    it('U-2 に Issue の番号が付いていなければ、番号を書くよう促し、取得しない', async () => {
      const { v, fetchBody } = await run(prBody('- U-2 で確認する'), {});
      expect(v).toHaveLength(1);
      expect(v[0]?.message).toContain('U-2 の Issue の番号を、U-2（#番号）の形で書く');
      expect(fetchBody).not.toHaveBeenCalled();
    });

    it('閉じる Issue に実機確認の Issue が含まれるとき（U-2 の PR）は、その Issue を調べない', async () => {
      const pr = prBody('- U-2（#71）の残りを確認する', 'Closes #71');
      const { v, fetchBody } = await run(pr, {});
      expect(v).toEqual([]);
      expect(fetchBody).not.toHaveBeenCalled();
    });

    it('Closes がなければ、調べる Issue がないので知らせない', async () => {
      const pr = prBody('- U-2（#71）で確認する', 'なし');
      const { v } = await run(pr, { 71: issue71('') });
      expect(v).toEqual([]);
    });
  });

  describe('番号の書き漏れの範囲', () => {
    it('範囲のどこかに U-2（#71）があれば、同じ範囲の番号なしの U-2 を知らせない', async () => {
      const pr = prBody('- U-2（#71）で確認する\n  - 次の項目は U-2 で確認する');
      const { v } = await run(pr, { 71: issue71('- [ ] T4-4（#29）から送られた確認を行っている') });
      expect(v).toEqual([]);
    });

    it('範囲のどこにも U-2（#M）がない U-2 は、番号の書き漏れとして知らせる', async () => {
      const pr = prBody('- U-2 で確認する\n- 別の項目も U-2 で確認する');
      const { v } = await run(pr, {});
      expect(v.map((x) => x.rule)).toContain('u2-issue-number');
    });
  });

  describe('範囲の始まりと閉じる Issue の読み取り', () => {
    it('文の途中にある「確認していないこと」は範囲の始まりにしない', async () => {
      const pr = [
        'Closes #29',
        '',
        '## 使う人から見て変わること',
        '',
        '- 「確認していないこと」で U-2（#71）などの項目を照らす',
      ].join('\n');
      const { v, fetchBody } = await run(pr, {});
      expect(v).toEqual([]);
      expect(fetchBody).not.toHaveBeenCalled();
    });

    it('インラインのコードとコードブロックの中の Closes は、閉じる Issue にしない', async () => {
      const pr = [
        'Closes #29',
        '',
        '## テストは十分か',
        '',
        '- 手で確認したこと',
        '  - `Closes #30` を書いた本文で確かめた',
        '```',
        'Closes #31',
        '```',
        '- 確認していないことと、その理由',
        '  - U-2（#71）で確認する',
      ].join('\n');
      const { v } = await run(pr, {
        71: issue71('- [ ] T4-4（#29）から送られた確認を行っている'),
      });
      expect(v).toEqual([]);
    });
  });

  describe('閉じる Issue の読み取り（check:trace と同じ）', () => {
    const body71 = { 71: issue71('- [ ] T4-4（#29）から送られた確認を行っている') };
    it('PR テンプレートの注釈の中の Closes #3、#4 は閉じる Issue にしない', async () => {
      const pr = [
        'Closes #29',
        '<!-- 複数の Issue を閉じるときは「Closes #3, closes #4」のように1つずつ書く -->',
        '',
        prBody('- U-2（#71）で確認する').split('\n').slice(2).join('\n'),
      ].join('\n');
      const { v } = await run(pr, body71);
      expect(v).toEqual([]);
    });

    it('Fixes #29 を閉じる Issue として扱う', async () => {
      const { v } = await run(prBody('- U-2（#71）で確認する', 'Fixes #30'), body71);
      expect(v.map((x) => x.message).join()).toContain('#30');
    });
  });

  describe('範囲の始まりの書き方', () => {
    const base = (start: string) =>
      [
        'Closes #29',
        '',
        '## テストは十分か',
        '',
        start,
        '  - U-2 で確認する',
        '',
        '## レビュー',
      ].join('\n');
    for (const [name, start] of [
      ['見出し', '### 確認していないこと'],
      ['太字', '**確認していないこと**'],
      ['番号付きの箇条書き', '1. 確認していないこと'],
      ['チェックボックス', '- [ ] 確認していないこと'],
    ] as const) {
      it(`${name}で始まる範囲の書き漏れを知らせる`, async () => {
        const { v } = await run(base(start), {});
        expect(v.map((x) => x.rule)).toEqual(['u2-issue-number']);
      });
    }

    it('見出しで始まる範囲は、同じ階層の見出しで終わる', async () => {
      const pr = [
        'Closes #29',
        '',
        '### 確認していないこと',
        '- なし',
        '### 別の節',
        '- U-2 の話',
      ].join('\n');
      const { v } = await run(pr, {});
      expect(v).toEqual([]);
    });
  });

  describe('U の番号と Issue の番号の書き方', () => {
    for (const written of [
      'U-2（#71）',
      'U-2 (#71)',
      'U-2(#71)',
      'U-2、#71',
      'U‐2（#71）',
      'U−2（#71）',
      'U－2（#71）',
    ]) {
      it(`「${written}」を番号付きとして扱い、#71 を調べる`, async () => {
        const { v, fetchBody } = await run(prBody(`- ${written}で確認する`), {
          71: issue71('- [ ] T4-4（#29）から送られた確認を行っている'),
        });
        expect(v).toEqual([]);
        expect(fetchBody).toHaveBeenCalledWith(71);
      });
    }
  });

  describe('違反の行番号', () => {
    it('番号の書き漏れは、U-2 がある PR の本文の中の行番号を返す', async () => {
      const pr = prBody('- 先の項目\n- U-2 で確認する');
      const lineNo = pr.split('\n').findIndex((l) => l.includes('U-2 で確認')) + 1;
      const { v } = await run(pr, {});
      expect(v[0]?.line).toBe(lineNo);
    });
  });

  describe('実データ', () => {
    it('PR #156 の本文は、#71 の本文に対して違反なし', async () => {
      const dir = resolve(__dirname, 'fixtures');
      const pr = readFileSync(resolve(dir, 'pr-156-body.md'), 'utf8');
      const i71 = readFileSync(resolve(dir, 'issue-71-body.md'), 'utf8');
      const { v, fetchBody } = await run(pr, { 71: i71 });
      expect(v).toEqual([]);
      expect(fetchBody).toHaveBeenCalledWith(71);
    });
  });
});

describe('checkRoot への組み込み（規則 A）', () => {
  it('根拠の列に「未確認」があるテストダブルの表を含む文書は、パスと行番号つきで違反になる', () => {
    const root = mkdtempSync(join(tmpdir(), 'check-fake-'));
    mkdirSync(join(root, 'docs/to-be/spec'), { recursive: true });
    writeFileSync(
      join(root, 'docs/to-be/sources.md'),
      '## 一覧\n\n| ID | 資料と節 | URL | 取得日 | 原文 | 主張 |\n| --- | --- | --- | --- | --- | --- |\n',
    );
    writeFileSync(
      join(root, 'docs/to-be/spec/loader.md'),
      ['# 仕様', '', HEAD, '| `A` | 動く（未確認） | 差 |', ''].join('\n'),
    );
    const v = checkRoot(root, []);
    expect(
      v
        .filter((x: { rule: string }) => x.rule === 'fake-basis-unconfirmed')
        .map((x: { file: string; line: number }) => [x.file, x.line]),
    ).toEqual([['docs/to-be/spec/loader.md', 5]]);
  });
});
