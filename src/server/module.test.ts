// T4-0 のモジュール（docs/to-be/spec/loader.md §6.2）。F13。
// 欄は src/server/module.ts の export。T4-0 は doGet、adminOps、uploadOps だけを持つ。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installGas } from '../../test/fakes/gas';
import type { ModuleContext } from '../loader/contract';
import { formatVersionLabel } from '../shared/version';
import * as mod from './module';

afterEach(() => {
  vi.unstubAllGlobals();
});

const ctxWith = (files: Record<string, string | null>, systemVersion = '1.2.3'): ModuleContext =>
  ({
    spreadsheet: {} as GoogleAppsScript.Spreadsheet.Spreadsheet,
    systemVersion,
    usingInitialCode: false,
    readFile: (name: string) => files[name] ?? null,
  }) as ModuleContext;

describe('F13 モジュール doGet', () => {
  it('F13 ctx.readFile("index") の HTML を返し、題名は OUCA <版の表示>', () => {
    installGas();
    const page = mod.doGet(ctxWith({ index: '<p>hello</p>' }, '2.0.1'), {}) as any;
    expect(page.getContent()).toBe('<p>hello</p>');
    expect(page.getTitle()).toBe(`OUCA ${formatVersionLabel('2.0.1')}`);
  });

  it('F13 readFile("index") が null なら例外を投げる（ローダーが「ページを表示できない」にする）', () => {
    installGas();
    // 同じ関数が、index があれば返し、なければ投げる（どんな例外でも通るテストにしない）
    expect((mod.doGet(ctxWith({ index: 'x' }), {}) as any).getContent()).toBe('x');
    expect(() => mod.doGet(ctxWith({}), {})).toThrow();
  });

  it('F13 e がなくても動く', () => {
    installGas();
    expect((mod.doGet(ctxWith({ index: 'x' })) as any).getContent()).toBe('x');
  });
});

describe('F13 モジュールの欄', () => {
  it('F13 adminOps と uploadOps は空の配列', () => {
    expect(mod.adminOps).toEqual([]);
    expect(mod.uploadOps).toEqual([]);
  });

  it('F13 api、admin、upload、menu、timer の欄を持たない（doGet、adminOps、uploadOps だけ）', () => {
    expect(Object.keys(mod).sort()).toEqual(['adminOps', 'doGet', 'uploadOps']);
    for (const name of ['api', 'admin', 'upload', 'menu', 'timer']) {
      expect(name in mod, name).toBe(false);
    }
  });
});
