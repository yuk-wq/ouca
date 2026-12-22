// T4-5（#30）。絞り込み・並べ替えの対象候補の検証、組み込み候補、getDisplaySettings（display-ops.test.ts から分割）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FILTER_TAB,
  ID_PATTERN,
  ITEM_TAB,
  SORT_TAB,
  call,
  display,
  noChange,
  setup,
  shown,
  writes,
  writtenTabs,
  type Display,
} from '../../../test/helpers/display-ops';
import { BAND, FILTER, ITEM, SORT, patch } from '../../../test/helpers/menu-fixtures';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('シナリオ: 絞り込みに、対象の候補にない値は指定できない', () => {
  it('項目タブにない項目名を絞り込みの対象にする保存は、入力の誤り（INVALID。column は対象）で拒否し、どのタブも変えない', () => {
    const gas = setup();
    for (const args of [
      { id: null, revision: null, fields: { label: 'x', target: '焙煎', enabled: true } },
      { id: FILTER.taste, revision: 0, fields: { label: '味わい', target: '焙煎', enabled: true } },
    ]) {
      const res = call('saveFilter', args);
      expect(res).toMatchObject({ ok: false, code: 'INVALID', errors: [{ tab: '絞り込み' }] });
      expect((res as { errors: { message: string }[] }).errors[0]!.message).toContain(
        '対象『焙煎』が見つかりません',
      );
    }
    noChange(gas);
  });

  it('候補は、グループの名前、有無と選択式の項目名、段階評価の項目名（区分けがあるもの）。区分けのない段階評価の項目を使う絞り込みは、区分けがないと拒否する', () => {
    const gas = setup();
    expect(
      call('saveFilter', {
        id: null,
        revision: null,
        fields: { label: '産地', target: '産地', enabled: true },
      }).ok,
    ).toBe(true);
    expect(
      call('saveFilter', {
        id: null,
        revision: null,
        fields: { label: '味', target: '味のバランス', enabled: true },
      }).ok,
    ).toBe(true);
    const res = call('saveFilter', {
      id: null,
      revision: null,
      fields: { label: '酸味', target: '酸味', enabled: true },
    });
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    expect((res as { errors: { message: string }[] }).errors[0]!.message).toContain(
      '対象『酸味』に区分けがありません',
    );
    expect(writtenTabs(gas)).toEqual(['絞り込み']);
  });
});

describe('シナリオ: 並べ替えに、対象の候補にない値は指定できない', () => {
  it('項目タブにない項目名を並べ替えの対象にする保存は、入力の誤り（INVALID）で拒否し、どのタブも変えない', () => {
    const gas = setup();
    const res = call('saveSort', {
      id: null,
      revision: null,
      fields: { label: 'x', target: '焙煎', direction: '小さい順', enabled: true },
    });
    expect(res).toMatchObject({ ok: false, code: 'INVALID', errors: [{ tab: '並べ替え' }] });
    noChange(gas);
  });

  it('段階評価でない項目（味わい）も、対象にできない', () => {
    const gas = setup();
    const res = call('saveSort', {
      id: SORT.light,
      revision: 0,
      fields: { label: '浅煎りから', target: '味わい', direction: '小さい順', enabled: true },
    });
    expect(res).toMatchObject({ ok: false, code: 'INVALID', errors: [{ tab: '並べ替え' }] });
    expect((res as { errors: { message: string }[] }).errors[0]!.message).toContain(
      '対象『味わい』',
    );
    noChange(gas);
  });
});

describe('シナリオ: 組み込みの候補は、項目タブにない名前でも指定できる', () => {
  it('項目タブにない「デカフェ」を絞り込みに、「新着」を並べ替えに指定すると、保存される', () => {
    const gas = setup();
    expect(
      call('saveFilter', {
        id: null,
        revision: null,
        fields: { label: 'デカフェのみ', target: 'デカフェ', enabled: true },
      }),
    ).toMatchObject({ ok: true });
    expect(
      call('saveSort', {
        id: null,
        revision: null,
        fields: { label: 'NEW を先に', target: '新着', direction: '大きい順', enabled: true },
      }),
    ).toMatchObject({ ok: true });
    expect(shown(gas, FILTER_TAB, 5, 'target')).toBe('デカフェ');
    expect(shown(gas, SORT_TAB, 5, 'target')).toBe('新着');
  });

  it('組み込みの候補（カテゴリ、お気に入り、価格、おすすめ順）も指定できる', () => {
    setup();
    for (const target of ['カテゴリ', 'お気に入り']) {
      expect(
        call('saveFilter', {
          id: null,
          revision: null,
          fields: { label: target, target, enabled: true },
        }).ok,
        target,
      ).toBe(true);
    }
    expect(
      call('saveSort', {
        id: null,
        revision: null,
        fields: { label: '安い順', target: '価格', direction: '小さい順', enabled: true },
      }).ok,
    ).toBe(true);
    expect(
      call('saveSort', {
        id: null,
        revision: null,
        fields: { label: 'おすすめ', target: 'おすすめ順', direction: '', enabled: true },
      }).ok,
    ).toBe(true);
  });
});

describe('getDisplaySettings', () => {
  it('項目、選択肢の列、区分け、絞り込み、並べ替え、文言を1回で返す（豆は返さない）', () => {
    setup();
    const res = call('getDisplaySettings', {});
    expect(res.ok).toBe(true);
    const data = (res as { data: Display }).data;
    expect(Object.keys(data).sort()).toEqual([
      'bands',
      'filters',
      'items',
      'optionColumns',
      'sorts',
      'texts',
    ]);
    expect(data.items.map((i) => i.name)).toEqual([
      '焙煎度',
      '酸味',
      '味わい',
      '産地',
      'オーガニック',
    ]);
    expect(data.items[0]).toMatchObject({
      id: ITEM.roast,
      kind: '段階評価',
      levels: 7,
      revision: 0,
    });
    expect(data.optionColumns).toEqual([
      { item: '味わい', options: ['ナッツ', 'ベリー'], revision: 0 },
      { item: '産地', options: ['ブラジル'], revision: 0 },
    ]);
    expect(data.bands.map((b) => b.id)).toEqual([BAND.light, BAND.dark]);
    expect(data.filters.map((f) => f.id)).toEqual([FILTER.taste, FILTER.roast]);
    expect(data.sorts.map((s) => s.id)).toEqual([SORT.recommended, SORT.light, SORT.cheap]);
    expect(data.texts.map((t) => t.place)).toEqual(['見出し', 'タグライン', '注文ボタン']);
  });

  it('空の ID に、それぞれのタブの形の ID を振ってから返し、すでにある ID は変えない', () => {
    const gas = setup((s) => {
      patch(s.items, 3, { id: '' });
      patch(s.bands, 3, { id: '' });
      patch(s.filters, 4, { id: '' });
      patch(s.sorts, 2, { id: '' });
    });
    const data = display();
    expect(data.items[1]!.id).toMatch(ID_PATTERN('i'));
    expect(data.bands[0]!.id).toMatch(ID_PATTERN('r'));
    expect(data.filters[1]!.id).toMatch(ID_PATTERN('f'));
    expect(data.sorts[0]!.id).toMatch(ID_PATTERN('s'));
    expect(data.items[0]!.id).toBe(ITEM.roast);
    expect(shown(gas, ITEM_TAB, 3, 'id')).toBe(data.items[1]!.id);
  });

  it('空の ID を振るためのロックが取れなければ BUSY。空の ID がなければ、ロックを取らず、何も書かない', () => {
    const gas = setup((s) => patch(s.bands, 3, { id: '' }));
    gas.config.lockAcquired = false;
    expect(call('getDisplaySettings', {})).toMatchObject({ ok: false, code: 'BUSY' });
    expect(writes(gas)).toEqual([]);
    const clean = setup();
    expect(call('getDisplaySettings', {}).ok).toBe(true);
    noChange(clean);
  });
});
