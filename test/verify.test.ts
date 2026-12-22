import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildSteps,
  collectTodoFiles,
  findTodoMarks,
  formatStepLine,
  parseIssueArgs,
  summarize,
  tailLines,
  // @ts-expect-error .mjs には型がない
} from '../scripts/verify.mjs';

// 検索の対象になる印を、このファイルの中に書かない
const MARK = 'TODO' + '(論点)';

type Step = { name: string; ok: boolean; ms: number; output: string };
const step = (name: string, ok: boolean, ms = 1000, output = ''): Step => ({
  name,
  ok,
  ms,
  output,
});

describe('手順の行', () => {
  it('通った手順は ✔、落ちた手順は ✘ で、秒数を付ける', () => {
    expect(formatStepLine(step('test', true, 23400))).toBe('✔ test 23s');
    expect(formatStepLine(step('check:docs', false, 600))).toBe('✘ check:docs 1s');
  });
});

describe('出力の末尾', () => {
  it('末尾の 30 行だけを返す', () => {
    const text = Array.from({ length: 100 }, (_, i) => `行${i + 1}`).join('\n');
    const t: string[] = tailLines(text);
    expect(t).toHaveLength(30);
    expect(t[0]).toBe('行71');
    expect(t[29]).toBe('行100');
  });

  it('短ければそのまま返し、末尾の空行は数えない', () => {
    expect(tailLines('a\nb\n')).toEqual(['a', 'b']);
  });
});

describe('結果のまとめ', () => {
  it('全部通れば終了コード 0 で、手順ごとに1行', () => {
    const s = summarize([step('a', true), step('b', true)]);
    expect(s.exitCode).toBe(0);
    expect(s.lines).toEqual(['✔ a 1s', '✔ b 1s']);
  });

  it('1つでも落ちれば終了コード 1 で、落ちた手順の出力の末尾を出す', () => {
    const s = summarize([
      step('a', true, 1000, '通った出力'),
      step('b', false, 1000, '赤い出力\nもう1行'),
    ]);
    expect(s.exitCode).toBe(1);
    expect(s.lines).toContain('✘ b 1s');
    expect(s.lines).toContain('赤い出力');
    expect(s.lines).not.toContain('通った出力');
  });

  it('通った手順の出力にある「注意:」の行だけは出し、終了コードは 0 のままにする', () => {
    const out = '✔ ある → a.test.ts:1\n注意: 点検していない: a.test.ts\n';
    const s = summarize([step('a', true), step('check:trace', true, 1000, out)]);
    expect(s.exitCode).toBe(0);
    expect(s.lines.slice(2)).toEqual([
      '',
      '--- check:trace の注意 ---',
      '注意: 点検していない: a.test.ts',
    ]);
  });
});

describe('手順の並び', () => {
  it('既定は typecheck から check:docs と TODO の確認まで。trace は含めない', () => {
    const names = buildSteps({}).map((s: { name: string }) => s.name);
    expect(names).toEqual([
      'typecheck',
      'format:check',
      'test',
      'build',
      'check:docs',
      'check:todo',
    ]);
  });

  it('--issue があれば最後に check:trace を足す', () => {
    const steps = buildSteps({ issue: '18' });
    expect(steps.at(-1).name).toBe('check:trace');
    expect(steps.at(-1).args).toContain('18');
  });
});

describe('残った印の確認', () => {
  it('印のある行を、パスと行で返す', () => {
    const v = findTodoMarks([{ path: 'src/a.ts', content: `a\n// ${MARK}: 決める\n` }]);
    expect(v).toEqual([{ path: 'src/a.ts', line: 2 }]);
  });

  it('印がなければ空', () => {
    expect(findTodoMarks([{ path: 'src/a.ts', content: 'TODO だけ' }])).toEqual([]);
  });

  it('verify.mjs と、その確認のテストは除く', () => {
    const files = ['scripts/verify.mjs', 'test/verify.test.ts'].map((path) => ({
      path,
      content: MARK,
    }));
    expect(findTodoMarks(files)).toEqual([]);
  });

  it('src、scripts、test、spikes の .ts .tsx .mjs .js だけを集める', () => {
    const root = mkdtempSync(join(tmpdir(), 'verify-'));
    const put = (p: string) => {
      mkdirSync(join(root, p, '..'), { recursive: true });
      writeFileSync(join(root, p), MARK);
    };
    put('src/a.ts');
    put('src/client/view/g.tsx');
    put('scripts/b.mjs');
    put('spikes/s/gas/c.js');
    put('test/d.ts');
    put('docs/e.ts');
    put('src/f.md');
    put('node_modules/g/h.js');
    const paths = collectTodoFiles(root).map((f: { path: string }) => f.path);
    expect(paths.sort()).toEqual([
      'scripts/b.mjs',
      'spikes/s/gas/c.js',
      'src/a.ts',
      'src/client/view/g.tsx',
      'test/d.ts',
    ]);
  });
});

describe('コマンド check:todo', () => {
  const script = resolve(import.meta.dirname, '../scripts/verify.mjs');
  const rootWith = (content: string, file = 'src/a.ts') => {
    const root = mkdtempSync(join(tmpdir(), 'verify-'));
    mkdirSync(join(root, file, '..'), { recursive: true });
    writeFileSync(join(root, file), content);
    return root;
  };

  it('印が残っていれば終了コード 1 で場所を出す', () => {
    const r = spawnSync('node', [script, '--todo', '--root', rootWith(`// ${MARK}`)], {
      encoding: 'utf8',
    });
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('src/a.ts:1');
  });

  // #219
  it('シナリオ: 画面の部品に残った仮の実装の印を見つける', () => {
    const root = rootWith(`<p>\n  {/* ${MARK} */}\n</p>`, 'src/client/view/A.tsx');
    const r = spawnSync('node', [script, '--todo', '--root', root], { encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('src/client/view/A.tsx:2');
  });

  it('なければ終了コード 0', () => {
    const r = spawnSync('node', [script, '--todo', '--root', rootWith('const a = 1;')], {
      encoding: 'utf8',
    });
    expect(r.status).toBe(0);
  });
});

describe('--issue を複数取る', () => {
  it('--issue を並べても、コンマで区切っても、番号を全部読む', () => {
    expect(parseIssueArgs(['--issue', '112', '--issue', '113'])).toEqual(['112', '113']);
    expect(parseIssueArgs(['--issue', '112,113'])).toEqual(['112', '113']);
    expect(parseIssueArgs(['--issue', '1,2', '--issue', '3'])).toEqual(['1', '2', '3']);
  });

  it('重複は1つにし、--issue がなければ空（境界）', () => {
    expect(parseIssueArgs(['--issue', '5,5', '--issue', '5'])).toEqual(['5']);
    expect(parseIssueArgs(['--todo'])).toEqual([]);
  });

  it('番号でない値は誤りにする', () => {
    expect(() => parseIssueArgs(['--issue', 'abc'])).toThrow();
    expect(() => parseIssueArgs(['--issue'])).toThrow();
    expect(() => parseIssueArgs(['--issue', '1,,2'])).toThrow();
  });

  it('check:trace の手順に、番号をすべて渡す', () => {
    const step = buildSteps({ issues: ['112', '113'] }).at(-1);
    expect(step.name).toBe('check:trace');
    expect(step.args).toEqual(expect.arrayContaining(['112', '113']));
  });

  it('番号がなければ check:trace の手順を足さない（境界）', () => {
    const names = buildSteps({ issues: [] }).map((s: { name: string }) => s.name);
    expect(names).not.toContain('check:trace');
  });
});

describe('手順の行を終わりに繰り返さない', () => {
  it('手順の行を出さない指定では、行は落ちた手順の出力の末尾と終了コードだけになる', () => {
    const s = summarize([step('a', true), step('b', false, 1000, '赤い出力')], {
      stepLines: false,
    });
    expect(s.exitCode).toBe(1);
    expect(s.lines.filter((l: string) => /^[✔✘] /.test(l))).toEqual([]);
    expect(s.lines).toContain('赤い出力');
  });

  it('全部通れば、行は出さず終了コード 0', () => {
    const s = summarize([step('a', true)], { stepLines: false });
    expect(s.exitCode).toBe(0);
    expect(s.lines.filter((l: string) => /^[✔✘] /.test(l))).toEqual([]);
  });

  it('指定がなければ、これまでどおり手順の行を含む（境界）', () => {
    expect(summarize([step('a', true)]).lines).toEqual(['✔ a 1s']);
  });
});
