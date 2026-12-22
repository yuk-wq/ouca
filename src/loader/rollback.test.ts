// 前のバージョンに戻す（rollbackSystem）。管理画面と復旧用のページの呼び出し（docs/to-be/spec/loader.md §15.7、§15.9）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeBundle, moduleSource, postEvent } from '../../test/fakes/gas';
import { parseOutput } from '../../test/fakes/loader-helpers';
import {
  ACTIVE,
  LAST_UPDATED,
  NEW,
  OLD,
  STOPPED,
  applyUpdate,
  at,
  flags,
  getVersion,
  pointerOf,
  resetFlags,
  rollbackOp,
  slotInfo,
  stateOf,
  updatableModule,
  updateBook,
} from '../../test/fakes/update-helpers';
import { encodePointer } from './codec';
import * as loader from './main';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetFlags();
});

const quietErrors = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);
const C1_WRITE = /^sheet:_コード:setValues?:C1$/;
const PROP_ACTIVE = new RegExp(`^prop:set:${ACTIVE}$`);

/** v1.2.0 から v1.3.0 に更新した後 */
function updated(options: Parameters<typeof updateBook>[0] = {}) {
  const gas = updateBook(options);
  expect(applyUpdate().data.result).toBe('updated');
  gas.resetRecords();
  flags().calls.length = 0;
  return gas;
}

describe('シナリオ: 前のバージョンに戻す', () => {
  const NAME = 'シナリオ: 前のバージョンに戻す';

  it(`${NAME}（稼働バンドルの指定が前の保存場所に戻り、戻す先 prev はなくなる。戻した先のバージョンを返す）`, () => {
    const gas = updated();
    expect(rollbackOp()).toEqual({
      ok: true,
      data: { result: 'rolledBack', systemVersion: OLD, republish: 'done' },
    });
    expect(pointerOf(gas)).toEqual({ slot: 'A', id: 'id-a', prev: null });
    expect(gas.readPointerCell()).toBe(`|${encodePointer({ slot: 'A', id: 'id-a', prev: null })}`);
  });

  it(`${NAME}（スクリプトのプロパティを先に、続けて C1 に書く）`, () => {
    const gas = updated();
    rollbackOp();
    const prop = at(gas, PROP_ACTIVE);
    const cell = at(gas, C1_WRITE);
    expect(prop).toBeGreaterThanOrEqual(0);
    expect(cell).toBeGreaterThan(prop);
  });

  it(`${NAME}（メニュー OUCA、アプリの経路、再読み込みした管理画面が、v1.2.0 で動く）`, () => {
    const gas = updated();
    rollbackOp();
    gas.resetRecords();
    expect(getVersion().data).toMatchObject({ systemVersion: OLD, activeSlot: 'A' });
    expect(parseOutput(loader.doPost(postEvent({ op: 'getCatalog' })))).toMatchObject({
      systemVersion: OLD,
      data: { version: OLD },
    });
    loader.menuPublish_();
    expect((gas.moduleCalls('menu')[0]!.args[0] as { systemVersion: string }).systemVersion).toBe(
      OLD,
    );
  });

  it(`${NAME}（GitHub には接続しない）`, () => {
    const gas = updated();
    rollbackOp();
    expect(gas.fetchCalls).toEqual([]);
  });

  it(`${NAME}（戻した先のモジュールの republish だけを呼ぶ。列と行の追加は呼ばない）`, () => {
    updated();
    rollbackOp();
    expect(flags().calls).toEqual(['old:republish']);
  });

  it(`${NAME}（最後に更新した日時と止まった場所は変えない。戻した直後は、戻す先がなくなる）`, () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T03:04:05Z'));
    const gas = updated();
    gas.setProperty(STOPPED, 'republish');
    const lastUpdated = gas.properties()[LAST_UPDATED];
    expect(lastUpdated).toBe('2026-12-20T12:04:05+09:00');
    rollbackOp();
    expect(gas.properties()[LAST_UPDATED]).toBe(lastUpdated);
    expect(gas.properties()[STOPPED]).toBe('republish');
    expect(getVersion().data).toMatchObject({ canRollback: false });
  });

  it(`${NAME}（戻した直後にもう一度戻すと、戻す先がない。prev が null のため）`, () => {
    const gas = updated();
    rollbackOp();
    const before = stateOf(gas);
    gas.resetRecords();
    expect(rollbackOp()).toEqual({ ok: true, data: { result: 'nothingToRollBack' } });
    expect(stateOf(gas)).toEqual(before);
    expect(gas.propertyWrites).toEqual([]);
  });

  it(`${NAME}（戻した後にもう一度更新すると、使っていない保存場所（戻す前の新しいバージョンがあった方）に書かれる）`, () => {
    const gas = updated();
    rollbackOp();
    expect(applyUpdate().data).toMatchObject({ result: 'updated', previousVersion: OLD });
    expect(pointerOf(gas)).toMatchObject({ slot: 'B', prev: { slot: 'A', id: 'id-a' } });
    expect(slotInfo(gas, 'B')!.version).toBe(NEW);
  });

  it(`${NAME}（メニューの公開のやり直しが例外のときも、戻したことは取り消さず、republish は needsRepublish）`, () => {
    quietErrors();
    const gas = updated();
    flags().fail = 'republish';
    expect(rollbackOp().data).toEqual({
      result: 'rolledBack',
      systemVersion: OLD,
      republish: 'needsRepublish',
    });
    expect(pointerOf(gas)).toEqual({ slot: 'A', id: 'id-a', prev: null });
  });

  it(`${NAME}（スクリプトのプロパティを書けた後に C1 を書く処理が例外でも、戻しは確定する。rolledBack を返し、指定は前のバージョンで、republish を呼び、ログは1行で例外の文を含まない）`, () => {
    const spy = quietErrors();
    const gas = updated();
    gas.config.rangeThrowsColumn = 3;
    const stale = gas.readPointerCell();
    expect(rollbackOp()).toEqual({
      ok: true,
      data: { result: 'rolledBack', systemVersion: OLD, republish: 'done' },
    });
    expect(pointerOf(gas)).toEqual({ slot: 'A', id: 'id-a', prev: null });
    expect(gas.readPointerCell()).toBe(stale);
    expect(flags().calls).toEqual(['old:republish']);
    const lines = spy.mock.calls.map((c) => c.join(' '));
    expect(lines).toEqual(['adminCall: failed: loader.rollbackSystem Exception']);
    expect(lines.join('')).not.toContain('Service error');
  });

  it(`${NAME}（C1 を書く処理が例外だったときも、続けて「システムを更新」をすると、C1 がスクリプトのプロパティと同じになる）`, () => {
    quietErrors();
    const gas = updated();
    gas.config.rangeThrowsColumn = 3;
    rollbackOp();
    gas.config.rangeThrowsColumn = null;
    applyUpdate();
    expect(gas.readPointerCell()).toBe(`|${encodePointer(pointerOf(gas))}`);
  });

  it(`${NAME}（メニューから戻して C1 を書く処理が例外のときも、ログの入口の名前は menuRollback_ で、止まった所は loader.rollback）`, () => {
    const spy = quietErrors();
    const gas = updated();
    gas.config.rangeThrowsColumn = 3;
    loader.menuRollback_();
    expect(spy.mock.calls.map((c) => c.join(' '))).toEqual([
      'menuRollback_: failed: loader.rollback Exception',
    ]);
    expect(pointerOf(gas)).toEqual({ slot: 'A', id: 'id-a', prev: null });
  });

  it(`${NAME}（republish の返り値が3つの値でないときも、needsRepublish。戻したことは取り消さない）`, () => {
    const gas = updated();
    flags().republish = 'unexpected';
    expect(rollbackOp().data).toMatchObject({ result: 'rolledBack', republish: 'needsRepublish' });
    expect(pointerOf(gas).slot).toBe('A');
  });

  it(`${NAME}（戻した先のモジュールに republish の欄がない（この仕様の前のバンドル）ときも、needsRepublish）`, () => {
    const gas = updated({ currentCode: moduleSource({ api: '() => 1' }) });
    expect(rollbackOp().data).toMatchObject({ result: 'rolledBack', republish: 'needsRepublish' });
    expect(pointerOf(gas).slot).toBe('A');
  });

  it(`${NAME}（戻した先が republish で notPublished を返すとき、そのまま返る）`, () => {
    updated();
    flags().republish = 'notPublished';
    expect(rollbackOp().data).toMatchObject({ result: 'rolledBack', republish: 'notPublished' });
  });

  it(`${NAME}（ロックは待つ時間 10 秒のスクリプトのロック。取れなければ BUSY で、何も変えない）`, () => {
    const gas = updated();
    gas.config.lockAcquired = false;
    const before = stateOf(gas);
    gas.resetRecords();
    expect(rollbackOp()).toMatchObject({ ok: false, code: 'BUSY', detail: 'lock not acquired' });
    expect(gas.lockCalls[0]).toBe('tryLock:10000');
    expect(stateOf(gas)).toEqual(before);
    expect(gas.propertyWrites).toEqual([]);
  });

  it(`${NAME}（ロックを取った後に、スクリプトのプロパティを読み直す。ロックを待つ間に指定が変わっていても、新しい指定に従う）`, () => {
    const gas = updated();
    gas.config.lockQueue = [true];
    const original = PropertiesService.getScriptProperties();
    const get = original.getProperties.bind(original);
    let reads = 0;
    vi.spyOn(original, 'getProperties').mockImplementation(() => {
      reads++;
      return get();
    });
    rollbackOp();
    // 入口の読み込みと、ロックの中の読み直し
    expect(reads).toBeGreaterThanOrEqual(2);
    expect(pointerOf(gas).slot).toBe('A');
  });
});

describe('シナリオ: 戻す先がないときは何もしない', () => {
  const NAME = 'シナリオ: 戻す先がないときは何もしない';

  const states: [string, () => ReturnType<typeof updateBook>][] = [
    ['まだ一度も更新していない', () => updateBook()],
    [
      '更新が保存の前（取得）で止まっている',
      () => {
        quietErrors();
        const gas = updateBook();
        gas.config.fetchResponse = 'throw';
        applyUpdate();
        return gas;
      },
    ],
    [
      '更新が保存の前（読み直しの確認）で止まっている',
      () => {
        quietErrors();
        const gas = updateBook({ gasOptions: { codeWriteMangles: true } });
        expect(applyUpdate().data).toMatchObject({ result: 'failed', stoppedAt: 'save' });
        return gas;
      },
    ],
    [
      'テンプレートのコピーの直後で、戻す先がない',
      () => {
        const gas = updateBook();
        gas.putSlot('B', makeBundle({ version: '1.1.0', code: updatableModule('older') }), 'id-b');
        return gas;
      },
    ],
    [
      '戻す先の保存場所が、保存の後、切り替えの前に止まって書き換わっている（id が prev.id と違う）',
      () => {
        const gas = updateBook();
        gas.putSlot('B', makeBundle({ version: NEW, code: updatableModule('new') }), 'overwritten');
        gas.setPointer({ slot: 'A', id: 'id-a', prev: { slot: 'B', id: 'b1' } });
        return gas;
      },
    ],
    [
      '戻す先の保存場所のコードが壊れている',
      () => {
        const gas = updateBook();
        gas.setColumn('B', ['壊れた中身']);
        gas.setPointer({ slot: 'A', id: 'id-a', prev: { slot: 'B', id: 'b1' } });
        return gas;
      },
    ],
  ];

  for (const [state, arrange] of states) {
    it(`${NAME}（${state}。戻す先がないことを返し、何も変えない）`, () => {
      const gas = arrange();
      gas.resetRecords();
      flags().calls.length = 0;
      const before = stateOf(gas);
      expect(rollbackOp()).toEqual({ ok: true, data: { result: 'nothingToRollBack' } });
      expect(stateOf(gas)).toEqual(before);
      expect(gas.propertyWrites).toEqual([]);
      expect(gas.sheetWrites).toEqual([]);
      expect(flags().calls).toEqual([]);
      expect(gas.fetchCalls).toEqual([]);
    });
  }

  it(`${NAME}（戻す先がないときは、getSystemVersion の canRollback も偽）`, () => {
    updateBook();
    expect(getVersion().data).toMatchObject({ canRollback: false });
  });
});
