// T4-0 のモジュール（docs/to-be/spec/loader.md §6.2）。F13。
// 欄は src/server/module.ts の export。T4-0 は doGet、adminOps、uploadOps だけを持つ。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installGas } from '../../test/fakes/gas';
import { bookWith, eightBeans } from '../../test/helpers/publish-book';
import { ctxOf, seedRandom } from '../../test/helpers/sheet-book';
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

  it('F13 api、admin、upload、timer の欄を持たない（doGet、adminOps、uploadOps と、T4-1 の setup、T4-2 の menu だけ）', () => {
    expect(Object.keys(mod).sort()).toEqual(['adminOps', 'doGet', 'menu', 'setup', 'uploadOps']);
    for (const name of ['api', 'admin', 'upload', 'timer']) {
      expect(name in mod, name).toBe(false);
    }
  });
});

describe('T4-2 モジュールの menu', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('menu(ctx, "publish") は、今の時刻（日本時間）と乱数からメニューのバージョンと公開日時を作って公開する', () => {
    const gas = bookWith(eightBeans());
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-19T00:30:15Z'));
    seedRandom();
    mod.menu(ctxOf(), 'publish');
    expect(gas.toasts).toEqual(['8種類を公開しました']);
    expect(gas.tab('_公開データ')!.display(1, 2)).toMatch(/^20261219-093015-[0-9a-z]{4}$/);
    expect(gas.tab('_公開データ')!.display(1, 3)).toBe('2026-12-19T09:30:15+09:00');
  });

  it('menu(ctx, "export") は、T4-6 が作るまで、知らない action と同じく例外にする', () => {
    installGas();
    expect(() => mod.menu(ctxWith({}), 'export')).toThrow();
    expect(() => mod.menu(ctxWith({}), 'unknown' as 'publish')).toThrow();
  });
});
