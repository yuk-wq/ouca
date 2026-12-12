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
  checkClosesLine,
  evaluatePr,
  parseHeadings,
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

  it('「closes #3, closes #4」は両方、「Closes #3, #4」は最初の番号だけを読む', () => {
    expect(parseClosedIssues('closes #3, closes #4')).toEqual([3, 4]);
    expect(parseClosedIssues('Closes #3, #4')).toEqual([3]);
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

  it('--pr-body に Closes がなければ「閉じる Issue がない」と出す', () => {
    const root = rootWith('');
    mkdirSync(join(root, '.github'));
    writeFileSync(join(root, '.github/pull_request_template.md'), '## 見出しA\n');
    const f = join(root, 'body.md');
    writeFileSync(f, '本文だけ');
    const r = run(['--pr-body', f, '--root', root]);
    expect(r.status).toBe(1);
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

describe('実行しないテストは数えない', () => {
  const find = (content: string) =>
    findScenarioTests('甲', [{ path: 'a.test.ts', content }]).map((f: Found) => f.line);

  it('todo、skip、skipIf は数えない', () => {
    const content = [
      "it.todo('シナリオ: 甲');",
      "it.skip('シナリオ: 甲', () => {});",
      "describe.skip('シナリオ: 甲', () => {});",
      "describe.todo('シナリオ: 甲');",
      "test.todo('シナリオ: 甲');",
      "test.skip('シナリオ: 甲', () => {});",
      "it.skipIf(true)('シナリオ: 甲', () => {});",
      "describe.skipIf(true)('シナリオ: 甲', () => {});",
      "it.concurrent.skip('シナリオ: 甲', () => {});",
    ].join('\n');
    expect(find(content)).toEqual([]);
  });

  it('only、each、concurrent、runIf は数える（境界）', () => {
    const content = [
      "it.only('シナリオ: 甲', () => {});",
      "it.each([1])('シナリオ: 甲', () => {});",
      "it.concurrent('シナリオ: 甲', () => {});",
      "it.runIf(true)('シナリオ: 甲', () => {});",
    ].join('\n');
    expect(find(content)).toEqual([1, 2, 3, 4]);
  });

  it('skip と通常のテストが並ぶとき、通常のものだけを数える', () => {
    const content = "it.skip('シナリオ: 甲', () => {});\nit('シナリオ: 甲', () => {});";
    expect(find(content)).toEqual([2]);
  });
});

describe('名前が長いシナリオを優先する', () => {
  const files = [{ path: 'a.test.ts', content: "it('シナリオ: 全角空白、0件', () => {});" }];
  const kinds = (body: string) => evaluateTrace(body, files).results.map((r: Result) => r.kind);

  it('短い名前のシナリオは、長い名前のシナリオのテストで ✔ にならない', () => {
    const body = issueBody('機能: x\n  シナリオ: 全角空白\n  シナリオ: 全角空白、0件');
    expect(kinds(body)).toEqual(['missing', 'test']);
  });

  it('長い名前のシナリオがなければ、短い名前のシナリオに数える（境界）', () => {
    expect(kinds(issueBody('機能: x\n  シナリオ: 全角空白'))).toEqual(['test']);
  });

  it('同じ位置に一致しない別のシナリオは、影響しない（境界）', () => {
    const body = issueBody('機能: x\n  シナリオ: 全角空白\n  シナリオ: 別の');
    expect(kinds(body)).toEqual(['test', 'missing']);
  });

  it('アウトラインの名前でも同じ', () => {
    const f = [{ path: 'a.test.ts', content: "it('シナリオアウトライン: 表、全部', () => {});" }];
    const body = issueBody('機能: x\n  シナリオアウトライン: 表\n  シナリオアウトライン: 表、全部');
    expect(evaluateTrace(body, f).results.map((r: Result) => r.kind)).toEqual(['missing', 'test']);
  });
});

describe('PR の本文から閉じる Issue を読む（GitHub の閉じるキーワード）', () => {
  it('番号ごとにキーワードがあるものだけを拾う（続けた番号は最初の1つ）', () => {
    expect(parseClosedIssues('Closes #9 #10')).toEqual([9]);
    expect(parseClosedIssues('closes #7 and #8')).toEqual([7]);
    expect(parseClosedIssues('Closes #112、#113')).toEqual([112]);
    expect(parseClosedIssues('Closes #3, closes #4')).toEqual([3, 4]);
  });

  it('GitHub が閉じる形（fix、resolve の各形、コロン付き）を拾う', () => {
    expect(parseClosedIssues('Fixes #5')).toEqual([5]);
    expect(parseClosedIssues('Closes: #6')).toEqual([6]);
    expect(parseClosedIssues('Resolves #2')).toEqual([2]);
    expect(
      parseClosedIssues('close #1\nclosed #2\nfix #3\nfixed #4\nresolve #5\nresolved #6'),
    ).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('キーワードのない番号と、キーワードの一部だけの語は拾わない（境界）', () => {
    expect(parseClosedIssues('参照 #8')).toEqual([]);
    expect(parseClosedIssues('Prefixes #5')).toEqual([]);
    expect(parseClosedIssues('Closes #3 のあとで #4 を見る')).toEqual([3]);
  });
});

describe('1行目の閉じる Issue の確認', () => {
  it('キーワードで始まるのに番号を読めない1行目は違反', () => {
    for (const first of ['Closes #', 'Closes Issue 3', 'Closes 3', 'Fixes: #']) {
      expect(checkClosesLine(`${first}\n\n本文`)).toContain('1行目');
    }
  });

  it('番号が読める1行目と、キーワードで始まらない1行目は違反にしない（境界）', () => {
    expect(checkClosesLine('Closes #3\n本文')).toBeNull();
    expect(checkClosesLine('Closes #3, closes #4\n本文')).toBeNull();
    expect(checkClosesLine('本文だけ\n')).toBeNull();
  });
});

describe('PR のテンプレートの見出し', () => {
  const template = readFileSync(
    resolve(import.meta.dirname, '../.github/pull_request_template.md'),
    'utf8',
  );

  it('テンプレートの「## 」の見出しを、書かれた順に読む', () => {
    expect(parseHeadings('# 題\n## 一\n本文\n### 小\n## 二 \n')).toEqual(['一', '二']);
  });

  it('実際のテンプレートから、PR の必須の4つの見出しを読める', () => {
    const h: string[] = parseHeadings(template);
    for (const need of [
      'なぜこの変更が必要か',
      '使う人から見て変わること',
      '何を変えたか',
      'テストは十分か',
    ]) {
      expect(h).toContain(need);
    }
  });
});

describe('PR の本文の確認（evaluatePr）', () => {
  const template = '## 見出しA\n\n## 見出しB\n';
  const files = [{ path: 'a.test.ts', content: "it('シナリオ: ある', () => {});" }];
  const issue = (body: string, number = 1) => ({ number, body });
  const run = (prBody: string, issues = [issue(issueBody('機能: x\n  シナリオ: ある'))]) =>
    evaluatePr({ prBody, issues, files, templateText: template });
  const okBody = 'Closes #1\n\n## 見出しA\n\n## 見出しB\n';

  it('全部そろっていれば違反なし', () => {
    expect(run(okBody).violations).toEqual([]);
  });

  it('閉じる Issue がなければ違反（「閉じる Issue がない」）', () => {
    const r = run('## 見出しA\n\n## 見出しB\n', []);
    expect(r.violations.join('\n')).toContain('閉じる Issue がない');
  });

  it('テンプレートの見出しが1つ欠ければ、その見出しを名指しして違反', () => {
    const r = run('Closes #1\n\n## 見出しA\n');
    expect(r.violations.join('\n')).toContain('見出しB');
    expect(r.violations.join('\n')).not.toContain('見出しA');
  });

  it('見出しが「## 」の行でなく本文の中にあるだけなら、欠けているとみなす', () => {
    const r = run('Closes #1\n\n## 見出しA\n\n見出しB と書いただけ');
    expect(r.violations.join('\n')).toContain('見出しB');
  });

  it('1行目の閉じる Issue が読めなければ違反', () => {
    const r = run('Closes Issue 1\n\n## 見出しA\n\n## 見出しB\n');
    expect(r.violations.join('\n')).toContain('1行目');
  });

  it('Issue 側の違反（テストのないシナリオ）も違反にする', () => {
    const r = run(okBody, [issue(issueBody('機能: x\n  シナリオ: ない'))]);
    expect(r.violations.join('\n')).toContain('ない');
  });

  it('@実機 のシナリオの名前が PR の本文になければ違反', () => {
    const iss = [issue(issueBody('機能: x\n  @実機\n  シナリオ: 実機の確認'))];
    expect(run(okBody, iss).violations.join('\n')).toContain('実機の確認');
  });

  it('@文書 のシナリオの名前が PR の本文になければ違反', () => {
    const iss = [issue(issueBody('機能: x\n  @文書\n  シナリオ: 文書で満たす'))];
    expect(run(okBody, iss).violations.join('\n')).toContain('文書で満たす');
  });

  it('印のシナリオの名前が PR の本文にあれば違反にしない（境界）', () => {
    const iss = [issue(issueBody('機能: x\n  @実機\n  シナリオ: 実機の確認'))];
    expect(run(`${okBody}\n- 実機の確認: 手順は …\n`, iss).violations).toEqual([]);
  });

  it('印のないシナリオの名前は、PR の本文になくても違反にしない（境界）', () => {
    expect(run(okBody).violations).toEqual([]);
  });

  it('閉じる Issue が複数なら、すべての Issue を確認する', () => {
    const iss = [
      issue(issueBody('機能: x\n  シナリオ: ある'), 1),
      issue(issueBody('機能: x\n  シナリオ: ない'), 2),
    ];
    const r = run('Closes #1, closes #2\n\n## 見出しA\n\n## 見出しB\n', iss);
    expect(r.violations.join('\n')).toContain('ない');
  });
});

describe('コマンド --pr-body の終了コード', () => {
  const script = resolve(import.meta.dirname, '../scripts/check-trace.mjs');
  const setup = (prBody: string) => {
    const root = mkdtempSync(join(tmpdir(), 'trace-'));
    mkdirSync(join(root, 'test'));
    mkdirSync(join(root, '.github'));
    writeFileSync(join(root, '.github/pull_request_template.md'), '## 見出しA\n');
    const f = join(root, 'body.md');
    writeFileSync(f, prBody);
    return spawnSync('node', [script, '--pr-body', f, '--root', root], { encoding: 'utf8' });
  };

  it('閉じる Issue が0件なら終了コード 1', () => {
    const r = setup('## 見出しA\n');
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('閉じる Issue がない');
  });

  it('1行目の閉じる Issue が読めなければ終了コード 1', () => {
    const r = setup('Closes Issue 3\n\n## 見出しA\n');
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('1行目');
  });
});

describe('CI の設定', () => {
  const ci = readFileSync(resolve(import.meta.dirname, '../.github/workflows/ci.yml'), 'utf8');

  it('pull_request は、本文を直したときにも動く', () => {
    expect(ci).toMatch(/pull_request:\s*\n\s*types: \[opened, synchronize, reopened, edited\]/);
  });
});

describe('1行目の番号に閉じるキーワードがないものを違反にする', () => {
  it('キーワードのない番号を名指しして違反にする', () => {
    for (const first of [
      'Closes #3, #4',
      'Closes #9 #10',
      'closes #7 and #8',
      'Closes #112、#113',
    ]) {
      const v = checkClosesLine(`${first}\n\n本文`);
      expect(v).toContain('1行目');
      expect(v).toContain('閉じるキーワード');
    }
    expect(checkClosesLine('Closes #3, #4\n')).toContain('#4');
    expect(checkClosesLine('Closes #9 #10\n')).toContain('#10');
  });

  it('番号ごとにキーワードがあれば違反にしない（境界）', () => {
    expect(checkClosesLine('Closes #3, closes #4\n')).toBeNull();
    expect(checkClosesLine('Closes #3 and fixes #4\n')).toBeNull();
    expect(checkClosesLine('Closes #3\n')).toBeNull();
  });

  it('2行目以降の番号は見ない（境界）', () => {
    expect(checkClosesLine('Closes #3\n\n参照 #4')).toBeNull();
  });

  it('1行目に閉じるキーワードがなく番号だけでも、読めなかった番号として違反にする', () => {
    expect(checkClosesLine('#4 を直す\n')).toContain('#4');
  });

  it('コメントの中の番号は見ない（境界）', () => {
    expect(checkClosesLine('Closes #3 <!-- #4 -->\n')).toBeNull();
  });
});

describe('evaluatePr は番号を引数で渡しても、本文の閉じる Issue を求める', () => {
  const template = '## 見出しA\n';
  const files = [{ path: 'a.test.ts', content: "it('シナリオ: ある', () => {});" }];
  const issues = [{ number: 1, body: issueBody('機能: x\n  シナリオ: ある') }];
  const run = (prBody: string) => evaluatePr({ prBody, issues, files, templateText: template });

  it('本文に Closes がなく、番号だけを引数で渡したときは違反', () => {
    expect(run('## 見出しA\n').violations.join('\n')).toContain('閉じる Issue がない');
  });

  it('本文に Closes があり、番号も渡したときは違反にしない（境界）', () => {
    expect(run('Closes #1\n\n## 見出しA\n').violations).toEqual([]);
  });

  it('本文の Closes が引数の番号と違っても、0件とはみなさない（境界）', () => {
    expect(run('Closes #9\n\n## 見出しA\n').violations.join('\n')).not.toContain(
      '閉じる Issue がない',
    );
  });
});
