// #62 管理画面のビルド結果と、ローダーが返す HTML の確認テスト。
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { validateBundle } from '../src/loader/codec';
import { installGas } from './fakes/gas';

const root = resolve(import.meta.dirname, '..');
const html = readFileSync(resolve(root, 'dist/admin/index.html'), 'utf8');

describe('ビルド結果（管理画面）', () => {
  it('1つの HTML にまとまり、外のファイルを読まない', () => {
    expect(readdirSync(resolve(root, 'dist/admin'))).toEqual(['index.html']);
    expect(html).not.toMatch(/<script[^>]+src=/);
    expect(html).not.toMatch(/<link[^>]+href=/);
    expect(html).toContain('adminCall');
  });

  it('viewport の meta を書かない（モジュールの doGet が付ける）', () => {
    expect(html).not.toMatch(/<meta[^>]+viewport/);
  });

  it('手元のモックのデータを含まない', () => {
    for (const text of ['エチオピア', '佐藤', 'モック']) expect(html).not.toContain(text);
  });

  it('page=admin の doGet が、バンドルの admin をそのまま返し、シートの値を入れない', () => {
    const bundle = validateBundle(
      JSON.parse(readFileSync(resolve(root, 'dist/bundle/ouca-bundle.json'), 'utf8')),
    )!;
    const gas = installGas();
    gas.setUp(bundle);
    const context = vm.createContext({ ...gas.globals, console });
    vm.runInContext(readFileSync(resolve(root, 'dist/gas/Code.js'), 'utf8'), context);
    const page = vm.runInContext('doGet({ parameter: { page: "admin" } })', context) as {
      getContent(): string;
    };
    expect(page.getContent()).toBe(html);
  });
});

describe('管理画面のソース', () => {
  it('HTML として描画する書き方を使っていない', () => {
    const dir = resolve(root, 'src/client/admin');
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(
      (f) => /\.tsx?$/.test(f) && !f.includes('.test.'),
    );
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      expect(readFileSync(resolve(dir, file), 'utf8'), file).not.toMatch(
        /dangerouslySetInnerHTML|innerHTML/,
      );
    }
  });
});
