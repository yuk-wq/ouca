// メニュー OUCA の「システムを更新」「前のバージョンに戻す」（docs/to-be/spec/loader.md §15.7、§15.9）。確認と結果はダイアログ（ui.alert）に出る。
// ダイアログの文は update-texts.test.ts と texts.test.ts が確かめる。ここでは、どの場面にどの文を出すかと、ダイアログの前後で何が変わるかを確かめる。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { postEvent } from '../../test/fakes/gas';
import { parseOutput } from '../../test/fakes/loader-helpers';
import {
  NEW,
  OLD,
  STOPPED,
  applyUpdate,
  checkUpdate,
  flags,
  getVersion,
  pointerOf,
  resetFlags,
  rollbackOp,
  setRelease,
  slotInfo,
  stateOf,
  updateBook,
} from '../../test/fakes/update-helpers';
import { COLOR_CODES } from '../server/sheets/schema';
import * as loader from './main';
import { LOADER_TEXTS } from './texts';
import {
  rollbackConfirmText,
  rollbackResultText,
  updateConfirmText,
  updateResultText,
} from './update-texts';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetFlags();
});

const quietErrors = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);
const logged = (spy: ReturnType<typeof quietErrors>) => spy.mock.calls.map((c) => c.join(' '));
const NOTES = '絞り込みの見た目を変更しました';
const catalogVersion = () =>
  parseOutput(loader.doPost(postEvent({ op: 'getCatalog' }))).systemVersion;

describe('シナリオ: 更新の前にシステムのバージョンと変更点が表示され、確認を求められる', () => {
  const NAME = 'シナリオ: 更新の前にシステムのバージョンと変更点が表示され、確認を求められる';

  it(`${NAME}（「システムを更新」を押すと、取ったバンドルのバージョンと変更点と今のバージョンの確認が、はい・いいえのダイアログで出る）`, () => {
    const gas = updateBook({ latestNotes: NOTES });
    loader.menuUpdate_();
    expect(gas.alertCalls[0]).toEqual({
      title: LOADER_TEXTS.updateTitle,
      text: updateConfirmText({ version: NEW, currentVersion: OLD, notes: NOTES, same: false }),
      buttons: 'YES_NO',
    });
  });

  it(`${NAME}（「更新する」を押すまで、メニュー、トリガー、アプリと管理画面は変わらない。ダイアログが出ている間は、取得しただけで、ロックも取らない）`, () => {
    const gas = updateBook({ latestNotes: NOTES });
    const before = stateOf(gas);
    let seen: { state: ReturnType<typeof stateOf>; locks: string[]; version: unknown } | null =
      null;
    gas.config.onAlert = () => {
      gas.config.onAlert = null;
      seen = { state: stateOf(gas), locks: [...gas.lockCalls], version: catalogVersion() };
    };
    loader.menuUpdate_();
    expect(seen).toEqual({ state: before, locks: [], version: OLD });
    expect(gas.fetchCalls).toHaveLength(1);
    expect(gas.newTriggerCalls).toEqual([]);
  });

  it(`${NAME}（同じバージョンのときは、同じバージョンの確認の文）`, () => {
    const gas = updateBook({ latest: OLD, latestNotes: NOTES });
    loader.menuUpdate_();
    expect(gas.alertCalls[0]).toEqual({
      title: LOADER_TEXTS.updateTitle,
      text: updateConfirmText({ version: OLD, currentVersion: OLD, notes: NOTES, same: true }),
      buttons: 'YES_NO',
    });
  });

  it(`${NAME}（今のバージョンが読めないときは、読めない場合の文。_コード が消えていても出る）`, () => {
    const gas = updateBook({ latestNotes: NOTES });
    gas.removeCodeTab();
    loader.menuUpdate_();
    expect(gas.alertCalls[0]!.text).toBe(
      updateConfirmText({ version: NEW, currentVersion: null, notes: NOTES, same: false }),
    );
  });

  it(`${NAME}（変更点が空のときは、変更点を省いた確認の文）`, () => {
    const gas = updateBook({ latestNotes: '' });
    loader.menuUpdate_();
    expect(gas.alertCalls[0]!.text).toBe(
      updateConfirmText({ version: NEW, currentVersion: OLD, notes: '', same: false }),
    );
  });
});

describe('シナリオ: 確認で取りやめると何も変わらない', () => {
  const NAME = 'シナリオ: 確認で取りやめると何も変わらない';

  for (const answer of ['NO', 'CLOSE'] as const) {
    it(`${NAME}（確認で ${answer} を押すと、_コード も稼働バンドルの指定も変わらず、ロックも取らず、結果のダイアログも出さない）`, () => {
      const gas = updateBook({ gasOptions: { alertAnswer: answer } });
      const before = stateOf(gas);
      const cell = gas.readPointerCell();
      loader.menuUpdate_();
      expect(gas.alertCalls).toHaveLength(1);
      expect(gas.alertCalls[0]!.buttons).toBe('YES_NO');
      expect(stateOf(gas)).toEqual(before);
      expect(gas.readPointerCell()).toBe(cell);
      expect(gas.propertyWrites).toEqual([]);
      expect(gas.sheetWrites).toEqual([]);
      expect(gas.lockCalls).toEqual([]);
      expect(gas.hook.evals).toBe(0);
    });

    it(`${NAME}（前のバージョンに戻す確認で ${answer} を押すと、何も変わらず、ロックも取らない）`, () => {
      const gas = updateBook();
      expect(applyUpdate().data.result).toBe('updated');
      gas.resetRecords();
      gas.config.alertAnswer = answer;
      const before = stateOf(gas);
      loader.menuRollback_();
      expect(gas.alertCalls).toHaveLength(1);
      expect(gas.alertCalls[0]!.buttons).toBe('YES_NO');
      expect(stateOf(gas)).toEqual(before);
      expect(gas.propertyWrites).toEqual([]);
      expect(gas.lockCalls).toEqual([]);
    });
  }

  it(`${NAME}（確認の1回目は取得だけで、止まった場所も書かない）`, () => {
    const gas = updateBook({ gasOptions: { alertAnswer: 'NO' } });
    gas.setProperty(STOPPED, 'align');
    gas.resetRecords();
    loader.menuUpdate_();
    expect(gas.fetchCalls).toHaveLength(1);
    expect(gas.alertCalls[0]!.buttons).toBe('YES_NO');
    expect(gas.propertyWrites).toEqual([]);
    expect(gas.properties()[STOPPED]).toBe('align');
  });
});

describe('シナリオ: 「更新する」を押すと、新しいシステムのバージョンに切り替わる', () => {
  const NAME = 'シナリオ: 「更新する」を押すと、新しいシステムのバージョンに切り替わる';

  it(`${NAME}（メニューで「はい」を押すと更新され、結果が、題名つきのダイアログに出る）`, () => {
    const gas = updateBook();
    loader.menuUpdate_();
    expect(gas.alertCalls).toHaveLength(2);
    expect(gas.alertCalls[1]).toMatchObject({
      title: LOADER_TEXTS.updateTitle,
      text: updateResultText({
        result: 'updated',
        systemVersion: NEW,
        previousVersion: OLD,
        republish: 'done',
      }),
    });
    expect(getVersion().data).toMatchObject({ systemVersion: NEW, activeSlot: 'B' });
    expect(catalogVersion()).toBe(NEW);
  });

  it(`${NAME}（確認の後は、取り直さずに、確認したバンドルで更新する。更新の照合は行わない）`, () => {
    const gas = updateBook();
    gas.config.onAlert = () => {
      gas.config.onAlert = null;
      setRelease(gas, { version: '1.3.1' });
    };
    loader.menuUpdate_();
    expect(gas.fetchCalls).toHaveLength(1);
    expect(slotInfo(gas, 'B')!.version).toBe(NEW);
  });

  it(`${NAME}（ロックは、「はい」の後に、待つ時間 10 秒で取る）`, () => {
    const gas = updateBook();
    loader.menuUpdate_();
    expect(gas.lockCalls[0]).toBe('tryLock:10000');
    const firstLock = gas.events.indexOf('lock:tryLock');
    expect(firstLock).toBeGreaterThan(gas.events.indexOf('alert'));
  });

  it(`${NAME}（ロックの中で、書いた後に flush を呼び、releaseLock はその後）`, () => {
    const gas = updateBook();
    loader.menuUpdate_();
    const flush = gas.events.lastIndexOf('flush');
    expect(flush).toBeGreaterThan(gas.events.indexOf('lock:tryLock'));
    expect(gas.events.lastIndexOf('lock:releaseLock')).toBeGreaterThan(flush);
  });

  it(`${NAME}（メニューの公開のやり直しが needsRepublish なら、結果に公開を押し直す文が付く）`, () => {
    const gas = updateBook();
    flags().republish = 'needsRepublish';
    loader.menuUpdate_();
    expect(gas.alertCalls[1]!.text).toBe(
      updateResultText({
        result: 'updated',
        systemVersion: NEW,
        previousVersion: OLD,
        republish: 'needsRepublish',
      }),
    );
    expect(gas.alertCalls[1]!.text).toContain(LOADER_TEXTS.needsRepublishAfterUpdate);
  });
});

describe('シナリオ: 取ったシステムのバージョンが今と同じなら、保存と切り替えを飛ばす（メニュー）', () => {
  const NAME = 'シナリオ: 取ったシステムのバージョンが今と同じなら、保存と切り替えを飛ばす';

  it(`${NAME}（「はい」を押すと、保存と切り替えを行わず、既に同じバージョンであることと、メニューを公開し直したことが出る）`, () => {
    const gas = updateBook({ latest: OLD });
    const column = gas.readColumn('A');
    loader.menuUpdate_();
    expect(gas.alertCalls[1]!.text).toBe(
      updateResultText({ result: 'same', systemVersion: OLD, republish: 'done' }),
    );
    expect(gas.readColumn('A')).toEqual(column);
    expect(pointerOf(gas)).toEqual({ slot: 'A', id: 'id-a', prev: null });
  });

  it(`${NAME}（まだ公開していないときは、既に同じバージョンであることだけを知らせる）`, () => {
    const gas = updateBook({ latest: OLD });
    flags().republish = 'notPublished';
    loader.menuUpdate_();
    expect(gas.alertCalls[1]!.text).toBe(
      updateResultText({ result: 'same', systemVersion: OLD, republish: 'notPublished' }),
    );
  });

  it(`${NAME}（確認を出した後、「はい」の前に、ほかの操作が同じバージョンまで更新を済ませたときは、同じバージョンの扱いで進み、既に同じバージョンであることを出す）`, () => {
    const gas = updateBook();
    gas.config.onAlert = () => {
      gas.config.onAlert = null;
      expect(applyUpdate().data.result).toBe('updated');
    };
    loader.menuUpdate_();
    expect(gas.alertCalls.at(-1)!.text).toBe(
      updateResultText({ result: 'same', systemVersion: NEW, republish: 'done' }),
    );
    expect(pointerOf(gas)).toMatchObject({ slot: 'B', prev: { slot: 'A', id: 'id-a' } });
  });
});

describe('シナリオ: 二重に押しても1回しか進まない（メニュー）', () => {
  const NAME = 'シナリオ: 二重に押しても1回しか進まない';

  it(`${NAME}（確認の後、ロックが取れなければ、「ほかの操作が動いています」を出して何もしない）`, () => {
    const gas = updateBook({ gasOptions: { lockAcquired: false } });
    const before = stateOf(gas);
    loader.menuUpdate_();
    expect(gas.alerts.at(-1)).toBe(LOADER_TEXTS.busy);
    expect(stateOf(gas)).toEqual(before);
    expect(gas.propertyWrites).toEqual([]);
    expect(gas.sheetWrites).toEqual([]);
  });

  it(`${NAME}（更新が動いている間にもう一度押すと、2回目は別の更新が動いていることを知らせて何もせず、1回目は最後まで進む）`, () => {
    const gas = updateBook({ gasOptions: { lockExclusive: true } });
    flags().onAlign = () => loader.menuUpdate_();
    loader.menuUpdate_();
    expect(gas.alerts.filter((text) => text === LOADER_TEXTS.busy)).toHaveLength(1);
    expect(pointerOf(gas).slot).toBe('B');
    expect(gas.events.filter((e) => /^sheet:_コード:setValues:B/.test(e))).toHaveLength(1);
  });
});

describe('シナリオ: 更新の結果が、メニュー OUCA のダイアログと、管理画面と復旧用のページの画面に出る（メニュー）', () => {
  const NAME =
    'シナリオ: 更新の結果が、メニュー OUCA のダイアログと、管理画面と復旧用のページの画面に出る';

  it(`${NAME}（工程の中で止まったときは、どこで止まったかと、今のバージョンを出す。止まった場所の記録は書く）`, () => {
    const spy = quietErrors();
    const gas = updateBook();
    flags().fail = 'align';
    loader.menuUpdate_();
    expect(gas.alertCalls[1]).toMatchObject({
      title: LOADER_TEXTS.updateTitle,
      text: updateResultText({ result: 'failed', stoppedAt: 'align', systemVersion: NEW }),
    });
    expect(gas.properties()[STOPPED]).toBe('align');
    expect(gas.alerts.join('\n')).not.toContain('secret@example.com');
    expect(logged(spy)).toEqual(['menuUpdate_: failed: module.align Error']);
  });

  it(`${NAME}（保存で止まったときは、今のバージョンは変わらず v1.2.0 のまま。ログの止まった所は loader.update）`, () => {
    const spy = quietErrors();
    const gas = updateBook({ gasOptions: { codeWriteMangles: true } });
    loader.menuUpdate_();
    expect(gas.alerts.at(-1)).toBe(
      updateResultText({ result: 'failed', stoppedAt: 'save', systemVersion: OLD }),
    );
    expect(gas.properties()[STOPPED]).toBe('save');
    expect(logged(spy)).toEqual(['menuUpdate_: failed: loader.update Error']);
  });

  it(`${NAME}（止まった後にもう一度押して最後まで進むと、止まった場所の記録は消え、更新した結果が出る）`, () => {
    quietErrors();
    const gas = updateBook();
    flags().fail = 'republish';
    loader.menuUpdate_();
    flags().fail = undefined;
    gas.resetRecords();
    loader.menuUpdate_();
    expect(gas.alerts.at(-1)).toBe(
      updateResultText({ result: 'same', systemVersion: NEW, republish: 'done' }),
    );
    expect(gas.properties()[STOPPED]).toBeUndefined();
  });

  it(`${NAME}（取得できない、バンドルの形が違う、タブが欠けているときは、確認を出さず、理由の文を出して終わる。止まった場所は書かず、ロックも取らない）`, () => {
    const cases: [
      string,
      (gas: ReturnType<typeof updateBook>) => void,
      Parameters<typeof updateResultText>[0],
    ][] = [
      [
        '取得できない',
        (gas) => (gas.config.fetchResponse = 'throw'),
        { result: 'failed', reason: 'fetch' },
      ],
      [
        '形が違う',
        (gas) => setRelease(gas, { raw: '{ not json' }),
        { result: 'failed', reason: 'shape' },
      ],
      [
        'タブが欠けている',
        (gas) => gas.removeTab('DB'),
        { result: 'failed', reason: 'missingTabs', missing: ['DB'] },
      ],
    ];
    for (const [state, arrange, outcome] of cases) {
      const gas = updateBook();
      arrange(gas);
      gas.resetRecords();
      loader.menuUpdate_();
      expect(gas.alertCalls, state).toHaveLength(1);
      expect(gas.alerts[0], state).toBe(updateResultText(outcome));
      expect(gas.propertyWrites, state).toEqual([]);
      expect(gas.lockCalls, state).toEqual([]);
      vi.unstubAllGlobals();
    }
  });

  it(`${NAME}（工程の外の例外（スクリプトのプロパティが読めない）は、操作を完了できなかった文）`, () => {
    const spy = quietErrors();
    const gas = updateBook({ gasOptions: { getPropertiesThrows: true } });
    loader.menuUpdate_();
    expect(gas.alerts).toEqual([LOADER_TEXTS.menuFailed]);
    expect(logged(spy)).toEqual(['menuUpdate_: failed: props Exception']);
  });

  it(`${NAME}（初期設定が済んでいないときは、初期設定が済んでいない旨を出し、取得しない）`, () => {
    const gas = updateBook();
    gas.setPointer(null);
    loader.menuUpdate_();
    loader.menuRollback_();
    expect(gas.alerts).toEqual([LOADER_TEXTS.menuNotSetUp, LOADER_TEXTS.menuNotSetUp]);
    expect(gas.fetchCalls).toEqual([]);
  });
});

describe('シナリオ: `_コード` が読めないときは、「システムを更新」で直せる（メニュー）', () => {
  const NAME = 'シナリオ: `_コード` が読めないときは、「システムを更新」で直せる';

  it(`${NAME}（メニュー OUCA の「システムを更新」を押すと、_コード タブが作られ、隠れ、保護され、色が付き、最新のバンドルが保存されて指定が切り替わる）`, () => {
    const gas = updateBook({ latest: OLD });
    gas.removeCodeTab();
    gas.resetRecords();
    loader.menuUpdate_();
    expect(gas.alertCalls[1]!.text).toBe(
      updateResultText({
        result: 'updated',
        systemVersion: OLD,
        previousVersion: null,
        republish: 'done',
      }),
    );
    const tab = gas.tab('_コード')!;
    expect(tab.hidden).toBe(true);
    expect(tab.protections).toMatchObject([{ scope: 'sheet', warningOnly: true }]);
    expect(tab.tabColor).toBe(COLOR_CODES.blue);
    expect(pointerOf(gas)).toMatchObject({ slot: 'A', prev: null });
    expect(getVersion().data).toMatchObject({ systemVersion: OLD });
  });
});

describe('シナリオ: 前のバージョンに戻す（メニュー）', () => {
  const NAME = 'シナリオ: 前のバージョンに戻す';
  const updated = () => {
    const gas = updateBook();
    expect(applyUpdate().data.result).toBe('updated');
    gas.resetRecords();
    flags().calls.length = 0;
    return gas;
  };

  it(`${NAME}（確認の後に「はい」を押すと戻り、戻したことが題名つきのダイアログに出る。GitHub には接続しない）`, () => {
    const gas = updated();
    loader.menuRollback_();
    expect(gas.alertCalls[0]).toEqual({
      title: LOADER_TEXTS.rollbackTitle,
      text: rollbackConfirmText({ previousVersion: OLD, currentVersion: NEW }),
      buttons: 'YES_NO',
    });
    expect(gas.alertCalls[1]).toMatchObject({
      title: LOADER_TEXTS.rollbackTitle,
      text: rollbackResultText({ result: 'rolledBack', systemVersion: OLD, republish: 'done' }),
    });
    expect(pointerOf(gas)).toEqual({ slot: 'A', id: 'id-a', prev: null });
    expect(catalogVersion()).toBe(OLD);
    expect(gas.fetchCalls).toEqual([]);
  });

  it(`${NAME}（今のバージョンが読めないときも、戻せる。確認の文は読めない場合のもの）`, () => {
    const gas = updated();
    gas.setPointer({ slot: 'B', id: 'broken', prev: { slot: 'A', id: 'id-a' } });
    loader.menuRollback_();
    expect(gas.alertCalls[0]!.text).toBe(
      rollbackConfirmText({ previousVersion: OLD, currentVersion: null }),
    );
    expect(pointerOf(gas)).toEqual({ slot: 'A', id: 'id-a', prev: null });
  });

  it(`${NAME}（戻した先が公開を押し直す必要のある形式のときは、戻した文の後に、公開を押し直す文が付く）`, () => {
    const gas = updated();
    flags().republish = 'needsRepublish';
    loader.menuRollback_();
    expect(gas.alertCalls[1]!.text).toBe(
      rollbackResultText({
        result: 'rolledBack',
        systemVersion: OLD,
        republish: 'needsRepublish',
      }),
    );
    expect(gas.alertCalls[1]!.text).toContain(LOADER_TEXTS.needsRepublishAfterRollback);
  });

  it(`${NAME}（確認の後、ロックが取れなければ、ほかの操作が動いている旨を出し、何も変えない）`, () => {
    const gas = updated();
    gas.config.lockAcquired = false;
    const before = stateOf(gas);
    loader.menuRollback_();
    expect(gas.alerts.at(-1)).toBe(LOADER_TEXTS.busy);
    expect(stateOf(gas)).toEqual(before);
  });

  it(`${NAME}（確認を出した後、「はい」の前にほかの操作で戻されたときは、「はい」の後に戻す先がない旨を出し、何も変えない）`, () => {
    const gas = updated();
    gas.config.onAlert = () => {
      gas.config.onAlert = null;
      expect(rollbackOp().data.result).toBe('rolledBack');
    };
    loader.menuRollback_();
    expect(gas.alerts.at(-1)).toBe(rollbackResultText({ result: 'nothingToRollBack' }));
    expect(pointerOf(gas)).toEqual({ slot: 'A', id: 'id-a', prev: null });
  });
});

describe('シナリオ: 戻す先がないときは何もしない（メニュー）', () => {
  const NAME = 'シナリオ: 戻す先がないときは何もしない';

  it(`${NAME}（戻す先がないことを知らせ、確認は出さず、ロックも取らず、何も変えない）`, () => {
    const gas = updateBook();
    const before = stateOf(gas);
    loader.menuRollback_();
    expect(gas.alertCalls).toHaveLength(1);
    expect(gas.alerts[0]).toBe(rollbackResultText({ result: 'nothingToRollBack' }));
    expect(stateOf(gas)).toEqual(before);
    expect(gas.lockCalls).toEqual([]);
    expect(gas.propertyWrites).toEqual([]);
  });
});

describe('シナリオ: 管理画面と復旧用のページからの更新は、確認と更新の2回の呼び出しになる（メニューとの対応）', () => {
  const NAME = 'シナリオ: 管理画面と復旧用のページからの更新は、確認と更新の2回の呼び出しになる';

  it(`${NAME}（管理画面の確認が返すバージョンと、メニューの確認の文のバージョンは同じ）`, () => {
    const gas = updateBook({ latestNotes: NOTES });
    const check = checkUpdate().data as { version: string; currentVersion: string; notes: string };
    loader.menuUpdate_();
    expect(gas.alertCalls[0]!.text).toBe(
      updateConfirmText({
        version: check.version,
        currentVersion: check.currentVersion,
        notes: check.notes,
        same: false,
      }),
    );
  });
});
