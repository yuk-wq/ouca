// 管理画面のビルドの設定（docs/to-be/design.md §4.5）。JavaScript と CSS を1つの HTML にまとめ、バンドルの admin に入れる。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const { version } = JSON.parse(
  readFileSync(resolve(import.meta.dirname, 'package.json'), 'utf8'),
) as {
  version: string;
};

export default defineConfig({
  root: resolve(import.meta.dirname, 'src/client/admin'),
  plugins: [preact(), viteSingleFile()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  build: {
    outDir: resolve(import.meta.dirname, 'dist/admin'),
    emptyOutDir: true,
    target: 'es2020',
  },
});
