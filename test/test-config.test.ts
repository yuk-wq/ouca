import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import spikesConfig from '../vitest.spikes.config';
import { TEST_INCLUDE, SPIKE_TEST_INCLUDE, isTestFile } from '../scripts/test-files.mjs';

const root = resolve(import.meta.dirname, '..');
const read = (path: string): string => readFileSync(resolve(root, path), 'utf8');

describe('シナリオ: 完了済みの技術検証が通常のテストから外れ、専用コマンドで実行できる', () => {
  it('通常のテスト範囲に spikes/ を含めず、技術検証専用の一覧に分ける', () => {
    expect(TEST_INCLUDE).toEqual([
      'src/**/*.test.ts',
      'src/**/*.test.tsx',
      'test/**/*.test.ts',
      'test/**/*.test.tsx',
    ]);
    expect(SPIKE_TEST_INCLUDE).toEqual(['spikes/*/test/**/*.test.ts']);
    expect(isTestFile('src/a/b.test.ts')).toBe(true);
    expect(isTestFile('src/a/b.test.tsx')).toBe(true);
    expect(isTestFile('test/a/b.test.ts')).toBe(true);
    expect(isTestFile('test/a/b.test.tsx')).toBe(true);
    expect(isTestFile('spikes/s/test/x.test.ts')).toBe(false);
  });

  it('技術検証専用の Vitest 設定と npm run test:spikes がある', () => {
    const spikesConfigPath = resolve(root, 'vitest.spikes.config.ts');
    expect(existsSync(spikesConfigPath)).toBe(true);
    const spikesCfg = readFileSync(spikesConfigPath, 'utf8');
    expect(spikesConfig.test?.include).toEqual(SPIKE_TEST_INCLUDE);
    expect(spikesCfg).toContain("silent: 'passed-only'");

    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    expect(pkg.scripts['test:spikes']).toContain('vitest.spikes.config.ts');

    const tsconfig = JSON.parse(read('tsconfig.tooling.json')) as { include: string[] };
    expect(tsconfig.include).toContain('vitest.spikes.config.ts');
  });
});

describe('シナリオ: 書式チェックと Vitest の成功テスト出力が最小化される', () => {
  it('vitest.config.ts が TEST_INCLUDE と silent: passed-only を使う', () => {
    const cfg = read('vitest.config.ts');
    expect(cfg).toContain('TEST_INCLUDE');
    expect(cfg).toContain("silent: 'passed-only'");
  });

  it('format:check に --log-level warn が付いている', () => {
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    expect(pkg.scripts['format:check']).toContain('--log-level warn');
  });
});
