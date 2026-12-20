// ホームの返り値 needsRepublish（docs/to-be/spec/admin-api.md §5.2、docs/to-be/spec/loader.md §15.5）。OUCA_M_NEEDS_REPUBLISH があるとき真。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bookWith, eightBeans } from '../../../test/helpers/publish-book';
import { ctxOf } from '../../../test/helpers/sheet-book';
import { getHome } from './publish-ops';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const homeData = () => {
  const result = getHome(ctxOf('1.3.0'), new Date('2026-12-20T03:04:05Z'));
  if (!result.ok) throw new Error('拒否された');
  return result.data as unknown as Record<string, unknown>;
};

describe('シナリオ: 作り直せないとき、前回の公開データのまま動き、公開を押し直すよう知らせる', () => {
  const NAME = 'シナリオ: 作り直せないとき、前回の公開データのまま動き、公開を押し直すよう知らせる';

  it(`${NAME}（管理画面のホームは、OUCA_M_NEEDS_REPUBLISH があるとき、needsRepublish が真）`, () => {
    const gas = bookWith(eightBeans());
    gas.setProperty('OUCA_M_NEEDS_REPUBLISH', '2026-12-20T12:04:05+09:00');
    expect(homeData().needsRepublish).toBe(true);
  });

  it(`${NAME}（記録がないときは偽。ホームを読むだけで、何も書かない）`, () => {
    const gas = bookWith(eightBeans());
    gas.resetRecords();
    expect(homeData().needsRepublish).toBe(false);
    expect(gas.propertyWrites).toEqual([]);
    expect(gas.sheetWrites).toEqual([]);
  });
});
