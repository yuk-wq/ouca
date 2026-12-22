// 「OUCA ▸ 初期設定」（menuSetup_）の、ローダーに置く部分（docs/to-be/spec/loader.md §14.2〜§14.7）。GAS のテストダブルでテストする。
// モジュールの setup は、呼ばれたことを記録するだけの偽のコードにする（定義に合わせる処理の中身は src/server/ のテスト）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  installGas,
  makeBundle,
  moduleSource,
  type Gas,
  type GasOptions,
} from '../../test/fakes/gas';
import { AUTH_FAILURES } from '../../test/fakes/loader-helpers';
import { encodePointer, encodeSlot, parseSlotHeader, type Bundle } from './codec';
import * as loader from './main';
import { SETUP_CHECK_TABS } from './setup-tabs';
import { LOADER_TEXTS } from './texts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const SETUP_MODULE = moduleSource({ setup: '() => undefined' });
const release = (version = '1.5.0', code = SETUP_MODULE): Bundle => makeBundle({ version, code });
const ACTIVE = 'OUCA_L_ACTIVE_BUNDLE';
const SS_ID = 'OUCA_L_SPREADSHEET_ID';
const EXEC = 'https://script.google.com/macros/s/AKfycbx-_1/exec';

/** 空のスプレッドシート（既定の「シート1」だけ）。スプレッドシートの ID のプロパティも、ない */
function emptyBook(version = '1.5.0', options: GasOptions = {}): Gas {
  const gas = installGas({ savedId: false, ...options });
  gas.addTab('シート1');
  gas.config.fetchResponse = { code: 200, body: JSON.stringify(release(version)) };
  return gas;
}
/** テンプレートのコピー（判定に含むタブがすべてある。_コード、_公開の履歴、_記録 はない） */
function copyBook(version = '1.5.0', options: GasOptions = {}): Gas {
  const gas = installGas({ savedId: false, ...options });
  for (const name of SETUP_CHECK_TABS) gas.addTab(name, [[`${name}の見出し`]]);
  gas.config.fetchResponse = { code: 200, body: JSON.stringify(release(version)) };
  return gas;
}
const press = () => loader.menuSetup_();
const quietErrors = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);
const prop = (gas: Gas) => JSON.parse(gas.properties()[ACTIVE]!) as Record<string, unknown>;
const slotId = (gas: Gas, slot: 'A' | 'B') => parseSlotHeader(gas.readColumn(slot)[0])?.id;
const setupCalls = (gas: Gas) => gas.moduleCalls('setup');

describe('シナリオ: 空のスプレッドシートでは、稼働バンドルの指定が両方に書かれ、最新のリリースのバンドルが A に保存される', () => {
  const NAME =
    'シナリオ: 空のスプレッドシートでは、稼働バンドルの指定が両方に書かれ、最新のリリースのバンドルが A に保存される';

  it(`${NAME}（最新のリリースを1回取得し、A に保存して、プロパティと C1 の両方に、A を指す指定を書く）`, () => {
    const gas = emptyBook('1.5.0');
    press();
    expect(gas.fetchCalls).toHaveLength(1);
    const id = slotId(gas, 'A')!;
    expect(gas.readColumn('A')).toEqual(encodeSlot(release('1.5.0'), id));
    expect(prop(gas)).toEqual({ slot: 'A', id, prev: null });
    expect(gas.readPointerCell()).toBe(`|${encodePointer({ slot: 'A', id, prev: null })}`);
  });

  it(`${NAME}（スプレッドシートの ID も、プロパティに保存する）`, () => {
    const gas = emptyBook();
    press();
    expect(gas.properties()[SS_ID]).toBe(gas.spreadsheetId);
  });

  it(`${NAME}（書く順は、取得、保存場所 A、プロパティの指定、C1、スプレッドシートの ID、モジュールの setup）`, () => {
    const gas = emptyBook();
    press();
    const at = (pattern: RegExp) => gas.events.findIndex((e) => pattern.test(e));
    const order = [
      at(/^fetch$/),
      at(/^sheet:_コード:setValues:A/),
      at(new RegExp(`^prop:set:${ACTIVE}$`)),
      at(/^sheet:_コード:setValues?:C1$/),
      at(new RegExp(`^prop:set:${SS_ID}$`)),
      at(/^module:setup$/),
    ];
    expect(order.every((n) => n >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it(`${NAME}（_コード がなければ作る。一番後ろにあり、隠し、警告つきで保護されている）`, () => {
    const gas = emptyBook();
    press();
    expect(gas.tabNames()).toEqual(['シート1', '_コード']);
    expect(gas.tab('_コード')!.hidden).toBe(true);
    expect(gas.tab('_コード')!.protections).toMatchObject([{ scope: 'sheet', warningOnly: true }]);
  });

  it(`${NAME}（ローダーの部分の後に、保存した A のモジュールの setup が1回呼ばれる。引数は、getActive のスプレッドシートと、そのバンドルのバージョンと readFile）`, () => {
    const gas = emptyBook('1.5.0');
    press();
    expect(setupCalls(gas)).toHaveLength(1);
    const ctx = setupCalls(gas)[0]!.args[0] as {
      spreadsheet: { via: string };
      systemVersion: string;
      readFile(name: string): string | null;
    };
    expect(ctx.spreadsheet.via).toBe('getActive');
    expect(ctx.systemVersion).toBe('1.5.0');
    expect(ctx.readFile('index')).toBe('<p>index</p>');
  });

  it(`${NAME}（setup が済んだ後に、/exec の URL を貼る欄を出す。題名と文は固定の文で、ボタンは OK とキャンセル）`, () => {
    const gas = emptyBook();
    press();
    expect(gas.prompts).toEqual([
      {
        title: LOADER_TEXTS.setupPromptTitle,
        text: LOADER_TEXTS.setupPromptText,
        buttons: 'OK_CANCEL',
      },
    ]);
  });

  it(`${NAME}（_コード だけがあって、読める保存場所を指す指定があるときは、判定に含むタブがないので空。取得せず、その指定のまま）`, () => {
    const gas = emptyBook();
    const { id } = gas.setUp(release('1.0.0'));
    gas.deleteProperty(SS_ID);
    gas.resetRecords();
    press();
    expect(gas.fetchCalls).toEqual([]);
    expect(prop(gas)).toEqual({ slot: 'A', id, prev: null });
    expect(setupCalls(gas)).toHaveLength(1);
  });
});

describe('シナリオ: 初期設定はトリガーを作らない', () => {
  it.each([
    ['空のスプレッドシート', () => emptyBook()],
    ['テンプレートのコピー', () => copyBook()],
  ])('シナリオ: 初期設定はトリガーを作らない（%s）', (_name, make) => {
    const gas = make();
    gas.putSlot('A', release(), 'id-a');
    press();
    expect(gas.newTriggerCalls).toEqual([]);
  });
});

describe('シナリオ: テンプレートのコピーでは、稼働バンドルの指定だけが作られる', () => {
  const NAME = 'シナリオ: テンプレートのコピーでは、稼働バンドルの指定だけが作られる';

  it(`${NAME}（稼働バンドルの指定が作られ、スプレッドシートの ID が保存され、モジュールの setup が呼ばれる）`, () => {
    const gas = copyBook('1.5.0');
    gas.putSlot('A', release('1.5.0'), 'id-a');
    press();
    expect(prop(gas)).toEqual({ slot: 'A', id: 'id-a', prev: null });
    expect(gas.properties()[SS_ID]).toBe(gas.spreadsheetId);
    expect(setupCalls(gas)).toHaveLength(1);
    expect(gas.fetchCalls).toEqual([]);
  });

  it(`${NAME}（どのタブも作らず消さず、_コード 以外のどのセルも変えない）`, () => {
    const gas = copyBook();
    gas.putSlot('A', release(), 'id-a');
    const before = gas.snapshot(['_コード']).tabs;
    const tabsBefore = gas.tabNames();
    gas.resetRecords();
    press();
    expect(gas.snapshot(['_コード']).tabs).toEqual(before);
    expect(gas.tabNames()).toEqual(tabsBefore);
    expect(gas.sheetWrites.filter((w) => /^(insertSheet|deleteSheet)/.test(w))).toEqual([]);
    expect(gas.writtenValues.filter((w) => w.tab !== '_コード')).toEqual([]);
  });

  it(`${NAME}（「前のバージョンに戻す」の戻す先は、コピーの直後にはない。もう片方が読めても prev は null）`, () => {
    const gas = copyBook();
    gas.putSlot('A', release('1.0.0'), 'id-a');
    gas.putSlot('B', release('2.0.0'), 'id-b');
    press();
    expect(prop(gas)).toEqual({ slot: 'B', id: 'id-b', prev: null });
  });

  it(`${NAME}（_コード がないコピーでは、_コード を作って最新のリリースを A に保存する）`, () => {
    const gas = copyBook('1.5.0');
    press();
    expect(gas.tabNames()).toContain('_コード');
    expect(gas.fetchCalls).toHaveLength(1);
    expect(prop(gas).slot).toBe('A');
  });
});

describe('シナリオ: コピーの直後のメニュー OUCA は、最小の項目だけを出す', () => {
  const labels = (gas: Gas) =>
    gas.addedMenus()[0]!.items.flatMap((i) => ('label' in i ? [i.label] : []));
  const open = () => loader.onOpen({ source: SpreadsheetApp.getActive() });

  it('シナリオ: コピーの直後のメニュー OUCA は、最小の項目だけを出す（コピーで稼働バンドルの指定がないときは「初期設定」だけ。初期設定を押した後に開くと、全部の項目が出る）', () => {
    const gas = copyBook();
    gas.putSlot('A', release(), 'id-a');
    open();
    expect(labels(gas)).toEqual(['初期設定']);
    press();
    gas.resetRecords();
    open();
    expect(labels(gas)).toEqual([
      'メニューを公開',
      'システムを更新',
      '前のバージョンに戻す',
      '調査用に書き出す',
      '初期設定',
    ]);
  });
});

describe('シナリオ: 稼働バンドルの指定がないとき、セルの指定が読める保存場所を指していれば、その保存場所にする', () => {
  const NAME =
    'シナリオ: 稼働バンドルの指定がないとき、セルの指定が読める保存場所を指していれば、その保存場所にする';

  it(`${NAME}（プロパティがなく、C1 が B を指し、B が読める。A のほうが新しくても B。取得しない。prev は null）`, () => {
    const gas = copyBook();
    gas.putSlot('A', release('2.0.0'), 'id-a');
    gas.putSlot('B', release('1.0.0'), 'id-b');
    gas.setPointerCell(`|${encodePointer({ slot: 'B', id: 'id-b', prev: null })}`);
    press();
    expect(prop(gas)).toEqual({ slot: 'B', id: 'id-b', prev: null });
    expect(gas.fetchCalls).toEqual([]);
    expect((setupCalls(gas)[0]!.args[0] as { systemVersion: string }).systemVersion).toBe('1.0.0');
  });

  it(`${NAME}（C1 に prev があっても、プロパティには prev を null で書く）`, () => {
    const gas = copyBook();
    gas.putSlot('A', release('2.0.0'), 'id-a');
    gas.putSlot('B', release('1.0.0'), 'id-b');
    gas.setPointerCell(
      `|${encodePointer({ slot: 'B', id: 'id-b', prev: { slot: 'A', id: 'id-a' } })}`,
    );
    press();
    expect(prop(gas)).toEqual({ slot: 'B', id: 'id-b', prev: null });
    expect(gas.readPointerCell()).toBe(`|${encodePointer({ slot: 'B', id: 'id-b', prev: null })}`);
  });
});

describe('シナリオ: セルの指定がないか読めないとき、読める保存場所のうちシステムのバージョンが新しい方にする', () => {
  const NAME =
    'シナリオ: セルの指定がないか読めないとき、読める保存場所のうちシステムのバージョンが新しい方にする';

  it(`${NAME}（A が 1.9.0、B が 1.10.0 で、指定がどこにもないとき、B。取得しない）`, () => {
    const gas = copyBook();
    gas.putSlot('A', release('1.9.0'), 'id-a');
    gas.putSlot('B', release('1.10.0'), 'id-b');
    press();
    expect(prop(gas)).toEqual({ slot: 'B', id: 'id-b', prev: null });
    expect(gas.readPointerCell()).toBe(`|${encodePointer({ slot: 'B', id: 'id-b', prev: null })}`);
    expect(gas.fetchCalls).toEqual([]);
  });

  it(`${NAME}（同じシステムのバージョン 1.2 と 1.2.0 のときは A）`, () => {
    const gas = copyBook();
    gas.putSlot('A', release('1.2'), 'id-a');
    gas.putSlot('B', release('1.2.0'), 'id-b');
    press();
    expect(prop(gas).slot).toBe('A');
  });

  it(`${NAME}（C1 が読めない保存場所を指すときも、読める方。保存した文字数が合わない A と、読める B なら B）`, () => {
    const gas = copyBook();
    gas.putSlot('A', release('9.0.0'), 'id-a');
    gas.setColumn('A', encodeSlot(release('9.0.0'), 'id-a').slice(0, -1));
    gas.putSlot('B', release('1.0.0'), 'id-b');
    gas.setPointerCell(`|${encodePointer({ slot: 'A', id: 'id-a', prev: null })}`);
    press();
    expect(prop(gas)).toEqual({ slot: 'B', id: 'id-b', prev: null });
  });

  it(`${NAME}（プロパティの id が見出しと違うときは、プロパティを使わず、読める保存場所の A）`, () => {
    const gas = copyBook();
    gas.putSlot('A', release('1.0.0'), 'id-a');
    gas.setPointer({ slot: 'A', id: 'id-old', prev: null });
    press();
    expect(prop(gas)).toEqual({ slot: 'A', id: 'id-a', prev: null });
  });
});

describe('シナリオ: 読める保存場所がなければ、最新のリリースのバンドルを A に保存する', () => {
  const NAME = 'シナリオ: 読める保存場所がなければ、最新のリリースのバンドルを A に保存する';

  it(`${NAME}（A も B も空のコピー。取得して A に保存し、指定が A になる）`, () => {
    const gas = copyBook('1.7.0');
    gas.addTab('_コード');
    press();
    expect(gas.fetchCalls).toHaveLength(1);
    expect(prop(gas)).toEqual({ slot: 'A', id: slotId(gas, 'A'), prev: null });
    expect(parseSlotHeader(gas.readColumn('A')[0])?.version).toBe('1.7.0');
  });

  it(`${NAME}（保存した文字数が合わない A と B は、読めないので取得して A に書き直す。B は変えない）`, () => {
    const gas = copyBook('1.7.0');
    gas.setColumn('A', encodeSlot(release('9.0.0'), 'id-a').slice(0, -1));
    gas.setColumn('B', encodeSlot(release('9.0.0'), 'id-b').slice(0, -1));
    const b = gas.readColumn('B');
    press();
    expect(prop(gas).slot).toBe('A');
    expect(parseSlotHeader(gas.readColumn('A')[0])?.version).toBe('1.7.0');
    expect(gas.readColumn('B').slice(0, b.length)).toEqual(b);
  });
});

describe('シナリオ: スクリプトのプロパティとセルが違うとき、セルを直す', () => {
  const NAME = 'シナリオ: スクリプトのプロパティとセルが違うとき、セルを直す';

  it(`${NAME}（プロパティが A（読める）、セルが B のとき、プロパティは A のまま書かず、セルが A に直る）`, () => {
    const gas = copyBook();
    gas.putSlot('A', release('1.0.0'), 'id-a');
    gas.putSlot('B', release('2.0.0'), 'id-b');
    const pointer = { slot: 'A' as const, id: 'id-a', prev: { slot: 'B' as const, id: 'id-b' } };
    gas.setPointer(pointer);
    gas.setPointerCell(`|${encodePointer({ slot: 'B', id: 'id-b', prev: null })}`);
    gas.resetRecords();
    press();
    expect(prop(gas)).toEqual(pointer);
    expect(gas.propertyWrites.map((w) => w.key)).toEqual([SS_ID]);
    expect(gas.readPointerCell()).toBe(`|${encodePointer(pointer)}`);
  });
});

describe('シナリオ: `_コード`、`_公開の履歴`、`_記録` のタブがなくても、初期設定は止まらない', () => {
  it('シナリオ: `_コード`、`_公開の履歴`、`_記録` のタブがなくても、初期設定は止まらない（判定に含むタブだけのコピーで、足りないタブの案内は出ず、_コード が作られ、setup が呼ばれる）', () => {
    const gas = copyBook();
    press();
    expect(gas.alerts).toEqual([]);
    expect(gas.tabNames()).toContain('_コード');
    expect(setupCalls(gas)).toHaveLength(1);
  });
});

describe('シナリオ: タブの一部だけがあるときは、何もせずに止まる', () => {
  const NAME = 'シナリオ: タブの一部だけがあるときは、何もせずに止まる';
  const partial = (missing: string[]) => {
    const gas = copyBook();
    for (const name of missing) gas.removeTab(name);
    gas.putSlot('A', release(), 'id-a');
    gas.resetRecords();
    return gas;
  };

  it(`${NAME}（「項目」がない。足りないタブを固定の文でダイアログに出して止まる）`, () => {
    const gas = partial(['項目']);
    press();
    expect(gas.alerts).toEqual([LOADER_TEXTS.setupPartial.replace('{足りないタブ}', '項目')]);
  });

  it(`${NAME}（複数なら、定義の並びで「、」でつなぐ）`, () => {
    const gas = partial(['DB', '豆']);
    press();
    expect(gas.alerts).toEqual([LOADER_TEXTS.setupPartial.replace('{足りないタブ}', '豆、DB')]);
  });

  it(`${NAME}（どのタブも作らず、どのセルもプロパティも変えない。スプレッドシートの ID も保存せず、取得もせず、貼る欄も出さず、モジュールも呼ばない）`, () => {
    const gas = partial(['項目']);
    const before = gas.snapshot();
    press();
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.propertyWrites).toEqual([]);
    expect(gas.fetchCalls).toEqual([]);
    expect(gas.prompts).toEqual([]);
    expect(setupCalls(gas)).toEqual([]);
    expect(gas.hook.evals).toBe(0);
    expect(gas.snapshot()).toEqual(before);
  });

  it(`${NAME}（_コード がない状態でも、_コード を作らない）`, () => {
    const gas = copyBook();
    gas.removeTab('項目');
    press();
    expect(gas.tabNames()).not.toContain('_コード');
    expect(gas.sheetWrites).toEqual([]);
  });
});

describe('シナリオ: デプロイの後に押して /exec の URL を貼ると、管理画面と復旧用のページの2つの URL がダイアログに出る', () => {
  const NAME =
    'シナリオ: デプロイの後に押して /exec の URL を貼ると、管理画面と復旧用のページの2つの URL がダイアログに出る';
  const pressWith = (text: string, button: 'OK' | 'CANCEL' | 'CLOSE' = 'OK') => {
    const gas = emptyBook();
    gas.config.promptResult = { button, text };
    press();
    return gas;
  };

  it(`${NAME}（貼った URL が /exec の形なら、管理画面と復旧用のページの2つのリンクの画面を出す。題名は固定の文）`, () => {
    const gas = pressWith(EXEC);
    expect(gas.dialogs).toHaveLength(1);
    expect(gas.dialogs[0]!.title).toBe(LOADER_TEXTS.setupLinksTitle);
    expect(gas.dialogs[0]!.html).toContain(`${EXEC}?page=admin`);
    expect(gas.dialogs[0]!.html).toContain(`${EXEC}?page=recovery`);
    expect(gas.alerts).toEqual([]);
  });

  it(`${NAME}（前後に半角と全角の空白があっても、同じ）`, () => {
    const gas = pressWith(` 　${EXEC}　 `);
    expect(gas.dialogs[0]!.html).toContain(`${EXEC}?page=admin`);
  });

  it(`${NAME}（ScriptApp.getService().getUrl() を呼ばない。成功でも、形が違うときも、空でも）`, () => {
    for (const text of [EXEC, 'x', '']) {
      vi.unstubAllGlobals();
      expect(pressWith(text).getUrlCalls).toBe(0);
    }
  });

  it(`${NAME}（キャンセル、閉じるボタンなら、何も出さない）`, () => {
    for (const button of ['CANCEL', 'CLOSE'] as const) {
      vi.unstubAllGlobals();
      const gas = pressWith(EXEC, button);
      expect(gas.dialogs, button).toEqual([]);
      expect(gas.alerts, button).toEqual([]);
    }
  });
});

describe('シナリオ: 貼った URL の形が違うときは、URL を出さずに知らせる', () => {
  for (const text of [
    'https://script.google.com/macros/s/AKfycbx/dev',
    'https://script.google.com/macros/u/0/s/AKfycbx/exec',
    'https://example.com/macros/s/AKfycbx/exec',
    `${EXEC}?a=1`,
    'http://script.google.com/macros/s/AKfycbx/exec',
  ]) {
    it(`シナリオ: 貼った URL の形が違うときは、URL を出さずに知らせる（${text}）`, () => {
      const gas = emptyBook();
      gas.config.promptResult = { button: 'OK', text };
      press();
      expect(gas.alerts).toEqual([LOADER_TEXTS.setupBadUrl]);
      expect(gas.dialogs).toEqual([]);
    });
  }
});

describe('シナリオ: デプロイがまだないときは、デプロイを作るよう案内する', () => {
  for (const text of ['', ' ', '　']) {
    it(`シナリオ: デプロイがまだないときは、デプロイを作るよう案内する（貼った文字 ${JSON.stringify(text)} は空として扱う）`, () => {
      const gas = emptyBook();
      gas.config.promptResult = { button: 'OK', text };
      press();
      expect(gas.alerts).toEqual([LOADER_TEXTS.setupNoDeploy]);
      expect(gas.dialogs).toEqual([]);
    });
  }

  it('シナリオ: デプロイがまだないときは、デプロイを作るよう案内する（初期設定の処理は、貼る欄を出す前に済んでいる）', () => {
    const gas = emptyBook();
    gas.config.promptResult = { button: 'OK', text: '' };
    press();
    expect(prop(gas).slot).toBe('A');
    expect(setupCalls(gas)).toHaveLength(1);
  });
});

describe('シナリオ: 何度押しても同じ結果になる', () => {
  const NAME = 'シナリオ: 何度押しても同じ結果になる';

  it(`${NAME}（空のスプレッドシートで2回押す。2回目はタブとセルとプロパティが変わらず、取得も書き込みもしない）`, () => {
    const gas = emptyBook();
    press();
    const first = gas.snapshot();
    gas.resetRecords();
    press();
    expect(gas.snapshot()).toEqual(first);
    expect(gas.fetchCalls).toEqual([]);
    expect(gas.propertyWrites).toEqual([]);
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.uuids).toHaveLength(1);
  });

  it(`${NAME}（2回目も、モジュールの setup は呼ばれ、貼る欄は出る）`, () => {
    const gas = emptyBook();
    press();
    gas.resetRecords();
    press();
    expect(setupCalls(gas)).toHaveLength(1);
    expect(gas.prompts).toHaveLength(1);
  });

  it(`${NAME}（コピーで2回押しても同じ）`, () => {
    const gas = copyBook();
    gas.putSlot('A', release(), 'id-a');
    press();
    const first = gas.snapshot();
    gas.resetRecords();
    press();
    expect(gas.snapshot()).toEqual(first);
    expect(gas.propertyWrites).toEqual([]);
  });
});

describe('シナリオ: 所有アカウント認証が通らないとき、シートに触れずに止まる', () => {
  for (const [name, config] of AUTH_FAILURES) {
    it(`シナリオ: 所有アカウント認証が通らないとき、シートに触れずに止まる（${name}）`, () => {
      const gas = emptyBook();
      gas.resetRecords();
      Object.assign(gas.config, config);
      expect(() => press()).not.toThrow();
      expect(gas.alerts).toEqual([LOADER_TEXTS.menuNotOwner]);
      expect(gas.sheetTouches).toEqual([]);
      expect(gas.propertyWrites).toEqual([]);
      expect(gas.fetchCalls).toEqual([]);
      expect(gas.prompts).toEqual([]);
      expect(gas.hook.evals).toBe(0);
    });
  }
});

describe('初期設定の失敗（止まった所と、書かないもの）', () => {
  it('シナリオ: 空のスプレッドシートでは、稼働バンドルの指定が両方に書かれ、最新のリリースのバンドルが A に保存される（モジュールに setup 欄がないバンドルは、止まった所 module.eval。指定は書いてあり、貼る欄は出さない）', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const gas = emptyBook();
    gas.config.fetchResponse = {
      code: 200,
      body: JSON.stringify(release('1.5.0', moduleSource({ menu: '() => undefined' }))),
    };
    press();
    expect(gas.alerts).toEqual([LOADER_TEXTS.menuFailed]);
    expect(gas.prompts).toEqual([]);
    expect(prop(gas).slot).toBe('A');
    expect(spy.mock.calls.map((c) => String(c[0]))).toEqual([
      'menuSetup_: failed: module.eval Error',
    ]);
  });

  const failedLog = (spy: ReturnType<typeof quietErrors>) =>
    spy.mock.calls.map((c) => String(c[0]));

  const fetchFailures: [string, GasOptions['fetchResponse']][] = [
    ['応答の番号が 404', { code: 404, body: JSON.stringify(release()) }],
    ['本文が JSON でない', { code: 200, body: 'not json' }],
    ['本文の形が違う', { code: 200, body: '{"app":"ouca"}' }],
    ['通信の失敗', 'throw'],
  ];
  for (const [name, response] of fetchFailures) {
    it(`シナリオ: 読める保存場所がなければ、最新のリリースのバンドルを A に保存する（取得の失敗: ${name}は、何も書かず、止まった所は loader.setup で、操作を完了できなかったと出す）`, () => {
      const spy = quietErrors();
      const gas = emptyBook();
      gas.config.fetchResponse = response!;
      gas.resetRecords();
      press();
      expect(gas.alerts).toEqual([LOADER_TEXTS.menuFailed]);
      expect(gas.sheetWrites).toEqual([]);
      expect(gas.propertyWrites).toEqual([]);
      expect(gas.prompts).toEqual([]);
      expect(failedLog(spy).some((l) => l.startsWith('menuSetup_: failed: loader.setup '))).toBe(
        true,
      );
    });
  }

  it('シナリオ: 読める保存場所がなければ、最新のリリースのバンドルを A に保存する（読み直しが合わないときは、稼働バンドルの指定もスプレッドシートの ID も書かない。setup も呼ばない）', () => {
    const spy = quietErrors();
    const gas = emptyBook();
    gas.config.codeWriteMangles = true;
    press();
    expect(gas.propertyWrites).toEqual([]);
    expect(gas.readPointerCell()).toBe('');
    expect(setupCalls(gas)).toEqual([]);
    expect(gas.alerts).toEqual([LOADER_TEXTS.menuFailed]);
    expect(failedLog(spy).some((l) => l.startsWith('menuSetup_: failed: loader.setup '))).toBe(
      true,
    );
  });

  it('シナリオ: 読める保存場所がなければ、最新のリリースのバンドルを A に保存する（見出しが 30,000 字を超えるバンドルは、保存せず、指定も書かない）', () => {
    quietErrors();
    const gas = emptyBook();
    gas.config.fetchResponse = {
      code: 200,
      body: JSON.stringify(makeBundle({ code: SETUP_MODULE, notes: 'x'.repeat(31000) })),
    };
    press();
    expect(gas.propertyWrites).toEqual([]);
    expect(gas.alerts).toEqual([LOADER_TEXTS.menuFailed]);
    expect(gas.readColumn('A')).toEqual([]);
  });

  it('シナリオ: 空のスプレッドシートでは、稼働バンドルの指定が両方に書かれ、最新のリリースのバンドルが A に保存される（モジュールの setup が例外なら、止まった所は module.setup。指定は書いてあり、貼る欄は出さず、例外の文を出さない）', () => {
    const spy = quietErrors();
    const gas = emptyBook();
    gas.config.fetchResponse = {
      code: 200,
      body: JSON.stringify(
        release(
          '1.5.0',
          moduleSource({ setup: '() => { throw new Error("boom owner@example.com"); }' }),
        ),
      ),
    };
    press();
    expect(gas.alerts).toEqual([LOADER_TEXTS.menuFailed]);
    expect(gas.prompts).toEqual([]);
    expect(prop(gas).slot).toBe('A');
    const logs = failedLog(spy);
    expect(logs.some((l) => l.startsWith('menuSetup_: failed: module.setup '))).toBe(true);
    expect(logs.join('')).not.toContain('@');
  });
});
