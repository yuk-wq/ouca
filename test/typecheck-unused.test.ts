import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const repo = resolve(import.meta.dirname, '..');
const tsc = join(repo, 'node_modules/.bin/tsc');

const tempDirs: string[] = [];
afterAll(() => {
  for (const d of tempDirs) rmSync(d, { recursive: true, force: true });
});

// tsconfig.base.json を extends する仮のフォルダに、ファイルを置いて tsc を動かす
function typecheck(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'unused-'));
  tempDirs.push(dir);
  writeFileSync(
    join(dir, 'tsconfig.json'),
    JSON.stringify({ extends: join(repo, 'tsconfig.base.json'), include: ['*.ts'] }),
  );
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return spawnSync(tsc, ['-p', dir], { encoding: 'utf8' });
}

describe('シナリオ: 自分の変更で使われなくなった名前が残ると、型の確認で落ちる', () => {
  it('使われない変数の場所を出して、終了コード 0 以外で終わる', () => {
    const r = typecheck({
      'local.ts': [
        'export function total(a: number): number {',
        '  const leftover = a * 2;',
        '  return a;',
        '}',
        '',
      ].join('\n'),
    });
    expect(r.status).not.toBe(0);
    expect(r.stdout).toContain('local.ts(2,');
    expect(r.stdout).toContain('leftover');
  });

  it('使われない引数の場所を出して、終了コード 0 以外で終わる', () => {
    const r = typecheck({
      'param.ts': [
        'export function pick(a: number,',
        '  unusedArg: string): number {',
        '  return a;',
        '}',
        '',
      ].join('\n'),
    });
    expect(r.status).not.toBe(0);
    expect(r.stdout).toContain('param.ts(2,');
    expect(r.stdout).toContain('unusedArg');
  });

  it('両方があれば、両方の場所を出す', () => {
    const r = typecheck({
      'both.ts': [
        'export function f(a: number, b: number): number {',
        '  const x = 1;',
        '  return a;',
        '}',
        '',
      ].join('\n'),
    });
    expect(r.status).not.toBe(0);
    expect(r.stdout).toContain('both.ts(1,');
    expect(r.stdout).toContain('both.ts(2,');
  });

  it('使われる名前だけのファイルは通る（境界）', () => {
    const r = typecheck({
      'ok.ts': [
        'export function f(a: number, b: number): number {',
        '  const x = a + b;',
        '  return x;',
        '}',
        '',
      ].join('\n'),
    });
    expect(r.stdout).toBe('');
    expect(r.status).toBe(0);
  });

  it('「_」で始まる引数は、使わなくても通る（境界）', () => {
    const r = typecheck({
      'under.ts': [
        'export function f(_a: number, b: number): number {',
        '  return b;',
        '}',
        '',
      ].join('\n'),
    });
    expect(r.stdout).toBe('');
    expect(r.status).toBe(0);
  });

  it('npm run typecheck の対象は、どれも未使用の変数と引数を検出する設定になっている', () => {
    const script: string = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')).scripts
      .typecheck;
    const targets = [...script.matchAll(/tsc\s+-p\s+(\S+)/g)].map((m) => m[1]!);
    expect(targets.length).toBeGreaterThan(0);
    for (const target of targets) {
      const r = spawnSync(tsc, ['-p', join(repo, target), '--showConfig'], {
        encoding: 'utf8',
        cwd: repo,
      });
      expect(r.status, target).toBe(0);
      const opts = JSON.parse(r.stdout).compilerOptions;
      expect(opts.noUnusedLocals, `${target} の noUnusedLocals`).toBe(true);
      expect(opts.noUnusedParameters, `${target} の noUnusedParameters`).toBe(true);
    }
  });
});
