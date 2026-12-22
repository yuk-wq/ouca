// Issue #198（Issue に結び付かず名前を点検していないテストのファイルを知らせる）のテスト。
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

const issueBody = (scenarios: string) =>
  `## 要件\n\n\`\`\`gherkin\n機能: 注文\n${scenarios}\n\`\`\`\n`;
const body = issueBody('  シナリオ: ある');
const linked: FileEntry = {
  path: 'linked.test.ts',
  content: "// #162\nit('シナリオ: ある', () => {});",
};
const unlinked: FileEntry = {
  path: 'unlinked.test.ts',
  content:
    "// 番号のない説明\nit('シナリオ: ある', () => {});\nit('シナリオ: ある（境界）', () => {});",
};
const NOTICE = '結び付けがないので名前を点検していない: unlinked.test.ts';

const noticesOf = (files: FileEntry[], issue: number | undefined = 162): string[] =>
  evaluateTrace(body, files, { issue }).notices;

describe('シナリオ: Issue に結び付かないテストのファイルを注意として知らせる', () => {
  it('要件のシナリオの名前を書いた、番号のないファイルを、ファイルごとに1回だけ出す', () => {
    expect(noticesOf([linked, unlinked])).toEqual([NOTICE]);
  });

  it('1 行目に番号が 2 つ以上あり、直前コメントのないファイルも出す（境界）', () => {
    const content = "// #162、#130 のテスト。\nit('シナリオ: ある', () => {});";
    expect(noticesOf([{ path: 'unlinked.test.ts', content }])).toEqual([NOTICE]);
  });

  it('evaluatePr は、Issue ごとに注意を返し、違反には数えない', () => {
    const r = evaluatePr({
      prBody: 'Closes #162\n',
      issues: [{ number: 162, body }],
      files: [linked, unlinked],
      templateText: '',
    });
    expect(r.issues[0].notices).toEqual([NOTICE]);
    expect(r.violations).toEqual([]);
  });
});

describe('シナリオ: 注意だけなら終了コードを変えない', () => {
  const runCli = (files: FileEntry[], prBody?: string) => {
    const root = mkdtempSync(join(tmpdir(), 'trace-notice-'));
    mkdirSync(join(root, 'bin'));
    mkdirSync(join(root, 'test'));
    mkdirSync(join(root, '.github'));
    writeFileSync(join(root, 'bin/gh'), '#!/bin/sh\nprintf \'%s\' "$FAKE_ISSUE_BODY"\n');
    chmodSync(join(root, 'bin/gh'), 0o755);
    writeFileSync(join(root, '.github/pull_request_template.md'), '');
    for (const f of files) writeFileSync(join(root, 'test', f.path), f.content);
    const args = ['162'];
    if (prBody !== undefined) {
      writeFileSync(join(root, 'pr.md'), prBody);
      args.splice(0, 1, '--pr-body', join(root, 'pr.md'));
    }
    const script = resolve(import.meta.dirname, '../scripts/check-trace.mjs');
    return spawnSync('node', [script, ...args, '--root', root], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${join(root, 'bin')}:${process.env.PATH ?? ''}`,
        FAKE_ISSUE_BODY: body,
      },
    });
  };
  const line = '注意: 結び付けがないので名前を点検していない: test/unlinked.test.ts';

  it('番号を指定した実行は、注意の行を出して終了コード 0', () => {
    const r = runCli([unlinked]);
    expect(r.stdout).toContain(line);
    expect(r.status).toBe(0);
  });

  it('--pr-body の実行も、注意の行を出して終了コード 0', () => {
    const r = runCli([unlinked], 'Closes #162\n');
    expect(r.stdout).toContain(line);
    expect(r.status).toBe(0);
  });
});

describe('シナリオ: 結び付いたテストだけなら注意を出さない', () => {
  it('1 行目か直前コメントで、どれかの Issue に結び付いていれば出さない', () => {
    const files = [
      linked,
      { path: 'other.test.ts', content: "// #200\nit('シナリオ: ある', () => {});" },
      { path: 'marked.test.ts', content: "// 説明\n// #162\nit('シナリオ: ある', () => {});" },
    ];
    expect(noticesOf(files)).toEqual([]);
  });

  it('番号のないファイルでも、この Issue の要件にない名前だけなら出さない（境界）', () => {
    const content = "it('シナリオ: ほかの Issue の確認', () => {});";
    expect(noticesOf([linked, { path: 'unlinked.test.ts', content }])).toEqual([]);
  });

  it('Issue の番号を渡さないときは出さない（境界）', () => {
    expect(evaluateTrace(body, [unlinked]).notices).toEqual([]);
  });
});
