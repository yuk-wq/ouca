// T4-3（#28）。doGet の page=recovery は、スプレッドシートを開く前に、ローダーの中の復旧用のページを返す（docs/to-be/spec/loader.md §7.1）。
// 復旧用のページの中身と文言は T4-9（#61）。ここでは、選ばれることと、何も開かないことだけを確かめる。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installGas } from '../../test/fakes/gas';
import { setUpWith } from '../../test/fakes/loader-helpers';
import { DO_GET_PAGE } from '../shared/admin-api';
import * as loader from './main';
import { LOADER_TEXTS } from './texts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Page = {
  getContent(): string;
  getTitle(): string;
  xFrameModes: string[];
  metaTags: unknown[];
};
const recovery = (extra: Record<string, string> = {}) =>
  loader.doGet({ parameter: { [DO_GET_PAGE.param]: DO_GET_PAGE.recovery, ...extra } }) as Page;

describe('シナリオ: 引数で復旧用のページが選ばれ、シートを開かずモジュールを読み込まない', () => {
  it('初期設定が済んだ状態で、ローダーの復旧用のページ（題名 OUCA、DEFAULT）を返し、シートも、プロパティも、モジュールも開かない', () => {
    const gas = installGas();
    setUpWith(gas);
    gas.resetRecords();
    const page = recovery();
    expect(page.getContent()).toContain('復旧用のページ');
    expect(page.getTitle()).toBe('OUCA');
    expect(page.xFrameModes.at(-1)).toBe('DEFAULT');
    expect(gas.openedIds).toEqual([]);
    expect(gas.sheetTouches).toEqual([]);
    expect(gas.getPropertiesCalls).toBe(0);
    expect(gas.getPropertyCalls).toBe(0);
    expect(gas.hook.evals).toBe(0);
    expect(gas.moduleCalls('doGet')).toEqual([]);
  });

  it('初期設定が済んでいない、保存した ID で開けない、システムを読み込めない状態でも、同じページを返す（固定の文のページにならない）', () => {
    const states: ((gas: ReturnType<typeof installGas>) => void)[] = [
      (gas) => gas.deleteProperty('OUCA_L_SPREADSHEET_ID'),
      (gas) => {
        gas.config.openable = false;
      },
      (gas) => {
        gas.config.getPropertiesThrows = true;
      },
      (gas) => gas.setPointer({ slot: 'A', id: 'id-a', prev: null }),
    ];
    for (const apply of states) {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const gas = installGas();
      setUpWith(gas);
      apply(gas);
      const page = recovery();
      expect(page.getContent()).toContain('復旧用のページ');
      for (const text of [
        LOADER_TEXTS.pageNotSetUp,
        LOADER_TEXTS.pageUnavailable,
        LOADER_TEXTS.pageCodeUnreadable,
      ]) {
        expect(page.getContent()).not.toContain(text);
      }
      vi.unstubAllGlobals();
    }
  });
});

describe('シナリオ: 管理画面と復旧用のページの HTML にシートの値が入らない', () => {
  it('復旧用のページに、スプレッドシートの ID、メールアドレス、シートの値が入らない', () => {
    const gas = installGas();
    setUpWith(gas);
    gas.addTab('秘密', [['secret-value@example.com']]);
    const html = recovery().getContent();
    expect(html).not.toContain(gas.spreadsheetId);
    expect(html).not.toContain('secret-value');
    expect(html).not.toContain('@');
  });
});

describe('シナリオ: 引数で変わるのは返す HTML だけで、操作は始まらない', () => {
  it('page=recovery に op=publish などを付けても、何も開かず、書かず、ロックを取らない', () => {
    const gas = installGas();
    setUpWith(gas);
    gas.resetRecords();
    recovery({ op: 'publish', action: 'export' });
    expect(gas.sheetTouches).toEqual([]);
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
    expect(gas.cachePuts).toEqual([]);
    expect(gas.propertyWrites).toEqual([]);
  });
});

describe('シナリオ: ページの縮みを防ぐ viewport を addMetaTag で付ける', () => {
  const VIEWPORT = { name: 'viewport', content: 'width=device-width, initial-scale=1' };
  it('復旧用のページと、固定の文のページは addMetaTag で viewport を付け、HTML の文字には meta viewport を書かない', () => {
    const gas = installGas();
    setUpWith(gas);
    const recoveryPage = recovery();
    gas.deleteProperty('OUCA_L_SPREADSHEET_ID');
    const fixed = loader.doGet({}) as Page;
    expect(fixed.getContent()).toContain(LOADER_TEXTS.pageNotSetUp);
    for (const page of [recoveryPage, fixed]) {
      expect(page.metaTags).toEqual([VIEWPORT]);
      expect(page.getContent()).not.toMatch(/<meta[^>]*name="viewport"/);
    }
  });
});

describe('復旧用のページを作る処理が例外のとき', () => {
  it('doGet は例外を投げず、「ページを表示できない」固定の文のページを返す（入口の中身を1つの try で囲む。loader.md §7）', () => {
    const gas = installGas();
    setUpWith(gas);
    const create = HtmlService.createHtmlOutput.bind(HtmlService);
    vi.spyOn(HtmlService, 'createHtmlOutput').mockImplementation(((html?: string) => {
      if (String(html).includes('復旧用のページ')) throw new Error('boom');
      return create(html as string);
    }) as typeof HtmlService.createHtmlOutput);
    const page = recovery();
    expect(page.getContent()).toContain(LOADER_TEXTS.pageUnavailable);
  });
});
