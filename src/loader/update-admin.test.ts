// システムを更新（checkSystemUpdate、applySystemUpdate）。管理画面と復旧用のページの呼び出し（docs/to-be/spec/loader.md §15.2〜§15.4、§15.8、§15.9）。
// テストダブルの GAS（test/fakes/gas.ts）でテストする。本物との違いは、`test/fakes/gas.ts` の先頭の表にある。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installGas, makeBundle, postEvent } from '../../test/fakes/gas';
import { AUTH_FAILURES, adminJson, parse, parseOutput } from '../../test/fakes/loader-helpers';
import {
  ACTIVE,
  LAST_UPDATED,
  NEW,
  OLD,
  RELEASE_URL,
  STOPPED,
  applyUpdate,
  at,
  callOp,
  checkUpdate,
  flags,
  getVersion,
  lastAt,
  pointerOf,
  resetFlags,
  rollbackOp,
  setRelease,
  slotInfo,
  stateOf,
  updatableModule,
  updateBook,
} from '../../test/fakes/update-helpers';
import { COLOR_CODES, SETTING_ROWS } from '../server/sheets/schema';
import { encodePointer, encodeSlot } from './codec';
import * as loader from './main';
import { SETUP_CHECK_TABS } from './setup-tabs';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetFlags();
});

const quietErrors = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);
const logged = (spy: ReturnType<typeof quietErrors>) => spy.mock.calls.map((c) => c.join(' '));
const C1_WRITE = /^sheet:_コード:setValues?:C1$/;
const PROP_ACTIVE = new RegExp(`^prop:set:${ACTIVE}$`);

describe('シナリオ: 管理画面と復旧用のページからの更新は、確認と更新の2回の呼び出しになる', () => {
  const NAME = 'シナリオ: 管理画面と復旧用のページからの更新は、確認と更新の2回の呼び出しになる';

  it(`${NAME}（1回目は、リリースを取得し、新しいシステムのバージョンと変更点と今のバージョンを返す）`, () => {
    const gas = updateBook({ latestNotes: '絞り込みの見た目を変更しました' });
    expect(checkUpdate()).toEqual({
      ok: true,
      data: {
        result: 'available',
        currentVersion: OLD,
        version: NEW,
        notes: '絞り込みの見た目を変更しました',
      },
    });
    expect(gas.fetchCalls).toHaveLength(1);
  });

  it(`${NAME}（1回目は、何も保存せず、稼働バンドルの指定も変えない。ロックを取らず、止まった場所も書かず、モジュールを評価しない）`, () => {
    const gas = updateBook();
    const before = stateOf(gas);
    gas.setProperty(STOPPED, 'align');
    const stopped = stateOf(gas);
    expect(checkUpdate().data.result).toBe('available');
    expect(stateOf(gas)).toEqual(stopped);
    expect(before.tabs).toEqual(stopped.tabs);
    expect(gas.propertyWrites).toEqual([]);
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
    expect(gas.hook.evals).toBe(0);
  });

  it(`${NAME}（取ったバージョンが今と同じなら、same で、バージョンを返す）`, () => {
    updateBook({ latest: OLD });
    expect(checkUpdate().data).toEqual({ result: 'same', version: OLD });
  });

  it(`${NAME}（今の保存場所が読めないとき、currentVersion は null。取ったバージョンが保存場所の見出しと同じでも available）`, () => {
    const gas = updateBook({ latest: OLD });
    gas.setPointer({ slot: 'A', id: 'stale-id', prev: null });
    expect(checkUpdate().data).toMatchObject({
      result: 'available',
      currentVersion: null,
      version: OLD,
    });
  });

  it(`${NAME}（取ったバージョンが今より古くても、available にする。新旧は見ない）`, () => {
    updateBook({ latest: '1.1.0' });
    expect(checkUpdate().data).toMatchObject({ result: 'available', version: '1.1.0' });
  });

  it(`${NAME}（検証の失敗は、取得、形、欠けたタブのどれでも、何も変えず、止まった場所も書かない）`, () => {
    const gas = updateBook();
    gas.config.fetchResponse = 'throw';
    const before = stateOf(gas);
    expect(checkUpdate().data).toEqual({ result: 'failed', reason: 'fetch' });
    expect(stateOf(gas)).toEqual(before);
    expect(gas.propertyWrites).toEqual([]);
  });
});

describe('シナリオ: 2回目の呼び出しで、確認したシステムのバージョンと同じなら更新する', () => {
  const NAME = 'シナリオ: 2回目の呼び出しで、確認したシステムのバージョンと同じなら更新する';

  it(`${NAME}（1回目で v1.3.0 を確認し、v1.3.0 を送って2回目を呼ぶと、取り直したバンドルが v1.3.0 なので更新される）`, () => {
    const gas = updateBook();
    expect((checkUpdate().data as { version: string }).version).toBe(NEW);
    const result = applyUpdate(NEW);
    expect(result).toMatchObject({
      ok: true,
      data: { result: 'updated', systemVersion: NEW, previousVersion: OLD, republish: 'done' },
    });
    expect(gas.fetchCalls).toHaveLength(2);
  });

  it(`${NAME}（expectedVersion が文字列でなければ、取得もロックもせずに BAD_REQUEST）`, () => {
    const gas = updateBook();
    const before = stateOf(gas);
    for (const expectedVersion of [1.3, null, undefined, ['1.3.0']]) {
      expect(callOp('applySystemUpdate', { expectedVersion })).toMatchObject({
        ok: false,
        code: 'BAD_REQUEST',
        detail: 'bad request: args',
      });
    }
    expect(gas.fetchCalls).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
    expect(stateOf(gas)).toEqual(before);
  });

  it(`${NAME}（ロックは、待つ時間 10 秒のスクリプトのロック）`, () => {
    const gas = updateBook();
    applyUpdate();
    expect(gas.lockCalls[0]).toBe('tryLock:10000');
  });
});

describe('シナリオ: 更新の照合で、取り直したバンドルのバージョンが違えば、何も変えずに拒否する', () => {
  const NAME =
    'シナリオ: 更新の照合で、取り直したバンドルのバージョンが違えば、何も変えずに拒否する';

  it(`${NAME}（v1.3.0 を送ったのに、取り直したバンドルが v1.2.9 なら、mismatch で、取り直したバージョンを返す）`, () => {
    const gas = updateBook();
    setRelease(gas, { version: '1.2.9' });
    gas.setProperty(STOPPED, 'align');
    const before = stateOf(gas);
    gas.resetRecords();
    expect(applyUpdate(NEW)).toEqual({ ok: true, data: { result: 'mismatch', version: '1.2.9' } });
    expect(stateOf(gas)).toEqual(before);
    expect(gas.propertyWrites).toEqual([]);
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.hook.evals).toBe(0);
  });

  it(`${NAME}（照合は文字列の一致。1.3 と 1.3.0 は同じバージョンとして比べるが、照合では違う）`, () => {
    const gas = updateBook();
    setRelease(gas, { version: '1.3' });
    expect(applyUpdate('1.3.0').data).toMatchObject({ result: 'mismatch', version: '1.3' });
    expect(gas.propertyWrites).toEqual([]);
  });
});

describe('シナリオ: 「更新する」を押すと、新しいシステムのバージョンに切り替わる', () => {
  const NAME = 'シナリオ: 「更新する」を押すと、新しいシステムのバージョンに切り替わる';

  it(`${NAME}（使っていない保存場所 B に新しいバンドルを書き、A は変えない。指定は B を指し、戻す先は A）`, () => {
    const gas = updateBook();
    const before = gas.readColumn('A');
    const result = applyUpdate();
    expect(result.data).toMatchObject({ result: 'updated', systemVersion: NEW });
    expect(gas.readColumn('A')).toEqual(before);
    const id = slotInfo(gas, 'B')!.id;
    expect(slotInfo(gas, 'B')).toEqual({ id, version: NEW });
    const release = JSON.parse((gas.config.fetchResponse as { body: string }).body);
    expect(gas.readColumn('B')).toEqual(encodeSlot(release, id));
    const pointer = pointerOf(gas);
    expect(pointer).toEqual({ slot: 'B', id, prev: { slot: 'A', id: 'id-a' } });
    expect(gas.readPointerCell()).toBe(`|${encodePointer(pointer)}`);
  });

  it(`${NAME}（工程の順は、取得、保存、プロパティの切り替え、列と行の追加、メニューの公開のやり直し）`, () => {
    const gas = updateBook();
    applyUpdate();
    const order = [
      at(gas, /^fetch$/),
      at(gas, /^sheet:_コード:setValues:B/),
      at(gas, PROP_ACTIVE),
      at(gas, C1_WRITE),
      at(gas, /^module:align$/),
      at(gas, /^module:republish$/),
    ];
    expect(order.every((n) => n >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it(`${NAME}（列と行の追加とメニューの公開のやり直しは、新しいバンドルのモジュールが、新しいバージョンの文脈で呼ばれる）`, () => {
    const gas = updateBook();
    applyUpdate();
    expect(flags().calls).toEqual(['new:align', 'new:republish']);
    for (const name of ['align', 'republish']) {
      const ctx = gas.moduleCalls(name)[0]!.args[0] as { systemVersion: string };
      expect(ctx.systemVersion).toBe(NEW);
    }
  });

  it(`${NAME}（列と行の追加が止めたとき（足りないタブ）は、failed で、止まった場所は align。reason は missingTabs で、足りないタブを返す）`, () => {
    const gas = updateBook();
    flags().align = { type: 'stopped', missing: ['DB'] };
    expect(applyUpdate().data).toEqual({
      result: 'failed',
      stoppedAt: 'align',
      systemVersion: NEW,
      reason: 'missingTabs',
      missing: ['DB'],
    });
    expect(gas.properties()[STOPPED]).toBe('align');
    expect(gas.moduleCalls('republish')).toEqual([]);
  });

  it(`${NAME}（メニューの公開のやり直しが needsRepublish を返したとき、updated に republish として入る。止まった場所は消える）`, () => {
    const gas = updateBook();
    flags().republish = 'needsRepublish';
    expect(applyUpdate().data).toMatchObject({ result: 'updated', republish: 'needsRepublish' });
    expect(gas.properties()[STOPPED]).toBeUndefined();
  });

  it(`${NAME}（更新の後、メニュー OUCA の操作、アプリの経路、管理画面の経路が、新しいバンドルのモジュールで動く）`, () => {
    const gas = updateBook();
    applyUpdate();
    gas.resetRecords();
    loader.menuPublish_();
    expect((gas.moduleCalls('menu')[0]!.args[0] as { systemVersion: string }).systemVersion).toBe(
      NEW,
    );
    expect(parseOutput(loader.doPost(postEvent({ op: 'getCatalog' })))).toMatchObject({
      ok: true,
      systemVersion: NEW,
      data: { version: NEW },
    });
    expect(parse(loader.adminCall(adminJson('getHome', {}, NEW)))).toMatchObject({
      ok: true,
      data: { version: NEW },
    });
  });

  it(`${NAME}（デプロイの URL は変わらない。デプロイもトリガーも作らず、URL を取りに行かない）`, () => {
    const gas = updateBook();
    expect(applyUpdate().data.result).toBe('updated');
    expect(gas.newTriggerCalls).toEqual([]);
    expect(gas.getUrlCalls).toBe(0);
  });

  it(`${NAME}（最後に更新した日時が、日本時間で秒まで書かれる）`, () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T03:04:05Z'));
    const gas = updateBook();
    applyUpdate();
    expect(gas.properties()[LAST_UPDATED]).toBe('2026-12-20T12:04:05+09:00');
  });

  it(`${NAME}（更新の前は lastUpdatedAt が null、更新の後は書かれた日時を getSystemVersion が返す）`, () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T03:04:05Z'));
    updateBook();
    expect((getVersion().data as { lastUpdatedAt: unknown }).lastUpdatedAt).toBeNull();
    applyUpdate();
    expect(getVersion().data).toMatchObject({
      systemVersion: NEW,
      activeSlot: 'B',
      canRollback: true,
      lastUpdatedAt: '2026-12-20T12:04:05+09:00',
      stoppedAt: null,
    });
  });
});

describe('シナリオ: 稼働バンドルの指定は、スクリプトのプロパティ、セルの順に書かれる', () => {
  const NAME = 'シナリオ: 稼働バンドルの指定は、スクリプトのプロパティ、セルの順に書かれる';

  it(`${NAME}（プロパティの指定、最後に更新した日時、C1 の順に書く）`, () => {
    const gas = updateBook();
    applyUpdate();
    const order = [
      at(gas, PROP_ACTIVE),
      at(gas, new RegExp(`^prop:set:${LAST_UPDATED}$`)),
      at(gas, C1_WRITE),
    ];
    expect(order.every((n) => n >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it(`${NAME}（セルに書く前に止まっても、このシートの動きは新しい保存場所のまま。止まった場所は switch）`, () => {
    const gas = updateBook({ gasOptions: { rangeThrowsColumn: 3 } });
    const stale = gas.readPointerCell();
    const result = applyUpdate();
    expect(result.data).toMatchObject({
      result: 'failed',
      stoppedAt: 'switch',
      systemVersion: NEW,
    });
    expect(result.data.reason).toBeUndefined();
    expect(pointerOf(gas).slot).toBe('B');
    expect(gas.readPointerCell()).toBe(stale);
    expect(gas.properties()[STOPPED]).toBe('switch');
    expect(getVersion().data).toMatchObject({ systemVersion: NEW, activeSlot: 'B' });
    expect(parseOutput(loader.doPost(postEvent({ op: 'getCatalog' }))).systemVersion).toBe(NEW);
  });

  it(`${NAME}（その後にもう一度押すと、同じバージョンの扱いで最後まで進み、C1 がプロパティと同じになる）`, () => {
    const gas = updateBook({ gasOptions: { rangeThrowsColumn: 3 } });
    applyUpdate();
    gas.config.rangeThrowsColumn = null;
    expect(applyUpdate().data).toMatchObject({ result: 'same', systemVersion: NEW });
    expect(gas.readPointerCell()).toBe(`|${encodePointer(pointerOf(gas))}`);
    expect(gas.properties()[STOPPED]).toBeUndefined();
  });
});

describe('シナリオ: 取ったシステムのバージョンが今と同じなら、保存と切り替えを飛ばす', () => {
  const NAME = 'シナリオ: 取ったシステムのバージョンが今と同じなら、保存と切り替えを飛ばす';

  it(`${NAME}（保存と切り替えを行わず、列と行の追加とメニューの公開のやり直しを行う。結果は same）`, () => {
    const gas = updateBook({ latest: OLD });
    gas.setProperty(LAST_UPDATED, '2026-01-02T03:04:05+09:00');
    const before = gas.snapshot();
    gas.resetRecords();
    expect(applyUpdate(OLD).data).toEqual({
      result: 'same',
      systemVersion: OLD,
      republish: 'done',
    });
    expect(gas.snapshot()).toEqual(before);
    expect(gas.propertyWrites.filter((w) => w.key === ACTIVE || w.key === LAST_UPDATED)).toEqual(
      [],
    );
    expect(gas.sheetWrites).toEqual([]);
    expect(flags().calls).toEqual(['old:align', 'old:republish']);
  });

  it(`${NAME}（1.2 と 1.2.0 は同じバージョン）`, () => {
    const gas = updateBook({ latest: '1.2' });
    expect(applyUpdate('1.2').data).toMatchObject({ result: 'same', systemVersion: OLD });
    expect(gas.readColumn('B').every((cell) => cell === '' || cell === undefined)).toBe(true);
  });

  it(`${NAME}（セルの稼働バンドルの指定がプロパティと違えば、セルを直す。プロパティは書き直さない）`, () => {
    const gas = updateBook({ latest: OLD });
    gas.setPointerCell(`|${encodePointer({ slot: 'B', id: 'other', prev: null })}`);
    gas.resetRecords();
    applyUpdate(OLD);
    expect(gas.readPointerCell()).toBe(`|${encodePointer({ slot: 'A', id: 'id-a', prev: null })}`);
    expect(gas.propertyWrites.filter((w) => w.key === ACTIVE)).toEqual([]);
  });

  it(`${NAME}（セルがプロパティと同じなら、セルに書かない）`, () => {
    const gas = updateBook({ latest: OLD });
    expect(applyUpdate(OLD).data.result).toBe('same');
    expect(at(gas, C1_WRITE)).toBe(-1);
  });

  it(`${NAME}（最後に更新した日時は書かず、止まった場所は消す）`, () => {
    const gas = updateBook({ latest: OLD });
    gas.setProperty(STOPPED, 'align');
    applyUpdate(OLD);
    expect(gas.properties()[STOPPED]).toBeUndefined();
    expect(gas.properties()[LAST_UPDATED]).toBeUndefined();
  });

  it(`${NAME}（戻す先 prev は変えない）`, () => {
    const gas = updateBook({ latest: OLD });
    gas.putSlot('B', makeBundle({ version: '1.1.0' }), 'id-b');
    gas.setPointer({ slot: 'A', id: 'id-a', prev: { slot: 'B', id: 'id-b' } });
    expect(applyUpdate(OLD).data.result).toBe('same');
    expect(pointerOf(gas)).toEqual({ slot: 'A', id: 'id-a', prev: { slot: 'B', id: 'id-b' } });
  });
});

describe('シナリオ: 今の保存場所のコードが読めないとき、同じバージョンかの比べ先を決めている', () => {
  const NAME = 'シナリオ: 今の保存場所のコードが読めないとき、同じバージョンかの比べ先を決めている';

  it(`${NAME}（保存場所の id が指定と違うときは、見出しのバージョンが取ったバージョンと同じでも、保存と切り替えを飛ばさない。今の保存場所に書き、prev は変えない）`, () => {
    const gas = updateBook({ latest: OLD });
    gas.putSlot('B', makeBundle({ version: '1.1.0' }), 'id-b');
    gas.setPointer({ slot: 'A', id: 'stale-id', prev: { slot: 'B', id: 'id-b' } });
    const b = gas.readColumn('B');
    const result = applyUpdate(OLD);
    expect(result.data).toMatchObject({
      result: 'updated',
      systemVersion: OLD,
      previousVersion: null,
    });
    const id = slotInfo(gas, 'A')!.id;
    expect(id).not.toBe('id-a');
    expect(pointerOf(gas)).toEqual({ slot: 'A', id, prev: { slot: 'B', id: 'id-b' } });
    expect(gas.readColumn('B')).toEqual(b);
  });
});

describe('シナリオ: `_コード` が読めないときは、「システムを更新」で直せる', () => {
  const NAME = 'シナリオ: `_コード` が読めないときは、「システムを更新」で直せる';
  const broken: [string, (gas: ReturnType<typeof updateBook>) => void][] = [
    ['`_コード` タブが消された', (gas) => gas.removeCodeTab()],
    ['保存場所の中身が壊れている', (gas) => gas.setColumn('A', ['壊れた中身'])],
  ];

  for (const [state, apply] of broken) {
    it(`${NAME}（${state}。最新のリリースのバンドルが保存され、稼働バンドルの指定が切り替わる。取得したバンドルが前と同じバージョンでも飛ばさない）`, () => {
      const gas = updateBook({ latest: OLD });
      apply(gas);
      gas.resetRecords();
      const result = applyUpdate(OLD);
      expect(result.data).toMatchObject({
        result: 'updated',
        systemVersion: OLD,
        previousVersion: null,
      });
      const id = slotInfo(gas, 'A')!.id;
      expect(slotInfo(gas, 'A')).toEqual({ id, version: OLD });
      expect(pointerOf(gas)).toEqual({ slot: 'A', id, prev: null });
      expect(getVersion().data).toMatchObject({ systemVersion: OLD });
      expect(parseOutput(loader.doPost(postEvent({ op: 'getCatalog' }))).ok).toBe(true);
    });
  }

  it(`${NAME}（確認の1回目は、currentVersion が null の available）`, () => {
    const gas = updateBook({ latest: OLD });
    gas.removeCodeTab();
    expect(checkUpdate().data).toMatchObject({ result: 'available', currentVersion: null });
  });
});

describe('シナリオ: `_コード` が読めないときは、「システムを更新」で直せる（`_コード` タブの作り方）', () => {
  const NAME = 'シナリオ: `_コード` が読めないときは、「システムを更新」で直せる';

  it(`${NAME}（タブがない状態から押すと、タブが作られ、隠れ、警告つきで保護され、青の色が付く）`, () => {
    const gas = updateBook();
    gas.removeCodeTab();
    gas.resetRecords();
    applyUpdate();
    const tab = gas.tab('_コード')!;
    expect(tab).not.toBeNull();
    expect(tab.hidden).toBe(true);
    expect(tab.protections).toMatchObject([{ scope: 'sheet', warningOnly: true }]);
    expect(tab.tabColor).toBe(COLOR_CODES.blue);
    expect(gas.tabNames().at(-1)).toBe('_コード');
  });

  it(`${NAME}（_コード の B 列と C 列がない（列を消した）状態でも、列を足してから B に書き、指定は B を指して C1 にも同じ指定が書かれる）`, () => {
    const gas = updateBook();
    gas.setPointer({ slot: 'B', id: 'b1', prev: null });
    const sheet = SpreadsheetApp.getActive()!.getSheetByName('_コード')!;
    sheet.deleteColumns(2, 25);
    gas.resetRecords();
    const result = applyUpdate();
    expect(result.data).toMatchObject({
      result: 'updated',
      systemVersion: NEW,
      previousVersion: null,
    });
    const id = slotInfo(gas, 'B')!.id;
    expect(slotInfo(gas, 'B')).toEqual({ id, version: NEW });
    expect(pointerOf(gas)).toEqual({ slot: 'B', id, prev: null });
    expect(gas.readPointerCell()).toBe(`|${encodePointer({ slot: 'B', id, prev: null })}`);
  });
});

describe('シナリオ: 列の見出しが読めなくなっても、システムを更新で保存場所を書き直して直せる', () => {
  const NAME = 'シナリオ: 列の見出しが読めなくなっても、システムを更新で保存場所を書き直して直せる';

  it(`${NAME}（指す保存場所の列を消して、見出しを読む処理が例外になり続けても、稼働中のバンドルを決める処理に頼らずに、更新して直る）`, () => {
    const gas = updateBook();
    gas.setPointer({ slot: 'B', id: 'b1', prev: null });
    const sheet = SpreadsheetApp.getActive()!.getSheetByName('_コード')!;
    sheet.deleteColumns(2, 25);
    gas.resetRecords();
    expect(() => sheet.getRange(1, 2).getValue()).toThrow();
    // メニューと同じ経路。管理画面の確認の1回目も、稼働中のバンドルを決めずに動く
    expect(checkUpdate().data).toMatchObject({ result: 'available', currentVersion: null });
    const result = applyUpdate();
    expect(result.data).toMatchObject({ result: 'updated', previousVersion: null });
    expect(getVersion().data).toMatchObject({ systemVersion: NEW, activeSlot: 'B' });
  });

  it(`${NAME}（メニューの「システムを更新」でも直る）`, () => {
    const gas = updateBook();
    gas.setPointer({ slot: 'B', id: 'b1', prev: null });
    const sheet = SpreadsheetApp.getActive()!.getSheetByName('_コード')!;
    sheet.deleteColumns(2, 25);
    gas.resetRecords();
    loader.menuUpdate_();
    expect(getVersion().data).toMatchObject({ systemVersion: NEW, activeSlot: 'B' });
  });
});

describe('シナリオ: `_コード` が大きいときは、分けて保存し、切り替えた直後に古いキャッシュを読まない', () => {
  const NAME =
    'シナリオ: `_コード` が大きいときは、分けて保存し、切り替えた直後に古いキャッシュを読まない';
  const bigCode = () => `${updatableModule('new')}//${'あ'.repeat(120000)}\n`;

  it(`${NAME}（5万字を超えるバンドルは、先頭に | を付けた 45,000 字までの断片で保存され、読み直して一致を確認してから切り替わる）`, () => {
    const gas = updateBook({ latestCode: bigCode() });
    expect(applyUpdate().data).toMatchObject({ result: 'updated' });
    const column = gas.readColumn('B').filter((cell) => cell !== '' && cell !== undefined);
    expect(column.length).toBeGreaterThan(3);
    for (const cell of column) {
      expect(typeof cell).toBe('string');
      expect((cell as string).startsWith('|')).toBe(true);
      expect((cell as string).length).toBeLessThanOrEqual(45001);
    }
    expect(pointerOf(gas).slot).toBe('B');
  });

  it(`${NAME}（読み直しが一致しないときは、切り替えない。止まった場所は save で、指定も C1 も変わらない）`, () => {
    const gas = updateBook({ latestCode: bigCode(), gasOptions: { codeWriteMangles: true } });
    const pointer = pointerOf(gas);
    const cell = gas.readPointerCell();
    expect(applyUpdate().data).toMatchObject({
      result: 'failed',
      stoppedAt: 'save',
      systemVersion: OLD,
    });
    expect(pointerOf(gas)).toEqual(pointer);
    expect(gas.readPointerCell()).toBe(cell);
    expect(gas.properties()[STOPPED]).toBe('save');
    expect(at(gas, PROP_ACTIVE)).toBe(-1);
  });

  it(`${NAME}（切り替えた直後に、同じ保存場所の古いキャッシュを読まず、新しいバンドルのモジュールが動く）`, () => {
    const gas = updateBook();
    // 保存場所 B に古いバンドルがあり、そのキャッシュが残っている
    gas.putSlot('B', makeBundle({ version: '1.1.0', code: updatableModule('stale') }), 'id-b-old');
    gas.setPointer({ slot: 'B', id: 'id-b-old', prev: null });
    loader.menuPublish_();
    expect(gas.cacheKeys().some((key) => key.includes('.B.id-b-old.'))).toBe(true);
    gas.setPointer({ slot: 'A', id: 'id-a', prev: null });
    gas.resetRecords();
    flags().calls.length = 0;
    applyUpdate();
    expect(flags().calls).toEqual(['new:align', 'new:republish']);
    const id = slotInfo(gas, 'B')!.id;
    expect(id).not.toBe('id-b-old');
  });

  it(`${NAME}（キャッシュの鍵に、保存場所と id が含まれる）`, () => {
    const gas = updateBook();
    applyUpdate();
    const id = slotInfo(gas, 'B')!.id;
    const keys = gas.cacheKeys().filter((key) => key.includes(`.B.${id}.`));
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.every((key) => key.startsWith(`OUCA_L.B.${id}.`))).toBe(true);
  });
});

describe('シナリオ: 二重に押しても1回しか進まない', () => {
  const NAME = 'シナリオ: 二重に押しても1回しか進まない';

  it(`${NAME}（更新が動いている間にもう一度押すと、2回目は「別の更新が動いている」ことを BUSY で知らせて、何もしない）`, () => {
    const gas = updateBook({ gasOptions: { lockExclusive: true } });
    let second: Record<string, any> | null = null;
    flags().onAlign = () => {
      second = applyUpdate();
    };
    const first = applyUpdate();
    expect(first.data).toMatchObject({ result: 'updated' });
    expect(second).toMatchObject({ ok: false, code: 'BUSY', detail: 'lock not acquired' });
    expect(gas.fetchCalls).toHaveLength(1);
    expect(gas.events.filter((e) => /^sheet:_コード:setValues:B/.test(e))).toHaveLength(1);
    expect(flags().calls).toEqual(['new:align', 'new:republish']);
  });

  it(`${NAME}（ロックが取れないときは、何も書かず、止まった場所も変えず、取得もしない）`, () => {
    const gas = updateBook({ gasOptions: { lockAcquired: false } });
    gas.setProperty(STOPPED, 'align');
    const before = stateOf(gas);
    gas.resetRecords();
    expect(applyUpdate()).toMatchObject({ ok: false, code: 'BUSY', detail: 'lock not acquired' });
    expect(stateOf(gas)).toEqual(before);
    expect(gas.propertyWrites).toEqual([]);
    expect(gas.fetchCalls).toEqual([]);
    expect(gas.events).not.toContain('flush');
  });
});

describe('シナリオ: ロックの中でシートに書く操作は、finally で flush を呼ぶ', () => {
  const NAME = 'シナリオ: ロックの中でシートに書く操作は、finally で flush を呼ぶ';
  const flushedBeforeRelease = (gas: ReturnType<typeof updateBook>) => {
    const tryLock = at(gas, /^lock:tryLock$/);
    const flush = lastAt(gas, /^flush$/);
    const release = lastAt(gas, /^lock:releaseLock$/);
    expect(tryLock).toBeGreaterThanOrEqual(0);
    expect(flush).toBeGreaterThan(tryLock);
    expect(release).toBeGreaterThan(flush);
  };

  it(`${NAME}（正常に終わったとき、flush は releaseLock の前に呼ばれる）`, () => {
    const gas = updateBook();
    applyUpdate();
    flushedBeforeRelease(gas);
    expect(gas.lockCalls.filter((c) => c === 'releaseLock')).toHaveLength(1);
  });

  it(`${NAME}（工程の中で例外が出たときも、flush は releaseLock の前に呼ばれる）`, () => {
    const gas = updateBook();
    quietErrors();
    flags().fail = 'align';
    applyUpdate();
    flushedBeforeRelease(gas);
  });

  it(`${NAME}（取得で止まったときも、flush は releaseLock の前に呼ばれる）`, () => {
    const gas = updateBook();
    gas.config.fetchResponse = 'throw';
    applyUpdate();
    flushedBeforeRelease(gas);
  });

  it(`${NAME}（前のバージョンに戻すときも、flush は releaseLock の前に呼ばれる）`, () => {
    const gas = updateBook();
    applyUpdate();
    gas.resetRecords();
    rollbackOp();
    flushedBeforeRelease(gas);
  });
});

describe('シナリオ: 途中で止まったら、もう一度押すと最初からやり直し、前のコードを失わない', () => {
  const NAME = 'シナリオ: 途中で止まったら、もう一度押すと最初からやり直し、前のコードを失わない';
  type Gas = ReturnType<typeof updateBook>;
  const stops: {
    stage: string;
    cause: (gas: Gas) => void;
    cure: (gas: Gas) => void;
    after: 'updated' | 'same';
  }[] = [
    {
      stage: 'fetch',
      cause: (gas) => (gas.config.fetchResponse = 'throw'),
      cure: () => undefined,
      after: 'updated',
    },
    {
      stage: 'save',
      cause: (gas) => (gas.config.codeWriteMangles = true),
      cure: (gas) => (gas.config.codeWriteMangles = false),
      after: 'updated',
    },
    {
      stage: 'switch',
      cause: (gas) => (gas.config.rangeThrowsColumn = 3),
      cure: (gas) => (gas.config.rangeThrowsColumn = null),
      after: 'same',
    },
    {
      stage: 'align',
      cause: () => (flags().fail = 'align'),
      cure: () => (flags().fail = undefined),
      after: 'same',
    },
    {
      stage: 'republish',
      cause: () => (flags().fail = 'republish'),
      cure: () => (flags().fail = undefined),
      after: 'same',
    },
  ];

  for (const { stage, cause, cure, after } of stops) {
    describe(`止まった工程「${stage}」`, () => {
      const arrange = () => {
        quietErrors();
        const gas = updateBook();
        const release = gas.config.fetchResponse;
        cause(gas);
        const first = applyUpdate();
        expect(first.data).toMatchObject({ result: 'failed', stoppedAt: stage });
        expect(gas.properties()[STOPPED]).toBe(stage);
        gas.config.fetchResponse = release;
        cure(gas);
        return gas;
      };

      it(`${NAME}（${stage} の後で止まっても、確認からもう一度押すと最後まで進み、v1.3.0 で動き、止まった場所は消える）`, () => {
        const gas = arrange();
        expect(getVersion().data.stoppedAt).toBe(stage);
        expect((checkUpdate().data as { result: string }).result).toBe(
          after === 'updated' ? 'available' : 'same',
        );
        const second = applyUpdate();
        expect(second.data).toMatchObject({ result: after, systemVersion: NEW });
        expect(getVersion().data).toMatchObject({ systemVersion: NEW, stoppedAt: null });
        expect(gas.properties()[STOPPED]).toBeUndefined();
        expect(gas.readPointerCell()).toBe(`|${encodePointer(pointerOf(gas))}`);
      });

      it(`${NAME}（${stage} の後で止まっても、「前のバージョンに戻す」で v1.2.0 に戻せる）`, () => {
        const gas = arrange();
        applyUpdate();
        expect(rollbackOp().data).toMatchObject({ result: 'rolledBack', systemVersion: OLD });
        expect(pointerOf(gas)).toEqual({ slot: 'A', id: 'id-a', prev: null });
        expect(getVersion().data).toMatchObject({ systemVersion: OLD });
      });
    });
  }

  it(`${NAME}（止まった後の押し直しで、止まった場所の記録を引き継がず、最初から取得する）`, () => {
    quietErrors();
    const gas = updateBook();
    flags().fail = 'align';
    applyUpdate();
    flags().fail = undefined;
    gas.resetRecords();
    applyUpdate();
    expect(gas.fetchCalls).toHaveLength(1);
    expect(flags().calls.slice(-2)).toEqual(['new:align', 'new:republish']);
  });
});

describe('シナリオ: 止まった場所と最後に更新した日時が記録され、返る', () => {
  const NAME = 'シナリオ: 止まった場所と最後に更新した日時が記録され、返る';

  it(`${NAME}（保存の後で止まったとき、止まった場所と最後に更新した日時が、今のシステムのバージョンを呼ぶと返る）`, () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T03:04:05Z'));
    quietErrors();
    const gas = updateBook();
    applyUpdate();
    gas.setProperty(STOPPED, 'save');
    expect(getVersion().data).toMatchObject({
      stoppedAt: 'save',
      lastUpdatedAt: '2026-12-20T12:04:05+09:00',
    });
  });

  it(`${NAME}（記録は、スクリプトのプロパティ OUCA_L_STOPPED_AT と OUCA_L_LAST_UPDATED_AT にある）`, () => {
    quietErrors();
    const gas = updateBook({ gasOptions: { codeWriteMangles: true } });
    applyUpdate();
    expect(gas.properties()[STOPPED]).toBe('save');
    gas.config.codeWriteMangles = false;
    applyUpdate();
    expect(gas.properties()[STOPPED]).toBeUndefined();
    expect(gas.properties()[LAST_UPDATED]).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+09:00$/);
  });

  it(`${NAME}（止まった場所を書く処理が例外になっても、元の結果をそのまま返す）`, () => {
    quietErrors();
    const gas = updateBook();
    gas.config.fetchResponse = 'throw';
    const properties = PropertiesService.getScriptProperties();
    const set = properties.setProperty.bind(properties);
    vi.spyOn(properties, 'setProperty').mockImplementation((key: string, value: string) => {
      if (key === STOPPED) throw new Error('boom');
      return set(key, value);
    });
    expect(applyUpdate()).toEqual({
      ok: true,
      data: { result: 'failed', stoppedAt: 'fetch', systemVersion: OLD, reason: 'fetch' },
    });
    expect(gas.properties()[STOPPED]).toBeUndefined();
  });
});

describe('シナリオ: 更新の結果が、メニュー OUCA のダイアログと、管理画面と復旧用のページの画面に出る', () => {
  const NAME =
    'シナリオ: 更新の結果が、メニュー OUCA のダイアログと、管理画面と復旧用のページの画面に出る';

  it(`${NAME}（成功は updated、同じバージョンは same、止まったときはどこで止まったかと今のバージョンが返る）`, () => {
    quietErrors();
    const gas = updateBook();
    flags().fail = 'republish';
    expect(applyUpdate().data).toEqual({
      result: 'failed',
      stoppedAt: 'republish',
      systemVersion: NEW,
    });
    flags().fail = undefined;
    expect(applyUpdate().data).toEqual({ result: 'same', systemVersion: NEW, republish: 'done' });
    expect(gas.properties()[STOPPED]).toBeUndefined();
  });

  it(`${NAME}（工程の中の例外は、例外の文を返さず、console.error に、入口の名前と止まった所と例外の種類の1行を書く）`, () => {
    const spy = quietErrors();
    const gas = updateBook();
    flags().fail = 'align';
    const raw = loader.adminCall(adminJson('applySystemUpdate', { expectedVersion: NEW }, null));
    expect(raw).not.toContain('secret@example.com');
    expect(raw).not.toContain('boom');
    expect(logged(spy)).toEqual(['adminCall: failed: module.align Error']);
    expect(gas.properties()[STOPPED]).toBe('align');
  });

  it(`${NAME}（保存の失敗の止まった所は loader.applySystemUpdate、切り替えの失敗も同じ。ログに例外の文は入らない）`, () => {
    const spy = quietErrors();
    updateBook({ gasOptions: { codeWriteMangles: true } });
    const raw = loader.adminCall(adminJson('applySystemUpdate', { expectedVersion: NEW }, null));
    expect(parse(raw).data).toMatchObject({ result: 'failed', stoppedAt: 'save' });
    expect(logged(spy)).toEqual(['adminCall: failed: loader.applySystemUpdate Error']);
  });
});

describe('シナリオ: 取得先は固定の URL だけになる', () => {
  const NAME = 'シナリオ: 取得先は固定の URL だけになる';

  it(`${NAME}（設定タブにほかの取得先の URL を書いても、確認と更新のどちらも、固定の URL だけを呼ぶ）`, () => {
    const gas = updateBook();
    const settings = SpreadsheetApp.getActive()!.getSheetByName('設定')!;
    settings.getRange(1, 1, 2, 2).setValues([
      ['設定名', '値'],
      ['取得先', 'https://evil.example/bundle.json'],
    ]);
    expect(SETTING_ROWS.every((row) => !/URL|取得先/.test(row.name))).toBe(true);
    checkUpdate();
    applyUpdate();
    expect(gas.fetchCalls.length).toBeGreaterThan(0);
    expect(gas.fetchCalls.map((c) => c.url)).toEqual(gas.fetchCalls.map(() => RELEASE_URL));
  });

  it(`${NAME}（通信の失敗の応答を受け取るので、muteHttpExceptions を付けて呼ぶ）`, () => {
    const gas = updateBook();
    checkUpdate();
    expect(gas.fetchCalls[0]!.params).toMatchObject({ muteHttpExceptions: true });
  });
});

describe('シナリオアウトライン: 形が合わないバンドルは何も変えずに止まる', () => {
  const NAME = 'シナリオアウトライン: 形が合わないバンドルは何も変えずに止まる';
  const good = makeBundle({ version: NEW });
  const problems: [string, string][] = [
    [
      'schemaVersion がこのローダーが扱えるものと違う',
      JSON.stringify({ ...good, schemaVersion: 2 }),
    ],
    [
      'サーバーのモジュール（Code）がない',
      JSON.stringify({ ...good, files: good.files.filter((f) => f.name !== 'Code') }),
    ],
    [
      '画面の HTML（index）がない',
      JSON.stringify({ ...good, files: good.files.filter((f) => f.name !== 'index') }),
    ],
    ['JSON として読めない', '{ not json'],
  ];

  for (const [problem, raw] of problems) {
    it(`${NAME}（${problem}。確認の1回目は shape で止まり、止まった場所は書かない）`, () => {
      const gas = updateBook();
      setRelease(gas, { raw });
      const before = stateOf(gas);
      expect(checkUpdate().data).toEqual({ result: 'failed', reason: 'shape' });
      expect(stateOf(gas)).toEqual(before);
      expect(gas.propertyWrites).toEqual([]);
    });

    it(`${NAME}（${problem}。更新の2回目は、理由 shape を知らせて止まり、_コード も稼働バンドルの指定も変わらない）`, () => {
      const gas = updateBook();
      setRelease(gas, { raw });
      const before = gas.snapshot(['_コード']);
      const column = gas.readColumn('A');
      const pointer = gas.properties()[ACTIVE];
      const cell = gas.readPointerCell();
      expect(applyUpdate().data).toEqual({
        result: 'failed',
        stoppedAt: 'fetch',
        systemVersion: OLD,
        reason: 'shape',
      });
      expect(gas.snapshot(['_コード']).tabs).toEqual(before.tabs);
      expect(gas.readColumn('A')).toEqual(column);
      expect(gas.readColumn('B').every((c) => c === '' || c === undefined)).toBe(true);
      expect(gas.properties()[ACTIVE]).toBe(pointer);
      expect(gas.readPointerCell()).toBe(cell);
      expect(gas.properties()[STOPPED]).toBe('fetch');
    });
  }
});

describe('シナリオ: リリースを取得できないときは何も変えずに止まる', () => {
  const NAME = 'シナリオ: リリースを取得できないときは何も変えずに止まる';

  for (const [state, response] of [
    ['GitHub に接続できない（通信の例外）', 'throw'],
    ['応答の番号が 200 でない', { code: 404, body: 'not found' }],
    ['応答の番号が 500', { code: 500, body: '' }],
  ] as const) {
    it(`${NAME}（${state}。確認の1回目は取得できなかったことを返す）`, () => {
      const gas = updateBook();
      gas.config.fetchResponse = response;
      const before = stateOf(gas);
      expect(checkUpdate().data).toEqual({ result: 'failed', reason: 'fetch' });
      expect(stateOf(gas)).toEqual(before);
    });

    it(`${NAME}（${state}。更新の2回目は取得できなかったことを知らせ、_コード も稼働バンドルの指定も変わらない）`, () => {
      const gas = updateBook();
      gas.config.fetchResponse = response;
      const column = gas.readColumn('A');
      const pointer = gas.properties()[ACTIVE];
      const cell = gas.readPointerCell();
      expect(applyUpdate().data).toEqual({
        result: 'failed',
        stoppedAt: 'fetch',
        systemVersion: OLD,
        reason: 'fetch',
      });
      expect(gas.readColumn('A')).toEqual(column);
      expect(gas.readColumn('B').every((c) => c === '' || c === undefined)).toBe(true);
      expect(gas.properties()[ACTIVE]).toBe(pointer);
      expect(gas.readPointerCell()).toBe(cell);
      expect(gas.properties()[STOPPED]).toBe('fetch');
    });
  }
});

describe('シナリオ: 判定に含むタブが欠けていれば、何も作らずに止める', () => {
  const NAME = 'シナリオ: 判定に含むタブが欠けていれば、何も作らずに止める';

  it(`${NAME}（DB タブがないとき、確認の1回目で、足りないタブとして DB を知らせて止まる。切り替えの前に確認する）`, () => {
    const gas = updateBook();
    gas.removeTab('DB');
    const before = stateOf(gas);
    expect(checkUpdate().data).toEqual({
      result: 'failed',
      reason: 'missingTabs',
      missing: ['DB'],
    });
    expect(stateOf(gas)).toEqual(before);
  });

  it(`${NAME}（更新の2回目も、保存の前に止まり、止まった場所は fetch。新しいコードに切り替わらず、モジュールも呼ばれない）`, () => {
    const gas = updateBook();
    gas.removeTab('DB');
    const pointer = gas.properties()[ACTIVE];
    expect(applyUpdate().data).toEqual({
      result: 'failed',
      stoppedAt: 'fetch',
      systemVersion: OLD,
      reason: 'missingTabs',
      missing: ['DB'],
    });
    expect(gas.properties()[ACTIVE]).toBe(pointer);
    expect(gas.properties()[STOPPED]).toBe('fetch');
    expect(gas.readColumn('B').every((c) => c === '' || c === undefined)).toBe(true);
    expect(gas.moduleCalls('align')).toEqual([]);
  });

  it(`${NAME}（判定に含むタブが1つもないときも止まり、足りないタブは判定に含むタブのすべて。空のスプレッドシートとして作らない）`, () => {
    const gas = updateBook();
    for (const name of SETUP_CHECK_TABS) gas.removeTab(name);
    gas.addTab('シート1');
    const result = applyUpdate();
    expect(result.data).toMatchObject({ result: 'failed', reason: 'missingTabs' });
    expect(result.data.missing).toEqual([...SETUP_CHECK_TABS]);
    expect(gas.tabNames()).not.toContain('豆');
  });
});

describe('シナリオ: 所有アカウントでなければ、更新も戻しも実行できない', () => {
  const NAME = 'シナリオ: 所有アカウントでなければ、更新も戻しも実行できない';
  const calls: [string, unknown][] = [
    ['checkSystemUpdate', {}],
    ['applySystemUpdate', { expectedVersion: NEW }],
    ['rollbackSystem', {}],
  ];

  for (const [name, config] of AUTH_FAILURES) {
    it(`${NAME}（${name}。3つの処理とも拒否され、シートにも _コード にも触れず、取得もロックもしない）`, () => {
      const gas = updateBook();
      gas.resetRecords();
      Object.assign(gas.config, config);
      for (const [op, args] of calls) {
        expect(callOp(op, args), op).toMatchObject({ ok: false, code: 'NOT_OWNER' });
      }
      expect(gas.sheetTouches).toEqual([]);
      expect(gas.propertyWrites).toEqual([]);
      expect(gas.fetchCalls).toEqual([]);
      expect(gas.lockCalls).toEqual([]);
      expect(gas.hook.evals).toBe(0);
    });

    it(`${NAME}（${name}。メニューの「システムを更新」と「前のバージョンに戻す」も、何もせずに使えない旨を出す）`, () => {
      const gas = updateBook();
      gas.resetRecords();
      Object.assign(gas.config, config);
      loader.menuUpdate_();
      loader.menuRollback_();
      expect(gas.alerts).toHaveLength(2);
      expect(gas.fetchCalls).toEqual([]);
      expect(gas.propertyWrites).toEqual([]);
      expect(gas.sheetWrites).toEqual([]);
      expect(gas.lockCalls).toEqual([]);
    });
  }
});

describe('シナリオ: 画面のバージョンの確認は、ローダーの処理には行わない', () => {
  const NAME = 'シナリオ: 画面のバージョンの確認は、ローダーの処理には行わない';

  it(`${NAME}（画面のバージョンが今と違っても、システムを更新、前のバージョンに戻す、今のシステムのバージョンのどれも、OUTDATED で拒否されない）`, () => {
    updateBook();
    const stale = '0.0.1';
    const run = (op: string, args: unknown) => parse(loader.adminCall(adminJson(op, args, stale)));
    expect(run('getSystemVersion', {})).toMatchObject({ ok: true });
    expect(run('checkSystemUpdate', {})).toMatchObject({ ok: true });
    expect(run('applySystemUpdate', { expectedVersion: NEW })).toMatchObject({
      ok: true,
      data: { result: 'updated' },
    });
    expect(run('rollbackSystem', {})).toMatchObject({ ok: true, data: { result: 'rolledBack' } });
  });
});

describe('シナリオ: 更新や戻しの前に開いた画面のモジュールの操作は、再読み込みを促される', () => {
  const NAME = 'シナリオ: 更新や戻しの前に開いた画面のモジュールの操作は、再読み込みを促される';

  it(`${NAME}（v1.2.0 の画面を開いたまま v1.3.0 に更新されると、画面の API は、画面のバージョンが違うことが OUTDATED で返る）`, () => {
    updateBook();
    expect(parse(loader.adminCall(adminJson('getHome', {}, OLD)))).toMatchObject({ ok: true });
    applyUpdate();
    expect(parse(loader.adminCall(adminJson('getHome', {}, OLD)))).toMatchObject({
      ok: false,
      code: 'OUTDATED',
    });
    expect(parse(loader.adminCall(adminJson('getHome', {}, NEW)))).toMatchObject({ ok: true });
  });

  it(`${NAME}（前のバージョンに戻したときも、新しい画面のバージョンは OUTDATED で返り、戻した先のバージョンなら通る）`, () => {
    updateBook();
    expect(applyUpdate().data.result).toBe('updated');
    expect(rollbackOp().data.result).toBe('rolledBack');
    expect(parse(loader.adminCall(adminJson('getHome', {}, NEW)))).toMatchObject({
      ok: false,
      code: 'OUTDATED',
    });
    expect(parse(loader.adminCall(adminJson('getHome', {}, OLD)))).toMatchObject({ ok: true });
  });

  it(`${NAME}（アプリの経路の応答は、サーバーの今のシステムのバージョンを返す。画面はこれで違いを知る）`, () => {
    updateBook();
    expect(parseOutput(loader.doPost(postEvent({ op: 'getCatalog' }))).systemVersion).toBe(OLD);
    applyUpdate();
    expect(parseOutput(loader.doPost(postEvent({ op: 'getCatalog' }))).systemVersion).toBe(NEW);
  });
});

describe('シナリオ: テンプレートのコピーの直後に更新すると、元の保存場所が戻す先になる', () => {
  const NAME = 'シナリオ: テンプレートのコピーの直後に更新すると、元の保存場所が戻す先になる';

  it(`${NAME}（コピーの直後（戻す先がない）に更新すると、使っていない保存場所に新しいバージョンが書かれ、元の保存場所が戻す先になる）`, () => {
    const gas = updateBook();
    expect(pointerOf(gas).prev).toBeNull();
    expect(getVersion().data).toMatchObject({ canRollback: false });
    applyUpdate();
    expect(pointerOf(gas)).toMatchObject({ slot: 'B', prev: { slot: 'A', id: 'id-a' } });
    expect(slotInfo(gas, 'B')!.version).toBe(NEW);
    expect(slotInfo(gas, 'A')).toEqual({ id: 'id-a', version: OLD });
    expect(getVersion().data).toMatchObject({ canRollback: true });
  });

  it(`${NAME}（実際にコピーで初期設定を押した直後でも、同じになる）`, () => {
    const gas = installGas({ savedId: false });
    for (const name of SETUP_CHECK_TABS) gas.addTab(name, [[`${name}の見出し`]]);
    gas.putSlot('A', makeBundle({ version: OLD, code: updatableModule('old') }), 'id-a');
    gas.putSlot('B', makeBundle({ version: '1.1.0', code: updatableModule('older') }), 'id-b');
    flags();
    setRelease(gas);
    loader.menuSetup_();
    const afterSetup = pointerOf(gas);
    expect(afterSetup.prev).toBeNull();
    applyUpdate();
    const pointer = pointerOf(gas);
    expect(pointer.prev).toEqual({ slot: afterSetup.slot, id: afterSetup.id });
    expect(slotInfo(gas, pointer.slot)!.version).toBe(NEW);
  });
});
