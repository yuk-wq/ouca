import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  collectTestFiles,
  evaluateTrace,
  findScenarioTests,
  formatMarkdown,
  formatTraceLines,
  parseClosedIssues,
  parseScenarios,
  // @ts-expect-error .mjs には型がない
} from '../scripts/check-trace.mjs';
import { TEST_INCLUDE, isTestFile } from '../scripts/test-files.mjs';

type Scenario = { name: string; tag: string | null };
type Found = { file: string; line: number; name: string };
type Result = { name: string; kind: string; tests: Found[] };

const fence = (body: string) => '```gherkin\n' + body + '\n```';
const issueBody = (body: string) => `## 要件\n\n${fence(body)}\n\n## 受け入れ基準\n`;

describe('Issue の本文からシナリオを取り出す', () => {
  it('シナリオの名前を順に取り出す', () => {
    const body = issueBody(
      '# language: ja\n機能: x\n\n  シナリオ: 一つ目\n    前提 a\n\n  シナリオ: 二つ目\n    前提 b',
    );
    const s: Scenario[] = parseScenarios(body);
    expect(s.map((x) => x.name)).toEqual(['一つ目', '二つ目']);
    expect(s.map((x) => x.tag)).toEqual([null, null]);
  });

  it('直前の行のタグ（@実機、@文書）を読む', () => {
    const body = issueBody(
      '機能: x\n  @実機\n  シナリオ: 実機の\n    前提 a\n  @文書\n  シナリオ: 文書の\n  シナリオ: 無印',
    );
    expect(parseScenarios(body).map((x: Scenario) => x.tag)).toEqual(['実機', '文書', null]);
  });

  it('シナリオアウトラインも数える', () => {
    const body = issueBody('機能: x\n  シナリオアウトライン: 表の\n    前提 <a>');
    expect(parseScenarios(body).map((x: Scenario) => x.name)).toEqual(['表の']);
  });

  it('アウトラインかどうかを持つ', () => {
    const body = issueBody('機能: x\n  シナリオアウトライン: 表の\n  シナリオ: 普通の');
    expect(parseScenarios(body).map((x: { outline: boolean }) => x.outline)).toEqual([true, false]);
  });

  it('gherkin のブロックが2つあれば両方から取り出す', () => {
    const body = `${fence('機能: a\n  シナリオ: 前半')}\n\n文章\n\n${fence('機能: b\n  シナリオ: 後半')}`;
    expect(parseScenarios(body).map((x: Scenario) => x.name)).toEqual(['前半', '後半']);
  });

  it('ブロックの外の「シナリオ:」は数えない', () => {
    const body = `シナリオ: 外\n\n${fence('機能: a\n  シナリオ: 中')}\n\n- シナリオ: 後ろの外`;
    expect(parseScenarios(body).map((x: Scenario) => x.name)).toEqual(['中']);
  });

  it('gherkin でないコードブロックの「シナリオ:」は数えない', () => {
    const body = '```text\nシナリオ: 別\n```\n';
    expect(parseScenarios(body)).toEqual([]);
  });
});

describe('テストのファイルからシナリオのテストを探す', () => {
  const find = (name: string, content: string, path = 'a.test.ts'): Found[] =>
    findScenarioTests(name, [{ path, content }]);

  it('describe の名前にあるシナリオを、ファイルと行と名前で返す', () => {
    const content =
      "import x;\ndescribe('シナリオ: 一つ目', () => {\n  it('動く', () => {});\n});\n";
    expect(find('一つ目', content)).toEqual([
      { file: 'a.test.ts', line: 2, name: 'シナリオ: 一つ目' },
    ]);
  });

  it('it と test の名前にあるものも見つける（引用符は3種類）', () => {
    const content = [
      'it("シナリオ: 甲 の中", () => {});',
      'test(`シナリオ: 甲`, () => {});',
      "it.each([1])('シナリオ: 甲（表）', () => {});",
    ].join('\n');
    expect(find('甲', content).map((f) => f.line)).toEqual([1, 2, 3]);
  });

  it('コメントの中だけにあるものは数えない', () => {
    const content = "// describe('シナリオ: 乙', () => {})\n/* it('シナリオ: 乙', () => {}) */\n";
    expect(find('乙', content)).toEqual([]);
  });

  it('文字列の中の // をコメントと読み違えない', () => {
    const content = "const u = 'http://x';\ndescribe('シナリオ: 丙', () => {});\n";
    expect(find('丙', content)).toHaveLength(1);
  });

  it('名前の一部だけが一致するものは数えない', () => {
    const content = "describe('シナリオ: セルの表示', () => {});\n";
    expect(find('セルの表示の文字が直る', content)).toEqual([]);
    expect(find('セル', content)).toEqual([]);
  });

  it('describe や it の名前でない文字列は数えない', () => {
    expect(find('丁', "const s = 'シナリオ: 丁';\n")).toEqual([]);
  });

  it('アウトラインのシナリオは、テストの名前が「シナリオアウトライン:」でも「シナリオ:」でも見つかる', () => {
    const content =
      "describe('シナリオアウトライン: 表', () => {});\nit('シナリオ: 表', () => {});";
    expect(
      findScenarioTests('表', [{ path: 'a.test.ts', content }], { outline: true }),
    ).toHaveLength(2);
  });

  it('アウトラインでないシナリオは、「シナリオアウトライン:」のテストでは見つからない', () => {
    const content = "describe('シナリオアウトライン: 表', () => {});";
    expect(findScenarioTests('表', [{ path: 'a.test.ts', content }])).toEqual([]);
  });

  it('判定でも、アウトラインのシナリオはアウトライン名のテストで通る', () => {
    const files = [
      { path: 'a.test.ts', content: "describe('シナリオアウトライン: 表', () => {});" },
    ];
    expect(
      evaluateTrace(issueBody('機能: x\n  シナリオアウトライン: 表'), files).violations,
    ).toEqual([]);
  });

  it('複数のファイルから探す', () => {
    const hits = findScenarioTests('戊', [
      { path: 'a.test.ts', content: "it('シナリオ: 戊', () => {});" },
      { path: 'b.test.ts', content: "it('シナリオ: 戊', () => {});" },
    ]);
    expect(hits.map((h: Found) => h.file)).toEqual(['a.test.ts', 'b.test.ts']);
  });
});

describe('判定', () => {
  const files = [{ path: 'a.test.ts', content: "describe('シナリオ: ある', () => {});" }];
  const run = (body: string) => evaluateTrace(body, files);

  it('テストがあるシナリオは通る', () => {
    const r = run(issueBody('機能: x\n  シナリオ: ある'));
    expect(r.violations).toEqual([]);
    expect(r.results[0].kind).toBe('test');
  });

  it('タグのないシナリオにテストがなければ違反', () => {
    const r = run(issueBody('機能: x\n  シナリオ: ない'));
    expect(r.violations).toHaveLength(1);
    expect(r.results[0].kind).toBe('missing');
  });

  it('@実機 と @文書 はテストがなくても違反にしない', () => {
    const r = run(issueBody('機能: x\n  @実機\n  シナリオ: 機\n  @文書\n  シナリオ: 文'));
    expect(r.violations).toEqual([]);
    expect(r.results.map((x: Result) => x.kind)).toEqual(['device', 'document']);
  });

  it('gherkin のブロックがない Issue は違反（要件のシナリオがない）', () => {
    const r = run('## 要件\n\nなし');
    expect(r.violations).toHaveLength(1);
    expect(r.violations[0]).toContain('要件のシナリオがない');
  });

  it('シナリオが0件のブロックだけでも違反', () => {
    expect(run(issueBody('機能: x')).violations).toHaveLength(1);
  });
});

describe('出力の形', () => {
  const files = [{ path: 'a.test.ts', content: "\n\ndescribe('シナリオ: ある', () => {});" }];
  const r = evaluateTrace(
    issueBody(
      '機能: x\n  シナリオ: ある\n  シナリオ: ない\n  @実機\n  シナリオ: 機\n  @文書\n  シナリオ: 文',
    ),
    files,
  );

  it('シナリオごとに1行', () => {
    expect(formatTraceLines(r.results)).toEqual([
      '✔ ある → a.test.ts:3 シナリオ: ある',
      '✘ ない → テストがない',
      '実機 機',
      '文書 文',
    ]);
  });

  it('--markdown は PR のテンプレートの箇条書きの形', () => {
    expect(formatMarkdown(r.results)).toEqual([
      '  - シナリオ「ある」: `a.test.ts` の「シナリオ: ある」',
      '  - シナリオ「ない」: テストがない',
      '  - シナリオ「機」: 実機で確認（手順は「手で確認したこと」に書く）',
      '  - シナリオ「文」: 決まりの文書で満たす（場所を書く）',
    ]);
  });
});

describe('PR の本文から閉じる Issue を読む', () => {
  it('Closes #N を読む', () => {
    expect(parseClosedIssues('Closes #12\n\n本文')).toEqual([12]);
  });

  it('大文字小文字を問わない', () => {
    expect(parseClosedIssues('closes #3\nCLOSES #4\ncLoSeS #5')).toEqual([3, 4, 5]);
  });

  it('「closes #3, closes #4」と「Closes #3, #4」の形を読む', () => {
    expect(parseClosedIssues('closes #3, closes #4')).toEqual([3, 4]);
    expect(parseClosedIssues('Closes #3, #4')).toEqual([3, 4]);
  });

  it('重複は1つにし、番号のない「Closes #」と注釈の中は読まない', () => {
    expect(parseClosedIssues('Closes #\n<!-- Closes #9 -->\nCloses #2\nCloses #2')).toEqual([2]);
  });

  it('なければ空', () => {
    expect(parseClosedIssues('本文だけ')).toEqual([]);
  });
});

describe('テストのファイルの範囲は vitest の設定と同じ一覧', () => {
  it('vitest.config.ts が test-files.mjs の一覧を使う', () => {
    const cfg = readFileSync(resolve(import.meta.dirname, '../vitest.config.ts'), 'utf8');
    expect(cfg).toContain('test-files.mjs');
    expect(cfg).not.toMatch(/\*\*\/\*\.test\.ts/);
  });

  it('一覧の各パターンに合うパスだけを、テストのファイルと読む', () => {
    expect(TEST_INCLUDE.length).toBeGreaterThan(0);
    expect(isTestFile('src/a/b.test.ts')).toBe(true);
    expect(isTestFile('spikes/s/test/x/y.test.ts')).toBe(true);
    expect(isTestFile('spikes/s/y.test.ts')).toBe(false);
    expect(isTestFile('docs/y.test.ts')).toBe(false);
    expect(isTestFile('src/a.ts')).toBe(false);
  });
});

describe('テストのファイルの集め方', () => {
  it('src、test、spikes の *.test.ts を集め、ほかは集めない', () => {
    const root = mkdtempSync(join(tmpdir(), 'trace-'));
    const put = (p: string) => {
      mkdirSync(join(root, p, '..'), { recursive: true });
      writeFileSync(join(root, p), 'x');
    };
    put('src/shared/a.test.ts');
    put('src/shared/a.ts');
    put('test/b.test.ts');
    put('test/helpers/c.test.ts');
    put('spikes/s1/test/d.test.ts');
    put('spikes/s1/e.test.ts');
    put('docs/f.test.ts');
    const paths = collectTestFiles(root).map((f: { path: string }) => f.path);
    expect(paths.sort()).toEqual([
      'spikes/s1/test/d.test.ts',
      'src/shared/a.test.ts',
      'test/b.test.ts',
      'test/helpers/c.test.ts',
    ]);
  });
});

describe('コマンド', () => {
  const script = resolve(import.meta.dirname, '../scripts/check-trace.mjs');
  const rootWith = (content: string) => {
    const root = mkdtempSync(join(tmpdir(), 'trace-'));
    mkdirSync(join(root, 'test'));
    writeFileSync(join(root, 'test/a.test.ts'), content);
    return root;
  };
  const run = (args: string[], input?: string) =>
    spawnSync('node', [script, ...args], { encoding: 'utf8', input });

  it('--stdin で、全部にテストがあれば終了コード 0', () => {
    const root = rootWith("describe('シナリオ: ある', () => {});");
    const r = run(['--stdin', '--root', root], issueBody('機能: x\n  シナリオ: ある'));
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('✔ ある');
  });

  it('テストがないシナリオがあれば終了コード 1 で、その行を出す', () => {
    const root = rootWith('');
    const r = run(['--stdin', '--root', root], issueBody('機能: x\n  シナリオ: ない'));
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('✘ ない → テストがない');
  });

  it('--markdown は箇条書きの形で出す', () => {
    const root = rootWith("it('シナリオ: ある', () => {});");
    const r = run(
      ['--stdin', '--markdown', '--root', root],
      issueBody('機能: x\n  シナリオ: ある'),
    );
    expect(r.stdout).toContain('  - シナリオ「ある」: `test/a.test.ts` の「シナリオ: ある」');
  });

  it('--pr-body に Closes がなければ「閉じる Issue がない」と出して通す', () => {
    const root = rootWith('');
    const f = join(root, 'body.md');
    writeFileSync(f, '本文だけ');
    const r = run(['--pr-body', f, '--root', root]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('閉じる Issue がない');
  });

  it('Issue の番号も --stdin も --pr-body もなければ使い方を出して終了コード 2', () => {
    const r = run([]);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('使い方');
  });

  it('知らない引数は終了コード 2', () => {
    expect(run(['--stdn']).status).toBe(2);
  });
});
