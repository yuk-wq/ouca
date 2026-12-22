// 「公開を押し直してください」の記録 OUCA_M_NEEDS_REPUBLISH を、公開が成功したときに消す（docs/to-be/spec/loader.md §15.5）。GAS のテストダブルでテストする。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ITEM, setValues } from '../../../test/helpers/menu-fixtures';
import { CLOCK, PUBLISHED_DATA, bookWith, eightBeans } from '../../../test/helpers/publish-book';
import { ctxOf } from '../../../test/helpers/sheet-book';
import { publishMenu } from './publish';

const NEEDS = 'OUCA_M_NEEDS_REPUBLISH';
const MARK = '2026-12-20T12:04:05+09:00';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('シナリオ: 作り直せないとき、前回の公開データのまま動き、公開を押し直すよう知らせる', () => {
  const NAME = 'シナリオ: 作り直せないとき、前回の公開データのまま動き、公開を押し直すよう知らせる';

  it(`${NAME}（「メニューを公開」が成功すると、今の形式で書き直されるので、OUCA_M_NEEDS_REPUBLISH を消す）`, () => {
    const gas = bookWith(eightBeans());
    gas.setProperty(NEEDS, MARK);
    publishMenu(ctxOf(), CLOCK);
    expect(gas.tab(PUBLISHED_DATA)!.display(1, 1)).not.toBe('');
    expect(gas.properties()[NEEDS]).toBeUndefined();
  });

  it(`${NAME}（消すのは、_公開データ を書いた後（公開が確定した後）。書く前に消さない）`, () => {
    const gas = bookWith(eightBeans());
    gas.setProperty(NEEDS, MARK);
    publishMenu(ctxOf(), CLOCK);
    const wrote = gas.events.findIndex((e) => e.startsWith(`sheet:${PUBLISHED_DATA}:setValues`));
    const deleted = gas.events.indexOf(`prop:delete:${NEEDS}`);
    expect(wrote).toBeGreaterThanOrEqual(0);
    expect(deleted).toBeGreaterThan(wrote);
  });

  it(`${NAME}（公開が成功しなかったとき（誤りがある、ロックが取れない、書く途中の失敗）は、消さない）`, () => {
    const roastEmpty = eightBeans();
    setValues(roastEmpty, 5, { [ITEM.acid]: 3 });
    const invalid = bookWith(roastEmpty);
    invalid.setProperty(NEEDS, MARK);
    publishMenu(ctxOf(), CLOCK);
    expect(invalid.alerts).toHaveLength(1);
    expect(invalid.properties()[NEEDS]).toBe(MARK);
    vi.unstubAllGlobals();

    const busy = bookWith(eightBeans());
    busy.setProperty(NEEDS, MARK);
    busy.config.lockAcquired = false;
    publishMenu(ctxOf(), CLOCK);
    expect(busy.properties()[NEEDS]).toBe(MARK);
    vi.unstubAllGlobals();

    const failing = bookWith(eightBeans());
    failing.setProperty(NEEDS, MARK);
    failing.config.throwOnTab = PUBLISHED_DATA;
    expect(() => publishMenu(ctxOf(), CLOCK)).toThrow();
    expect(failing.properties()[NEEDS]).toBe(MARK);
  });

  it(`${NAME}（記録がないときに公開しても、スクリプトのプロパティの削除を呼ばなくてよい。公開は成功する）`, () => {
    const gas = bookWith(eightBeans());
    publishMenu(ctxOf(), CLOCK);
    expect(gas.properties()[NEEDS]).toBeUndefined();
    expect(gas.tab(PUBLISHED_DATA)!.display(1, 1)).not.toBe('');
  });
});
