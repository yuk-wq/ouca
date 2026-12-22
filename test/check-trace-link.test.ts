// Issue #173（テストと Issue の結び付け規則の境界）のテスト。
import { describe, expect, it } from 'vitest';
import {
  evaluateTrace,
  // @ts-expect-error .mjs には型がない
} from '../scripts/check-trace.mjs';

type FileEntry = { path: string; content: string };

const fence = (body: string) => '```gherkin\n' + body + '\n```';
const issueBody = (body: string) => `## 要件\n\n${fence(body)}\n\n## 受け入れ基準\n`;

const run = (body: string, files: FileEntry[], issue = 162): { violations: string[] } =>
  evaluateTrace(body, files, { issue });

describe('結び付け規則の境界', () => {
  it('1 行目に複数の #番号 があるファイルで、ブロックごとに // #<番号> を付ければ互いの Issue で違反にならない', () => {
    const body127 = issueBody('機能: 点検\n  シナリオ: 検証の設計を見る');
    const body130 = issueBody('機能: 禁止語\n  シナリオ: 古い言い回しを見つける');
    const files = [
      {
        path: 'multi.test.ts',
        content: [
          '// Issue #127、#130 のテスト。',
          '// #127',
          "describe('シナリオ: 検証の設計を見る', () => {});",
          '// #130',
          "describe('シナリオ: 古い言い回しを見つける', () => {});",
        ].join('\n'),
      },
    ];
    expect(run(body127, files, 127).violations).toEqual([]);
    expect(run(body130, files, 130).violations).toEqual([]);
  });

  it('直前の // #200 と describe の間に空行があるときは所属を切り替えず、ファイル既定の Issue のままにする（境界）', () => {
    const body = issueBody('機能: 元の機能\n  シナリオ: 元の確認');
    const files = [
      {
        path: 'blank.test.ts',
        content: [
          '// #162',
          "it('シナリオ: 元の確認', () => {});",
          '',
          '// #200',
          '',
          "describe('空行の後ろ', () => {",
          "  it('シナリオ: 空行で切り替わらない確認', () => {});",
          '});',
        ].join('\n'),
      },
    ];
    const r = run(body, files, 162);
    expect(r.violations).toHaveLength(1);
    expect(r.violations[0]).toContain('blank.test.ts:7');
    expect(r.violations[0]).toContain('シナリオ: 空行で切り替わらない確認');
  });

  it('1 行目に複数の #番号 があり直前コメントのないテストに要件にない名前があっても、どちらの Issue でも違反にしない', () => {
    const body127 = issueBody('機能: 点検\n  シナリオ: 検証の設計を見る');
    const body130 = issueBody('機能: 禁止語\n  シナリオ: 古い言い回しを見つける');
    const files = [
      {
        path: 'multi.test.ts',
        content: [
          '// Issue #127、#130 のテスト。',
          "it('シナリオ: どちらにもない名前', () => {});",
          '// #127',
          "it('シナリオ: 検証の設計を見る', () => {});",
          '// #127',
          "it('シナリオ: 127 だけに結び付く名前', () => {});",
          '// #130',
          "it('シナリオ: 古い言い回しを見つける', () => {});",
        ].join('\n'),
      },
    ];
    const r127 = run(body127, files, 127);
    expect(r127.violations).toHaveLength(1);
    expect(r127.violations[0]).toContain('multi.test.ts:6');
    expect(r127.violations[0]).toContain('シナリオ: 127 だけに結び付く名前');
    expect(run(body130, files, 130).violations).toEqual([]);
  });

  it('直前の // #200 で切り替えたブロックは #162 の違反にならず、ブロック終了後の次のテストは #162 に戻る', () => {
    const body = issueBody('機能: 元の機能\n  シナリオ: 元の確認');
    const files = [
      {
        path: 'mixed.test.ts',
        content: [
          '// #162',
          "it('シナリオ: 元の確認', () => {});",
          '// #200',
          "describe('別 Issue', () => {",
          "  it('シナリオ: 別 Issue の確認', () => {});",
          '});',
          "it('シナリオ: 元のファイルに戻った確認', () => {});",
        ].join('\n'),
      },
    ];
    const r = run(body, files, 162);
    expect(r.violations).toHaveLength(1);
    expect(r.violations[0]).toContain('mixed.test.ts:7');
    expect(r.violations[0]).toContain('シナリオ: 元のファイルに戻った確認');
  });

  it('直前コメントが入れ子になったら内側を優先し、次の it は外側の所属に戻る', () => {
    const body162 = issueBody('機能: 元の機能\n  シナリオ: 元の確認');
    const body200 = issueBody('機能: 外の機能\n  シナリオ: 外の確認');
    const files = [
      {
        path: 'nested.test.ts',
        content: [
          '// #162',
          "it('シナリオ: 元の確認', () => {});",
          '// #200',
          "describe('外のブロック', () => {",
          "  it('シナリオ: 外の確認', () => {});",
          '  // #162',
          "  it('シナリオ: 内側にない確認', () => {});",
          "  it('シナリオ: 外に戻ったない確認', () => {});",
          '});',
        ].join('\n'),
      },
    ];
    const r162 = run(body162, files, 162);
    expect(r162.violations).toHaveLength(1);
    expect(r162.violations[0]).toContain('nested.test.ts:7');
    expect(r162.violations[0]).toContain('シナリオ: 内側にない確認');
    const r200 = run(body200, files, 200);
    expect(r200.violations).toHaveLength(1);
    expect(r200.violations[0]).toContain('nested.test.ts:8');
    expect(r200.violations[0]).toContain('シナリオ: 外に戻ったない確認');
  });

  it('直前コメントが // #<番号> で始まらない普通の説明コメントなら所属を切り替えず、元の Issue で違反にする（境界）', () => {
    const body = issueBody('機能: 元の機能\n  シナリオ: 元の確認');
    const files = [
      {
        path: 'a.test.ts',
        content: [
          '// #162',
          "it('シナリオ: 元の確認', () => {});",
          '// 本物の確認は U-4（#73）。',
          "it('シナリオ: 要件にない確認', () => {});",
        ].join('\n'),
      },
    ];
    const r = run(body, files, 162);
    expect(r.violations).toHaveLength(1);
    expect(r.violations[0]).toContain('a.test.ts:4');
    expect(r.violations[0]).toContain('シナリオ: 要件にない確認');
  });

  it('// #200 と describe の間に説明コメントが 1 行あるときは所属を切り替えず、元の Issue のままにする（境界）', () => {
    const body162 = issueBody('機能: 元の機能\n  シナリオ: 元の確認');
    const body200 = issueBody('機能: 別の機能\n  シナリオ: 別の確認');
    const files = [
      {
        path: 'comment-between.test.ts',
        content: [
          '// #162',
          "it('シナリオ: 元の確認', () => {});",
          '// #200',
          '// 説明コメント',
          "describe('間に説明がある', () => {",
          "  it('シナリオ: 切り替わらない確認', () => {});",
          '});',
        ].join('\n'),
      },
      { path: 'other200.test.ts', content: "// #200\nit('シナリオ: 別の確認', () => {});" },
    ];
    const r162 = run(body162, files, 162);
    expect(r162.violations).toHaveLength(1);
    expect(r162.violations[0]).toContain('comment-between.test.ts:6');
    expect(r162.violations[0]).toContain('シナリオ: 切り替わらない確認');
    expect(run(body200, files, 200).violations).toEqual([]);
  });

  it.each([
    ['色コード #162000', '// 色コード #162000 のテスト。'],
    ['英数字に続く foo#162', '// foo#162 のテスト。'],
    ['コードの中の #162', "const id = '#162';"],
    ['ブロックコメントの #162', '/* #162 */'],
  ])('1 行目の%sは Issue #162 として読まない（境界）', (_label, first) => {
    const body = issueBody('機能: 注文\n  シナリオ: ある');
    const files = [
      { path: 'mine.test.ts', content: "// #162\nit('シナリオ: ある', () => {});" },
      { path: 'other.test.ts', content: `${first}\nit('シナリオ: 別の確認', () => {});` },
    ];
    expect(run(body, files, 162).violations).toEqual([]);
  });

  it('番号で始まる 1 行目に番号が 2 つ以上あれば、2 行目のテストの直前コメントとしても読まない（境界）', () => {
    const body = issueBody('機能: 注文\n  シナリオ: ある');
    const files = [
      { path: 'mine.test.ts', content: "// #162\nit('シナリオ: ある', () => {});" },
      { path: 'multi.test.ts', content: "// #162、#130\nit('シナリオ: 別の確認', () => {});" },
    ];
    expect(run(body, files, 162).violations).toEqual([]);
  });

  it('2 行目の // #162 は、3 行目のテストの直前コメントとして読む（境界）', () => {
    const body = issueBody('機能: 注文\n  シナリオ: ある');
    const files = [
      {
        path: 'a.test.ts',
        content: "it('シナリオ: ある', () => {});\n// #162\nit('シナリオ: 別の確認', () => {});",
      },
    ];
    const r = run(body, files, 162);
    expect(r.violations).toHaveLength(1);
    expect(r.violations[0]).toContain('a.test.ts:3');
  });
});
