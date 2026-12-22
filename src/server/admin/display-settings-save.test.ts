// T4-5（#30）。項目属性・区分け・絞り込み・並べ替え・文言の保存（display-ops.test.ts から分割）。
// 候補検証と getDisplaySettings は display-targets-read.test.ts に分けている。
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
  writtenTabs,
} from '../../../test/helpers/display-ops';
import { BAND, FILTER, ITEM, SORT, patch } from '../../../test/helpers/menu-fixtures';
import type { SaveRowData } from '../../shared/admin-api';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('シナリオ: 項目の属性を変えて保存できる', () => {
  it('「焙煎度」の段階の数、両端の名前、表示のしかた、グループ、カードと詳細に出すかを変えて保存すると、行に送った内容が書かれ、更新番号が 1 上がる', () => {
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
    // ほかの行は変わらない
    expect(shown(gas, ITEM_TAB, 3, 'revision')).toBe('0');
  });

  it('内容は下書きのままで、公開するまでアプリには出ない（_公開データ を書かない）', () => {
    const gas = setup();
    saveItem(ITEM.roast, { endLow: '浅い' });
    expect(writtenTabs(gas)).toEqual(['項目']);
    expect(writtenTabs(gas)).not.toContain('_公開データ');
  });

  it('保存する行に関わらない誤り（ほかの行の前からある誤り）は、保存を止めない', () => {
    const gas = setup((s) => patch(s.items, 3, { levels: null }));
    expect(saveItem(ITEM.roast, { endLow: '浅い' }).ok).toBe(true);
    expect(shown(gas, ITEM_TAB, 2, 'endLow')).toBe('浅い');
  });

  it("項目名と説明の文字は、数式や日付にならないように、先頭に ' を付けた文字として書く", () => {
    const gas = setup();
    saveItem(ITEM.organic, { name: '=1+1', endLow: '2026/11/28' });
    const sent = gas.writtenValues.flatMap((w) => w.values.flat());
    expect(sent).toContain("'=1+1");
    expect(sent).toContain("'2026/11/28");
    expect(sent).not.toContain('=1+1');
  });

  it('グループの欄の保存（別のグループに移す）は、その項目の行だけを書き、ほかのタブは書かない', () => {
    const gas = setup();
    expect(saveItem(ITEM.acid, { group: '別の味' })).toMatchObject({
      ok: true,
      data: { rewrittenTabs: [] },
    });
    expect(shown(gas, ITEM_TAB, 3, 'group')).toBe('別の味');
    expect(writtenTabs(gas)).toEqual(['項目']);
  });
});

describe('シナリオ: 区分け、絞り込み、並べ替え、文言を保存できる', () => {
  it('区分けを追加、編集できる。新しい行は区分けの形の ID を振り、最後の行に足す', () => {
    const gas = setup();
    const edited = call('saveBand', {
      id: BAND.light,
      revision: 0,
      fields: { item: '焙煎度', name: '浅い', from: 1, to: 3 },
    });
    expect(edited).toEqual({ ok: true, data: { id: BAND.light, revision: 1, rewrittenTabs: [] } });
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
    expect(shown(gas, BAND_TAB, 5, 'name')).toBe('中');
    expect(writtenTabs(gas)).toEqual(['区分け']);
  });

  it('絞り込みを追加、編集できる。「使う」の切り替えもできる', () => {
    const gas = setup();
    const toggled = call('saveFilter', {
      id: FILTER.taste,
      revision: 0,
      fields: { label: '味わい', target: '味わい', enabled: false },
    });
    expect(toggled).toMatchObject({ ok: true, data: { revision: 1 } });
    expect(raw(gas, FILTER_TAB, 2, 'enabled')).toBe(false);
    const added = call('saveFilter', {
      id: null,
      revision: null,
      fields: { label: '産地', target: '産地', enabled: true },
    });
    const data = (added as { data: SaveRowData }).data;
    expect(data.id).toMatch(ID_PATTERN('f'));
    expect(shown(gas, FILTER_TAB, 5, 'target')).toBe('産地');
    expect(writtenTabs(gas)).toEqual(['絞り込み']);
  });

  it('並べ替えを追加、編集できる', () => {
    const gas = setup();
    const edited = call('saveSort', {
      id: SORT.light,
      revision: 0,
      fields: { label: '浅煎りが先', target: '焙煎度', direction: '小さい順', enabled: false },
    });
    expect(edited).toMatchObject({ ok: true, data: { revision: 1 } });
    expect(shown(gas, SORT_TAB, 3, 'label')).toBe('浅煎りが先');
    expect(raw(gas, SORT_TAB, 3, 'enabled')).toBe(false);
    const added = call('saveSort', {
      id: null,
      revision: null,
      fields: { label: '深煎りから', target: '焙煎度', direction: '大きい順', enabled: true },
    });
    expect((added as { data: SaveRowData }).data.id).toMatch(ID_PATTERN('s'));
    expect(shown(gas, SORT_TAB, 5, 'direction')).toBe('大きい順');
    expect(writtenTabs(gas)).toEqual(['並べ替え']);
  });

  it('文言を、場所で探して保存できる。更新番号が 1 上がり、ほかの場所は変わらない', () => {
    const gas = setup();
    expect(
      call('saveText', { place: 'タグライン', revision: 0, text: '新しいタグライン' }),
    ).toEqual({
      ok: true,
      data: { revision: 1 },
    });
    expect(shown(gas, TEXT_TAB, 3, 'text')).toBe('新しいタグライン');
    expect(shown(gas, TEXT_TAB, 3, 'revision')).toBe('1');
    expect(shown(gas, TEXT_TAB, 2, 'text')).toBe('COFFEE MENU');
    expect(shown(gas, TEXT_TAB, 2, 'revision')).toBe('0');
    expect(writtenTabs(gas)).toEqual(['文言']);
  });

  it('文言を空にして保存できる（既定の文言を使う）', () => {
    const gas = setup();
    expect(call('saveText', { place: '見出し', revision: 0, text: '' })).toMatchObject({
      ok: true,
      data: { revision: 1 },
    });
    expect(shown(gas, TEXT_TAB, 2, 'text')).toBe('');
  });

  it("文言と、絞り込み、並べ替えの名前は、数式や日付にならないように、先頭に ' を付けた文字として書く", () => {
    const gas = setup();
    call('saveText', { place: '見出し', revision: 0, text: '=1+1' });
    call('saveFilter', {
      id: FILTER.taste,
      revision: 0,
      fields: { label: '+81', target: '味わい', enabled: true },
    });
    const sent = gas.writtenValues.flatMap((w) => w.values.flat());
    expect(sent).toContain("'=1+1");
    expect(sent).toContain("'+81");
  });

  it('文言の場所が0行なら INVALID（places が空）、2行以上なら重なる行をすべて知らせる。書かない', () => {
    const gas = setup((s) => patch(s.texts, 4, { place: '見出し' }));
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
    noChange(gas);
  });

  it('区分けの行を削除できる。ほかの区分けの行は変わらない。rewrittenTabs などの欄はなく、id だけを返す', () => {
    const gas = setup();
    expect(call('deleteBand', { id: BAND.light, revision: 0 })).toEqual({
      ok: true,
      data: { id: BAND.light },
    });
    expect(display().bands.map((b) => b.id)).toEqual([BAND.dark]);
    expect(shown(gas, BAND_TAB, 3, 'name')).toBe('深め');
    expect(shown(gas, BAND_TAB, 3, 'revision')).toBe('0');
    expect(writtenTabs(gas)).not.toContain(ITEM_TAB);
  });

  it('保存する区分けの行の誤り（区分けの名前が空など）は INVALID で、書かない', () => {
    const gas = setup();
    const res = call('saveBand', {
      id: BAND.light,
      revision: 0,
      fields: { item: '焙煎度', name: '', from: 1, to: 2 },
    });
    expect(res).toMatchObject({ ok: false, code: 'INVALID', errors: [{ tab: '区分け' }] });
    noChange(gas);
  });
});
