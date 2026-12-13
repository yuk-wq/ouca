import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import { TEST_INCLUDE } from './scripts/test-files.mjs';

const { version } = JSON.parse(
  readFileSync(resolve(import.meta.dirname, 'package.json'), 'utf8'),
) as {
  version: string;
};

// ローダーに埋め込む初期のコード（本番は dist/bundle/ouca-bundle.json。テストは見分けの付く小さなバンドル）
const initialBundle = readFileSync(
  resolve(import.meta.dirname, 'test/fixtures/initial-bundle.json'),
  'utf8',
);

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __OUCA_INITIAL_BUNDLE__: JSON.stringify(initialBundle),
  },
  test: {
    include: TEST_INCLUDE,
    globalSetup: ['test/global-setup.ts'],
  },
});
