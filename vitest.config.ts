import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import preact from '@preact/preset-vite';
import { defineConfig } from 'vitest/config';
import { TEST_INCLUDE } from './scripts/test-files.mjs';

const { version } = JSON.parse(
  readFileSync(resolve(import.meta.dirname, 'package.json'), 'utf8'),
) as {
  version: string;
};

export default defineConfig({
  plugins: [preact()],
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  test: {
    include: TEST_INCLUDE,
    globalSetup: ['test/global-setup.ts'],
    silent: 'passed-only',
  },
});
