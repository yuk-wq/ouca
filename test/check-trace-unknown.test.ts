// Issue #173（Issue に存在しないシナリオ名を参照するテストを check:trace で検出する）のテスト。
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  evaluatePr,
  evaluateTrace,
  // @ts-expect-error .mjs には型がない
} from '../scripts/check-trace.mjs';

type FileEntry = { path: string; content: string };

const fence = (body: string) => '```gherkin\n' + body + '\n```';
const issueBody = (body: string) => `## 要件\n\n${fence(body)}\n\n## 受け入れ基準\n`;

const run = (body: string, files: FileEntry[], issue = 162): { violations: string[] } =>
  evaluateTrace(body, files, { issue });

describe('シナリオ: Issue にないシナリオの名前を書いたテストを知らせる', () => {
  it('冒頭 1 行目に #162 があるファイルに要件にないシナリオがあると、ファイル・行番号・テスト名を違反として返す', () => {
    const body = issueBody('機能: 注文\n  シナリオ: 注文が記録される');
    const files = [
      {
        path: 'src/order.test.ts',
        content: [
          '// T4-11（#162）注文のテスト。',
          "it('シナリオ: 注文が記録される', () => {});",
          "it('シナリオ: 要件にない確認', () => {});",
        ].join('\n'),
      },
    ];
    const r = run(body, files, 162);
    expect(r.violations).toHaveLength(1);
    expect(r.violations[0]).toContain('src/order.test.ts:3');
    expect(r.violations[0]).toContain('シナリオ: 要件にない確認');
  });

  it('it、test、it.each と 3 種類の引用符にある要件にないシナリオも違反にする', () => {
    const body = issueBody('機能: 注文\n  シナリオ: ある');
    const files = [
      {
        path: 'a.test.ts',
        content: [
          '// #162',
          "it('シナリオ: ある', () => {});",
          'it("シナリオ: 二重引用符のない名前", () => {});',
          'test(`シナリオ: テンプレートのない名前`, () => {});',
          "it.each([1])('シナリオ: テーブルのない名前', () => {});",
        ].join('\n'),
      },
    ];
    const joined = run(body, files, 162).violations.join('\n');
    expect(run(body, files, 162).violations).toHaveLength(3);
    expect(joined).toContain('a.test.ts:3');
    expect(joined).toContain('シナリオ: 二重引用符のない名前');
    expect(joined).toContain('a.test.ts:4');
    expect(joined).toContain('シナリオ: テンプレートのない名前');
    expect(joined).toContain('a.test.ts:5');
    expect(joined).toContain('シナリオ: テーブルのない名前');
  });

  it('要件のシナリオ名に文字が続いて別名になっているテストは違反にする（境界）', () => {
    const body = issueBody('機能: 注文\n  シナリオ: 注文が返る');
    const files = [
      {
        path: 'a.test.ts',
        content: [
          '// #162',
          "it('シナリオ: 注文が返る', () => {});",
          "it('シナリオ: 注文が返らない', () => {});",
        ].join('\n'),
      },
    ];
    const r = run(body, files, 162);
    expect(r.violations).toHaveLength(1);
    expect(r.violations[0]).toContain('a.test.ts:3');
    expect(r.violations[0]).toContain('シナリオ: 注文が返らない');
  });

  it('通常のシナリオを「シナリオアウトライン:」で書いたテストは違反にする（境界）', () => {
    const body = issueBody('機能: 注文\n  シナリオ: 注文が返る');
    const files = [
      {
        path: 'a.test.ts',
        content: [
          '// #162',
          "it('シナリオ: 注文が返る', () => {});",
          "it('シナリオアウトライン: 注文が返る', () => {});",
        ].join('\n'),
      },
    ];
    const r = run(body, files, 162);
    expect(r.violations).toHaveLength(1);
    expect(r.violations[0]).toContain('a.test.ts:3');
    expect(r.violations[0]).toContain('シナリオアウトライン: 注文が返る');
  });

  it('冒頭 1 行目に番号がなくても、テスト直前に // #162 があれば違反にする', () => {
    const body = issueBody('機能: 注文\n  シナリオ: ある');
    const files = [
      {
        path: 'no-header.test.ts',
        content: [
          '// ファイル全体の説明（番号なし）。',
          "it('シナリオ: 別のファイル既定なし', () => {});",
          '',
          '// #162',
          "it('シナリオ: ある', () => {});",
          '',
          '// #162（追記分）',
          "it('シナリオ: 直前コメントのない名前', () => {});",
        ].join('\n'),
      },
    ];
    const r = run(body, files, 162);
    expect(r.violations).toHaveLength(1);
    expect(r.violations[0]).toContain('no-header.test.ts:8');
    expect(r.violations[0]).toContain('シナリオ: 直前コメントのない名前');
  });

  it('直前に // #200 がある describe 内の it にも番号が引き継がれ、切り替え先で違反になる', () => {
    const body162 = issueBody('機能: 元の機能\n  シナリオ: 元の確認');
    const body200 = issueBody('機能: 別の機能\n  シナリオ: 別の確認');
    const files = [
      {
        path: 'mixed.test.ts',
        content: [
          '// T4-11（#162）元のテスト。',
          "it('シナリオ: 元の確認', () => {});",
          '',
          '// #200',
          "describe('別の機能', () => {",
          "  it('シナリオ: 別の確認', () => {});",
          "  it('シナリオ: 切り替え先にない確認', () => {});",
          '});',
        ].join('\n'),
      },
    ];
    expect(run(body162, files, 162).violations).toEqual([]);
    const r200 = run(body200, files, 200);
    expect(r200.violations).toHaveLength(1);
    expect(r200.violations[0]).toContain('mixed.test.ts:7');
    expect(r200.violations[0]).toContain('シナリオ: 切り替え先にない確認');
  });

  it('evaluatePr でも、PR が閉じる Issue にないシナリオ名を #番号・ファイル・テスト名付きで違反にする', () => {
    const r = evaluatePr({
      prBody: 'Closes #162\n\n## 見出しA\n',
      issues: [{ number: 162, body: issueBody('機能: 注文\n  シナリオ: ある') }],
      files: [
        {
          path: 'pr.test.ts',
          content: [
            '// #162',
            "it('シナリオ: ある', () => {});",
            "it('シナリオ: 存在しない確認', () => {});",
          ].join('\n'),
        },
      ],
      templateText: '## 見出しA\n',
    });
    expect(r.violations).toHaveLength(1);
    expect(r.violations[0]).toContain('#162');
    expect(r.violations[0]).toContain('pr.test.ts:3');
    expect(r.violations[0]).toContain('シナリオ: 存在しない確認');
  });
});

describe('シナリオ: Issue にあるシナリオの名前だけなら違反にしない', () => {
  it('冒頭 1 行目に #162 があるファイルのシナリオがすべて要件にあれば違反にしない', () => {
    const body = issueBody('機能: 注文\n  シナリオ: 一つ目\n  シナリオ: 二つ目');
    const files = [
      {
        path: 'a.test.ts',
        content: [
          '// T4-11（#162）テスト。',
          "describe('シナリオ: 一つ目', () => {});",
          "it('シナリオ: 二つ目', () => {});",
        ].join('\n'),
      },
    ];
    expect(run(body, files, 162).violations).toEqual([]);
  });

  it('接頭辞や後ろの補足が付いたテスト、およびアウトラインの記述は要件に一致すれば違反にしない（境界）', () => {
    const body = issueBody(
      '機能: 注文\n  シナリオ: 注文が返る\n  シナリオアウトライン: 境界の確認',
    );
    const files = [
      {
        path: 'a.test.ts',
        content: [
          '// #162',
          "describe('S4 シナリオ: 注文が返る', () => {});",
          "it('シナリオ: 注文が返る（両方 null のとき）', () => {});",
          "it('シナリオアウトライン: 境界の確認（上限）', () => {});",
          "it('シナリオ: 境界の確認', () => {});",
        ].join('\n'),
      },
    ];
    expect(run(body, files, 162).violations).toEqual([]);
  });

  it('別の Issue 番号が冒頭 1 行目にあるファイルのシナリオは対象 Issue の違反にしない（境界）', () => {
    const body = issueBody('機能: 注文\n  シナリオ: ある');
    const files = [
      { path: 'mine.test.ts', content: "// #162\nit('シナリオ: ある', () => {});" },
      { path: 'other.test.ts', content: "// #999\nit('シナリオ: 別 Issue の確認', () => {});" },
    ];
    expect(run(body, files, 162).violations).toEqual([]);
  });

  it('2 行目以降のコメントにある #番号 では、その番号のファイルとみなさない（境界）', () => {
    const body = issueBody('機能: 実機確認\n  シナリオ: ある');
    const files = [
      {
        path: 'a.test.ts',
        content: [
          '// T4-11（#162）テスト。',
          '// 本物の確認は U-4（#73）。',
          "it('シナリオ: 別タスクの確認', () => {});",
        ].join('\n'),
      },
      { path: 'b.test.ts', content: "// #73\nit('シナリオ: ある', () => {});" },
    ];
    expect(run(body, files, 73).violations).toEqual([]);
  });

  it('冒頭 1 行目にも直前コメントにも #番号 がないファイルは違反にしない（境界）', () => {
    const body = issueBody('機能: 注文\n  シナリオ: ある');
    const files = [
      { path: 'mine.test.ts', content: "// #162\nit('シナリオ: ある', () => {});" },
      { path: 'untagged.test.ts', content: "it('シナリオ: 結び付けのない確認', () => {});" },
    ];
    expect(run(body, files, 162).violations).toEqual([]);
  });

  it('実行しないテスト（skip、todo、skipIf）は違反にしない（境界）', () => {
    const body = issueBody('機能: 注文\n  シナリオ: ある');
    const files = [
      {
        path: 'a.test.ts',
        content: [
          '// #162',
          "it('シナリオ: ある', () => {});",
          "it.skip('シナリオ: 飛ばす', () => {});",
          "it.todo('シナリオ: 後で書く');",
          "describe.skipIf(true)('シナリオ: 条件で飛ばす', () => {});",
        ].join('\n'),
      },
    ];
    expect(run(body, files, 162).violations).toEqual([]);
  });

  it('要件で @実機・@文書 の付いたシナリオの名前を書いたテストも違反にしない（境界）', () => {
    const body = issueBody(
      [
        '機能: 注文',
        '  @実機',
        '  シナリオ: 実機で確認する動作',
        '  @文書',
        '  シナリオ: 文書で満たす決まり',
      ].join('\n'),
    );
    const files = [
      {
        path: 'a.test.ts',
        content: [
          '// #162',
          "it('シナリオ: 実機で確認する動作', () => {});",
          "it('シナリオ: 文書で満たす決まり', () => {});",
        ].join('\n'),
      },
    ];
    expect(run(body, files, 162).violations).toEqual([]);
  });

  it('issue を渡さない evaluateTrace(body, files) では存在しないシナリオ名の検査を行わない（後方互換）', () => {
    const body = issueBody('機能: 注文\n  シナリオ: ある');
    const files = [
      {
        path: 'a.test.ts',
        content: [
          '// #162',
          "it('シナリオ: ある', () => {});",
          "it('シナリオ: ない', () => {});",
        ].join('\n'),
      },
    ];
    expect(evaluateTrace(body, files).violations).toEqual([]);
  });
});

describe('誤検出を防ぐ（文字列リテラル・正規表現・説明文・メソッド呼び出し）', () => {
  it('文字列リテラルの中に書いたダミーの呼び出しは違反にしない', () => {
    const body = issueBody('機能: 注文\n  シナリオ: ある');
    const files = [
      {
        path: 'a.test.ts',
        content: [
          '// #162',
          "it('シナリオ: ある', () => {",
          '  const sample = \'it("シナリオ: ダミー", () => {})\';',
          "  const tpl = `describe('シナリオ: テンプレート内ダミー', () => {})`;",
          '  void sample; void tpl;',
          '});',
        ].join('\n'),
      },
    ];
    expect(run(body, files, 162).violations).toEqual([]);
  });

  it('正規表現リテラルの中に引用符があっても、その後のテスト呼び出しを読み取り違反を検出する（境界）', () => {
    const body = issueBody('機能: 注文\n  シナリオ: ある');
    const files = [
      {
        path: 'a.test.ts',
        content: [
          '// #162',
          "it('シナリオ: ある', () => {",
          "  expect('x').not.toMatch(/^'\\{/);",
          '  expect(\'y\').not.toMatch(/name="viewport"/);',
          '});',
          "it('シナリオ: 正規表現の後ろにあるない名前', () => {});",
        ].join('\n'),
      },
    ];
    const r = run(body, files, 162);
    expect(r.violations).toHaveLength(1);
    expect(r.violations[0]).toContain('a.test.ts:6');
    expect(r.violations[0]).toContain('シナリオ: 正規表現の後ろにあるない名前');
  });

  it('テスト名に「シナリオ:」を説明語として含むだけ（コロンの後ろに空白がない）なら違反にしない', () => {
    const body = issueBody('機能: 注文\n  シナリオ: ある');
    const files = [
      {
        path: 'a.test.ts',
        content: [
          '// #162',
          "it('シナリオ: ある', () => {});",
          "it('ブロックの外の「シナリオ:」は数えない', () => {});",
        ].join('\n'),
      },
    ];
    expect(run(body, files, 162).violations).toEqual([]);
  });

  it('コメントアウトされた呼び出しや re.test(...) のメソッド呼び出しは違反にしない', () => {
    const body = issueBody('機能: 注文\n  シナリオ: ある');
    const files = [
      {
        path: 'a.test.ts',
        content: [
          '// #162',
          "it('シナリオ: ある', () => {",
          "  // it('シナリオ: コメント', () => {});",
          "  /* describe('シナリオ: ブロックコメント', () => {}); */",
          "  /x/.test('シナリオ: 正規表現メソッド');",
          '});',
        ].join('\n'),
      },
    ];
    expect(run(body, files, 162).violations).toEqual([]);
  });
});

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

  it('色コード #162000 や英数字に続く foo#162 は Issue #162 として読まない（境界）', () => {
    const body = issueBody('機能: 注文\n  シナリオ: ある');
    const files = [
      { path: 'mine.test.ts', content: "// #162\nit('シナリオ: ある', () => {});" },
      {
        path: 'color.test.ts',
        content: "// 色コード #162000 と foo#162 のテスト。\nit('シナリオ: 別の確認', () => {});",
      },
    ];
    expect(run(body, files, 162).violations).toEqual([]);
  });
});

describe('コマンド実行で Issue にないシナリオ名を知らせる', () => {
  const script = resolve(import.meta.dirname, '../scripts/check-trace.mjs');
  const runCli = (body: string, testContent: string) => {
    const root = mkdtempSync(join(tmpdir(), 'trace-unknown-'));
    const binDir = join(root, 'bin');
    mkdirSync(binDir, { recursive: true });
    mkdirSync(join(root, 'test'), { recursive: true });
    const fakeGh = join(binDir, 'gh');
    writeFileSync(fakeGh, '#!/bin/sh\nprintf \'%s\' "$FAKE_ISSUE_BODY"\n');
    chmodSync(fakeGh, 0o755);
    writeFileSync(join(root, 'test/a.test.ts'), testContent);
    return spawnSync('node', [script, '162', '--root', root], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${binDir}:${process.env.PATH ?? ''}`,
        FAKE_ISSUE_BODY: body,
      },
    });
  };

  it('要件にない名前があるときは終了コード 1 で違反の行を出す', () => {
    const body = issueBody('機能: 注文\n  シナリオ: ある');
    const r = runCli(
      body,
      [
        '// #162',
        "it('シナリオ: ある', () => {});",
        "it('シナリオ: 要件にない確認', () => {});",
      ].join('\n'),
    );
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('違反:');
    expect(r.stdout).toContain('test/a.test.ts:3');
    expect(r.stdout).toContain('シナリオ: 要件にない確認');
  });

  it('要件にある名前だけのときは終了コード 0 で違反を出さない', () => {
    const body = issueBody('機能: 注文\n  シナリオ: ある');
    const r = runCli(body, ['// #162', "it('シナリオ: ある', () => {});"].join('\n'));
    expect(r.status).toBe(0);
    expect(r.stdout).not.toContain('違反:');
  });
});
