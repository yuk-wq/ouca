// T4-5（#30）。項目属性・区分け・絞り込み・並べ替え・文言の保存、候補検証、getDisplaySettings（display-ops.test.ts から分割）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BAND_TAB,
  FILTER_TAB,
  ID_PATTERN,
  ITEM_TAB,
  NOT_FOUND,
  SORT_TAB,
  TEXT_TAB,
  call,
  display,
  noChange,
  raw,
  saveItem,
  setup,
  shown,
  writes,
  writtenTabs,
  type Display,
} from '../../../test/helpers/display-ops';
import { BAND, FILTER, ITEM, SORT, patch } from '../../../test/helpers/menu-fixtures';
import type { SaveRowData } from '../../shared/admin-api';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('シナリオ: 項目の属性を変えて保存できる', () => {
  it('段階の数・両端・表示・グループ・カード/詳細フラグが保存され、更新番号が上がり下書きのみ更新する', () => {
    const gas = setup();
    const res = saveItem(ITEM.roast, {
      levels: 8,
      endLow: '浅い',
      endHigh: '深い',
      display: 'バー',
      group: 'ロースト',
      onCard: false,
      onDetail: false,
    });
    expect(res).toEqual({ ok: true, data: { id: ITEM.roast, revision: 1, rewrittenTabs: [] } });
    expect(raw(gas, ITEM_TAB, 2, 'levels')).toBe(8);
    expect(shown(gas, ITEM_TAB, 2, 'endLow')).toBe('浅い');
    expect(shown(gas, ITEM_TAB, 2, 'endHigh')).toBe('深い');
    expect(shown(gas, ITEM_TAB, 2, 'display')).toBe('バー');
    expect(shown(gas, ITEM_TAB, 2, 'group')).toBe('ロースト');
    expect(raw(gas, ITEM_TAB, 2, 'onCard')).toBe(false);
    expect(raw(gas, ITEM_TAB, 2, 'onDetail')).toBe(false);
    expect(shown(gas, ITEM_TAB, 2, 'revision')).toBe('1');
    expect(shown(gas, ITEM_TAB, 2, 'name')).toBe('焙煎度');
    expect(shown(gas, ITEM_TAB, 3, 'revision')).toBe('0');
    expect(writtenTabs(gas)).toEqual(['項目']);
  });

  it("ほかの行の誤りは止めず、文字は先頭に ' を付けて書き、グループ変更は項目タブだけ書く", () => {
    const gas = setup((s) => patch(s.items, 3, { levels: null }));
    expect(saveItem(ITEM.roast, { endLow: '浅い' }).ok).toBe(true);
    expect(shown(gas, ITEM_TAB, 2, 'endLow')).toBe('浅い');

    const gas2 = setup();
    saveItem(ITEM.organic, { name: '=1+1', endLow: '2026/11/28' });
    const sent = gas2.writtenValues.flatMap((w) => w.values.flat());
    expect(sent).toContain("'=1+1");
    expect(sent).toContain("'2026/11/28");
    expect(sent).not.toContain('=1+1');

    const gas3 = setup();
    expect(saveItem(ITEM.acid, { group: '別の味' })).toMatchObject({
      ok: true,
      data: { rewrittenTabs: [] },
    });
    expect(shown(gas3, ITEM_TAB, 3, 'group')).toBe('別の味');
    expect(writtenTabs(gas3)).toEqual(['項目']);
  });
});

describe('シナリオ: 区分け、絞り込み、並べ替え、文言を保存できる', () => {
  it('区分けを追加、編集、削除でき、誤りがある区分けは書かない', () => {
    const gas = setup();
    expect(
      call('saveBand', {
        id: BAND.light,
        revision: 0,
        fields: { item: '焙煎度', name: '浅い', from: 1, to: 3 },
      }),
    ).toEqual({ ok: true, data: { id: BAND.light, revision: 1, rewrittenTabs: [] } });
    expect(shown(gas, BAND_TAB, 3, 'name')).toBe('浅い');
    expect(raw(gas, BAND_TAB, 3, 'to')).toBe(3);

    const added = call('saveBand', {
      id: null,
      revision: null,
      fields: { item: '焙煎度', name: '中', from: 3, to: 4 },
    });
    const data = (added as { data: SaveRowData }).data;
    expect(data.id).toMatch(ID_PATTERN('r'));
    expect(data.revision).toBe(1);
    expect(shown(gas, BAND_TAB, 5, 'id')).toBe(data.id);
    expect(writtenTabs(gas)).toEqual(['区分け']);

    expect(call('deleteBand', { id: BAND.light, revision: 1 })).toEqual({
      ok: true,
      data: { id: BAND.light },
    });
    expect(display().bands.map((b) => b.id)).toEqual([BAND.dark, data.id]);

    const gas2 = setup();
    expect(
      call('saveBand', {
        id: BAND.light,
        revision: 0,
        fields: { item: '焙煎度', name: '', from: 1, to: 2 },
      }),
    ).toMatchObject({ ok: false, code: 'INVALID', errors: [{ tab: '区分け' }] });
    noChange(gas2);
  });

  it('絞り込みと並べ替えを追加、編集できる', () => {
    const gas = setup();
    expect(
      call('saveFilter', {
        id: FILTER.taste,
        revision: 0,
        fields: { label: '味わい', target: '味わい', enabled: false },
      }),
    ).toMatchObject({ ok: true, data: { revision: 1 } });
    expect(raw(gas, FILTER_TAB, 2, 'enabled')).toBe(false);
    const fAdded = call('saveFilter', {
      id: null,
      revision: null,
      fields: { label: '産地', target: '産地', enabled: true },
    });
    expect((fAdded as { data: SaveRowData }).data.id).toMatch(ID_PATTERN('f'));
    expect(shown(gas, FILTER_TAB, 5, 'target')).toBe('産地');

    expect(
      call('saveSort', {
        id: SORT.light,
        revision: 0,
        fields: { label: '浅煎りが先', target: '焙煎度', direction: '小さい順', enabled: false },
      }),
    ).toMatchObject({ ok: true, data: { revision: 1 } });
    expect(shown(gas, SORT_TAB, 3, 'label')).toBe('浅煎りが先');
    const sAdded = call('saveSort', {
      id: null,
      revision: null,
      fields: { label: '深煎りから', target: '焙煎度', direction: '大きい順', enabled: true },
    });
    expect((sAdded as { data: SaveRowData }).data.id).toMatch(ID_PATTERN('s'));
    expect(shown(gas, SORT_TAB, 5, 'direction')).toBe('大きい順');
    expect(writtenTabs(gas)).toEqual(['絞り込み', '並べ替え'].sort());
  });

  it("文言を保存/空にでき、数式対策の ' が付き、0行・2行以上は INVALID", () => {
    const gas = setup();
    expect(
      call('saveText', { place: 'タグライン', revision: 0, text: '新しいタグライン' }),
    ).toEqual({ ok: true, data: { revision: 1 } });
    expect(shown(gas, TEXT_TAB, 3, 'text')).toBe('新しいタグライン');
    expect(shown(gas, TEXT_TAB, 2, 'text')).toBe('COFFEE MENU');
    expect(call('saveText', { place: '見出し', revision: 0, text: '' })).toMatchObject({
      ok: true,
      data: { revision: 1 },
    });
    expect(shown(gas, TEXT_TAB, 2, 'text')).toBe('');

    const gas2 = setup();
    call('saveText', { place: '見出し', revision: 0, text: '=1+1' });
    call('saveFilter', {
      id: FILTER.taste,
      revision: 0,
      fields: { label: '+81', target: '味わい', enabled: true },
    });
    const sent = gas2.writtenValues.flatMap((w) => w.values.flat());
    expect(sent).toContain("'=1+1");
    expect(sent).toContain("'+81");

    const gas3 = setup((s) => patch(s.texts, 4, { place: '見出し' }));
    expect(call('saveText', { place: '完了の文', revision: 0, text: 'x' })).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '文言', places: [], column: null, message: NOT_FOUND('文言') }],
    });
    expect(call('saveText', { place: '見出し', revision: 0, text: 'x' })).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '文言', places: [{ row: 2 }, { row: 4 }], column: '場所' }],
    });
    noChange(gas3);
  });
});

describe('シナリオ: 絞り込みに、対象の候補にない値は指定できない', () => {
  it('項目にない名前と区分けのない段階評価は INVALID、選択式・グループ名は保存できる', () => {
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
  });
});

describe('シナリオ: 並べ替えに、対象の候補にない値は指定できない', () => {
  it('項目にない名前と段階評価でない項目（味わい）は INVALID で書かない', () => {
    const gas = setup();
    expect(
      call('saveSort', {
        id: null,
        revision: null,
        fields: { label: 'x', target: '焙煎', direction: '小さい順', enabled: true },
      }),
    ).toMatchObject({ ok: false, code: 'INVALID', errors: [{ tab: '並べ替え' }] });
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
  it('デカフェ、新着、カテゴリ、お気に入り、価格、おすすめ順を指定できる', () => {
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
  it('6つのデータを1回で返し、空の ID には ID を振って返し、ロック不可なら BUSY', () => {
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
    expect(data.optionColumns).toEqual([
      { item: '味わい', options: ['ナッツ', 'ベリー'], revision: 0 },
      { item: '産地', options: ['ブラジル'], revision: 0 },
    ]);
    expect(data.bands.map((b) => b.id)).toEqual([BAND.light, BAND.dark]);
    expect(data.filters.map((f) => f.id)).toEqual([FILTER.taste, FILTER.roast]);
    expect(data.sorts.map((s) => s.id)).toEqual([SORT.recommended, SORT.light, SORT.cheap]);
    expect(data.texts.map((t) => t.place)).toEqual(['見出し', 'タグライン', '注文ボタン']);

    const gas = setup((s) => {
      patch(s.items, 3, { id: '' });
      patch(s.bands, 3, { id: '' });
      patch(s.filters, 4, { id: '' });
      patch(s.sorts, 2, { id: '' });
    });
    const d2 = display();
    expect(d2.items[1]!.id).toMatch(ID_PATTERN('i'));
    expect(d2.bands[0]!.id).toMatch(ID_PATTERN('r'));
    expect(d2.filters[1]!.id).toMatch(ID_PATTERN('f'));
    expect(d2.sorts[0]!.id).toMatch(ID_PATTERN('s'));
    expect(d2.items[0]!.id).toBe(ITEM.roast);
    expect(shown(gas, ITEM_TAB, 3, 'id')).toBe(d2.items[1]!.id);

    const busy = setup((s) => patch(s.bands, 3, { id: '' }));
    busy.config.lockAcquired = false;
    expect(call('getDisplaySettings', {})).toMatchObject({ ok: false, code: 'BUSY' });
    expect(writes(busy)).toEqual([]);

    const clean = setup();
    expect(call('getDisplaySettings', {}).ok).toBe(true);
    noChange(clean);
  });
});
