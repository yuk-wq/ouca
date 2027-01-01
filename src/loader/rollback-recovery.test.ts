// #293。前のバージョンに戻すときの、止まった工程の記録と、公開のやり直しの記録（docs/to-be/spec/loader.md §15.5、§15.7）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { moduleSource } from '../../test/fakes/gas';
import {
  NEEDS_REPUBLISH,
  NEW,
  OLD,
  STOPPED,
  applyUpdate,
  flags,
  getVersion,
  pointerOf,
  resetFlags,
  rollbackOp,
  updateBook,
} from '../../test/fakes/update-helpers';
import * as loader from './main';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetFlags();
});

const quietErrors = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);

/** 新しいバージョンに切り替わった後、公開のやり直しで止まった状態 */
function stoppedAfterSwitch(options: Parameters<typeof updateBook>[0] = {}) {
  quietErrors();
  const gas = updateBook(options);
  flags().fail = 'republish';
  expect(applyUpdate().data).toMatchObject({ result: 'failed', stoppedAt: 'republish' });
  delete flags().fail;
  expect(gas.properties()[STOPPED]).toBe('republish');
  return gas;
}

function updated(options: Parameters<typeof updateBook>[0] = {}) {
  const gas = updateBook(options);
  expect(applyUpdate().data.result).toBe('updated');
  return gas;
}

/** 指定した鍵だけ、スクリプトのプロパティの操作を例外にする */
function breakProperty(method: 'setProperty' | 'deleteProperty', key: string): void {
  const properties = PropertiesService.getScriptProperties();
  const original = properties[method].bind(properties) as (...args: string[]) => unknown;
  vi.spyOn(properties, method).mockImplementation(((...args: string[]) => {
    if (args[0] === key) throw new Error('Service error');
    return original(...args);
  }) as never);
}

describe('シナリオ: 更新が途中で止まった後に前のバージョンへ戻すと停止記録が消える', () => {
  const NAME = 'シナリオ: 更新が途中で止まった後に前のバージョンへ戻すと停止記録が消える';

  it(`${NAME}（rollbackSystem の後は OUCA_L_STOPPED_AT がなく、getSystemVersion の stoppedAt は null）`, () => {
    const gas = stoppedAfterSwitch();
    expect(rollbackOp().data).toMatchObject({ result: 'rolledBack', systemVersion: OLD });
    expect(gas.properties()[STOPPED]).toBeUndefined();
    expect(getVersion().data).toMatchObject({ systemVersion: OLD, stoppedAt: null });
  });

  it(`${NAME}（メニュー OUCA の「前のバージョンに戻す」でも消える）`, () => {
    const gas = stoppedAfterSwitch();
    loader.menuRollback_();
    expect(pointerOf(gas).slot).toBe('A');
    expect(gas.properties()[STOPPED]).toBeUndefined();
  });

  it(`${NAME}（戻した先の republish が needsRepublish でも消える。再公開が必要なことは別の記録で知らせる）`, () => {
    const gas = stoppedAfterSwitch();
    flags().fail = 'republish';
    expect(rollbackOp().data).toMatchObject({ republish: 'needsRepublish' });
    expect(gas.properties()[STOPPED]).toBeUndefined();
    expect(gas.properties()[NEEDS_REPUBLISH]).toBeDefined();
  });

  it(`${NAME}（戻す先がないときは、記録を残す）`, () => {
    const gas = updated();
    rollbackOp();
    gas.setProperty(STOPPED, 'fetch');
    expect(rollbackOp().data).toEqual({ result: 'nothingToRollBack' });
    expect(gas.properties()[STOPPED]).toBe('fetch');
  });

  it(`${NAME}（記録の削除が例外でも、戻したことを返す）`, () => {
    const gas = stoppedAfterSwitch();
    breakProperty('deleteProperty', STOPPED);
    expect(rollbackOp().data).toMatchObject({ result: 'rolledBack', systemVersion: OLD });
    expect(pointerOf(gas).slot).toBe('A');
  });
});

describe('シナリオ: 戻した先の再公開が例外または不正な返り値になっても再公開の印が残る', () => {
  const NAME = 'シナリオ: 戻した先の再公開が例外または不正な返り値になっても再公開の印が残る';

  const cases: [string, () => ReturnType<typeof updateBook>][] = [
    [
      'republish が例外を投げる',
      () => {
        const gas = updated();
        flags().fail = 'republish';
        return gas;
      },
    ],
    [
      'republish の返り値が3つの値でない',
      () => {
        const gas = updated();
        flags().republish = 'unexpected';
        return gas;
      },
    ],
    [
      '戻した先のモジュールに republish の欄がない',
      () => updated({ currentCode: moduleSource({ api: '() => 1' }) }),
    ],
  ];

  for (const [state, arrange] of cases) {
    it(`${NAME}（${state}。OUCA_M_NEEDS_REPUBLISH に記録した日時を書き、needsRepublish を返す）`, () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-20T03:04:05Z'));
      const gas = arrange();
      expect(rollbackOp().data).toEqual({
        result: 'rolledBack',
        systemVersion: OLD,
        republish: 'needsRepublish',
      });
      expect(gas.properties()[NEEDS_REPUBLISH]).toBe('2026-12-20T12:04:05+09:00');
    });
  }

  it(`${NAME}（記録を書く処理が例外でも、戻したことと needsRepublish を返す）`, () => {
    const gas = updated();
    flags().fail = 'republish';
    breakProperty('setProperty', NEEDS_REPUBLISH);
    expect(rollbackOp().data).toEqual({
      result: 'rolledBack',
      systemVersion: OLD,
      republish: 'needsRepublish',
    });
    expect(pointerOf(gas).slot).toBe('A');
  });

  for (const outcome of ['done', 'notPublished']) {
    it(`${NAME}（republish が ${outcome} を返すときは、ローダーは記録を書かない）`, () => {
      const gas = updated();
      flags().republish = outcome;
      expect(rollbackOp().data).toMatchObject({ systemVersion: OLD, republish: outcome });
      expect(gas.properties()[NEEDS_REPUBLISH]).toBeUndefined();
    });
  }

  it(`${NAME}（戻す前の更新では、ローダーは記録を書かない。止まった工程で知らせる）`, () => {
    const gas = stoppedAfterSwitch();
    expect(pointerOf(gas).slot).toBe('B');
    expect(getVersion().data).toMatchObject({ systemVersion: NEW });
    expect(gas.properties()[NEEDS_REPUBLISH]).toBeUndefined();
  });
});
