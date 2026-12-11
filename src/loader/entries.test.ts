// 入口の横断の決まり（docs/to-be/spec/loader.md §4、§7 の共通の決まり）。F2〜F4 の確認。
// プロパティの読み方（D7）、getProperties が例外のときの入口ごとの結果、getUi を呼ばない入口。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { THROWING_CODE, installGas, postEvent, type Gas } from '../../test/fakes/gas';
import {
  FULL_MODULE,
  V,
  adminJson,
  parse,
  parseOutput,
  setUpWith,
} from '../../test/fakes/loader-helpers';
import * as loader from './main';
import { LOADER_TEXTS } from './texts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const TRIGGER = 'trigger-1';
type Run = [name: string, run: () => unknown];

/** 13の入口を、1つずつ呼ぶ関数にする（onOpen は本物の e.source、onTimer_ は一致する triggerUid） */
function entries(gas: Gas): Run[] {
  const source = gas.globals.SpreadsheetApp.getActive();
  return [
    ['doGet', () => loader.doGet({})],
    ['doPost', () => loader.doPost(postEvent({ op: 'getCatalog' }))],
    ['getCatalog', () => loader.getCatalog()],
    ['placeOrder', () => loader.placeOrder('{"op":"placeOrder"}')],
    ['adminCall', () => loader.adminCall(adminJson('getHome'))],
    ['adminUpload', () => loader.adminUpload({ op: 'uploadPhoto', systemVersion: V })],
    ['onOpen', () => loader.onOpen({ source })],
    ['menuPublish_', () => loader.menuPublish_()],
    ['menuUpdate_', () => loader.menuUpdate_()],
    ['menuRollback_', () => loader.menuRollback_()],
    ['menuExport_', () => loader.menuExport_()],
    ['menuSetup_', () => loader.menuSetup_()],
    ['onTimer_', () => loader.onTimer_({ triggerUid: TRIGGER })],
  ];
}

const ENTRY_NAMES = [
  'doGet',
  'doPost',
  'getCatalog',
  'placeOrder',
  'adminCall',
  'adminUpload',
  'onOpen',
  'menuPublish_',
  'menuUpdate_',
  'menuRollback_',
  'menuExport_',
  'menuSetup_',
  'onTimer_',
];

const ready = () => {
  const gas = installGas({ triggerIds: [TRIGGER] });
  setUpWith(gas, FULL_MODULE);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  return gas;
};

describe('D7 13の入口すべてで、プロパティは getProperties の1回で読む', () => {
  for (const name of ENTRY_NAMES) {
    it(`D7 ${name}: getProperty は0回、getProperties は1回（menuSetup_ だけ1回以下）`, () => {
      vi.unstubAllGlobals();
      const gas = ready();
      const run = entries(gas).find(([n]) => n === name)![1];
      gas.resetRecords();
      run();
      expect(gas.getPropertyCalls).toBe(0);
      if (name === 'menuSetup_') expect(gas.getPropertiesCalls).toBeLessThanOrEqual(1);
      else expect(gas.getPropertiesCalls).toBe(1);
    });
  }
});

describe('F3 getProperties が例外のときの入口ごとの結果', () => {
  const broken = () => {
    const gas = ready();
    gas.resetRecords();
    gas.config.getPropertiesThrows = true;
    return gas;
  };

  it('F3 doGet は「ページを表示できない」の文のページ（DEFAULT、題名 OUCA）', () => {
    const gas = broken();
    const page = loader.doGet({}) as any;
    expect(page.getContent()).toContain(LOADER_TEXTS.pageUnavailable);
    expect(page.getTitle()).toBe('OUCA');
    expect(page.xFrameModes.at(-1)).toBe('DEFAULT');
    expect(gas.hook.evals).toBe(0);
  });

  it('F3 doPost、getCatalog、placeOrder は FAILED で、systemVersion は null', () => {
    broken();
    expect(parseOutput(loader.doPost(postEvent({ op: 'getCatalog' })))).toMatchObject({
      ok: false,
      code: 'FAILED',
      systemVersion: null,
    });
    expect(parse(loader.getCatalog())).toMatchObject({ code: 'FAILED', systemVersion: null });
    expect(parse(loader.placeOrder('{"op":"placeOrder"}'))).toMatchObject({
      code: 'FAILED',
      systemVersion: null,
    });
  });

  it('F3 adminCall、adminUpload は FAILED', () => {
    broken();
    expect(parse(loader.adminCall(adminJson('getHome')))).toMatchObject({ code: 'FAILED' });
    expect(parse(loader.adminUpload({ op: 'uploadPhoto', systemVersion: V }))).toMatchObject({
      code: 'FAILED',
    });
  });

  it('F3 メニューの5つは「操作を完了できなかった」のダイアログだけ（例外を投げない）', () => {
    for (const fn of [
      'menuPublish_',
      'menuUpdate_',
      'menuRollback_',
      'menuExport_',
      'menuSetup_',
    ] as const) {
      vi.unstubAllGlobals();
      const gas = broken();
      expect(() => loader[fn](), fn).not.toThrow();
      expect(gas.alerts, fn).toEqual([LOADER_TEXTS.menuFailed]);
    }
  });

  it('F3 onOpen は全部の項目のメニューを作る', () => {
    const gas = broken();
    loader.onOpen({ source: gas.globals.SpreadsheetApp.getActive() });
    expect(gas.addedMenus()).toHaveLength(1);
    expect(gas.addedMenus()[0]!.items).toHaveLength(6);
  });

  it('F3 onTimer_ は例外を投げず、timer を呼ばず、ログを出す（@ を含まない）', () => {
    const gas = broken();
    expect(() => loader.onTimer_({ triggerUid: TRIGGER })).not.toThrow();
    expect(gas.moduleCalls('timer')).toHaveLength(0);
    const spy = vi.mocked(console.error);
    expect(spy).toHaveBeenCalled();
    expect(spy.mock.calls.flat().join(' ')).not.toContain('@');
  });
});

describe('F4 getUi を呼ぶのは onOpen とメニューの操作だけ', () => {
  const webEntries = [
    'doGet',
    'doPost',
    'getCatalog',
    'placeOrder',
    'adminCall',
    'adminUpload',
    'onTimer_',
  ];
  const paths: [string, () => Gas][] = [
    ['成功', () => ready()],
    [
      '拒否（初期設定の前）',
      () => {
        const gas = installGas({ triggerIds: [TRIGGER] });
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        return gas;
      },
    ],
    [
      '拒否（所有アカウント認証が通らない）',
      () => {
        const gas = ready();
        gas.config.activeEmail = '';
        return gas;
      },
    ],
    [
      '失敗（モジュールの評価が例外）',
      () => {
        const gas = installGas({ triggerIds: [TRIGGER] });
        setUpWith(gas, THROWING_CODE);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        return gas;
      },
    ],
    [
      '失敗（getProperties が例外）',
      () => {
        const gas = ready();
        gas.config.getPropertiesThrows = true;
        return gas;
      },
    ],
    [
      '失敗（getActive が null）',
      () => {
        const gas = ready();
        gas.config.hasActive = false;
        return gas;
      },
    ],
  ];
  for (const [pathName, make] of paths) {
    for (const entry of webEntries) {
      it(`F4 ${pathName}でも ${entry} は getUi を呼ばない`, () => {
        const gas = make();
        gas.resetRecords();
        const run = entries(gas).find(([n]) => n === entry)![1];
        run();
        expect(gas.getUiCalls).toBe(0);
      });
    }
  }
});
