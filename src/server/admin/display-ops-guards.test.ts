// T4-5（#30）。保存先の行0行/2行以上・競合・reorderRows・BUSY・入力形・T4-0枠組み一覧（display-ops.test.ts から分割）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BAND_TAB,
  FILTER_TAB,
  ITEM_TAB,
  NOT_FOUND,
  OPTION_TAB,
  SORT_TAB,
  acidUsedEverywhere,
  balanceGroup,
  balanceIds,
  call,
  display,
  headerOf,
  idsOnSheet,
  itemFields,
  keep,
  noChange,
  saveItem,
  setup,
  shown,
  targetsOf,
  tasteOptions,
  writes,
  writtenTabs,
} from '../../../test/helpers/display-ops';
import { BAND, FILTER, ITEM, SORT, patch } from '../../../test/helpers/menu-fixtures';
import { columnOfHeader } from '../../../test/helpers/publish-book';
import * as mod from '../module';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('シナリオ: 保存先の行が見つからない、または2行以上あると、保存せずに知らせる', () => {
  it('0行: places が空で column が null の INVALID。書かず、ロックも取らない', () => {
    const gas = setup();
    expect(
      call('saveItem', { id: 'i99999999', revision: 0, fields: itemFields(ITEM.roast) }),
    ).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '項目', places: [], column: null, message: NOT_FOUND('項目') }],
    });
    noChange(gas);
  });

  it('2行以上: 重なっている行（タブと行番号）をすべて知らせ、書かない', () => {
    const gas = setup((s) => patch(s.items, 4, { id: ITEM.roast }));
    expect(
      call('saveItem', { id: ITEM.roast, revision: 0, fields: itemFields(ITEM.acid) }),
    ).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: '項目',
          places: [
            { row: 2, rowId: ITEM.roast },
            { row: 4, rowId: ITEM.roast },
          ],
          column: 'ID',
          message:
            '保存できませんでした。項目 2行目と4行目の ID が重なっています。PC でスプレッドシートの「非表示のシートを表示」から項目タブを開き、増えた方の行の ID を消してから、もう一度操作してください。',
        },
      ],
    });
    noChange(gas);
  });

  it('区分け、絞り込み、並べ替えの保存と、区分けの削除も、0行と2行以上で INVALID', () => {
    const gas = setup((s) => {
      patch(s.bands, 4, { id: BAND.light });
      patch(s.filters, 4, { id: FILTER.taste });
      patch(s.sorts, 3, { id: SORT.recommended });
    });
    const bandFields = { item: '焙煎度', name: '浅め', from: 1, to: 2 };
    const filterFields = { label: 'x', target: '味わい', enabled: true };
    const sortFields = { label: 'x', target: '焙煎度', direction: '小さい順', enabled: true };
    for (const [op, args, tab] of [
      ['saveBand', { id: 'r99999999', revision: 0, fields: bandFields }, BAND_TAB],
      ['saveBand', { id: BAND.light, revision: 0, fields: bandFields }, BAND_TAB],
      ['deleteBand', { id: 'r99999999', revision: 0 }, BAND_TAB],
      ['deleteBand', { id: BAND.light, revision: 0 }, BAND_TAB],
      ['saveFilter', { id: 'f99999999', revision: 0, fields: filterFields }, FILTER_TAB],
      ['saveFilter', { id: FILTER.taste, revision: 0, fields: filterFields }, FILTER_TAB],
      ['saveSort', { id: 's99999999', revision: 0, fields: sortFields }, SORT_TAB],
      ['saveSort', { id: SORT.recommended, revision: 0, fields: sortFields }, SORT_TAB],
    ] as [string, unknown, string][]) {
      expect(call(op, args), op).toMatchObject({ ok: false, code: 'INVALID', errors: [{ tab }] });
    }
    noChange(gas);
  });
});

describe('シナリオ: 読んだ後に別の保存があれば、保存せずに知らせる', () => {
  it('読んだときの更新番号が3で、項目の行の更新番号が4。更新番号3つきで項目の名前を変える操作は、CONFLICT（鍵は行の ID）で、何も変えない', () => {
    const gas = setup((s) => patch(s.items, 3, { revision: 4 }));
    const res = saveItem(ITEM.acid, { name: '酸の強さ' }, 3);
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect((res as { currentRevisions: unknown }).currentRevisions).toEqual({ [ITEM.acid]: 4 });
    expect(writes(gas)).toEqual([]);
    expect(shown(gas, ITEM_TAB, 3, 'name')).toBe('酸味');
  });

  it('区分け、絞り込み、並べ替えの保存と、区分けの削除も、更新番号が違えば CONFLICT。文言は鍵が場所、選択肢は鍵が項目名', () => {
    const gas = setup((s) => {
      patch(s.bands, 3, { revision: 2 });
      patch(s.filters, 2, { revision: 2 });
      patch(s.sorts, 3, { revision: 2 });
      patch(s.texts, 2, { revision: 2 });
      s.options[0]!.revision = 2;
    });
    const cases: [string, unknown, Record<string, number>][] = [
      [
        'saveBand',
        { id: BAND.light, revision: 0, fields: { item: '焙煎度', name: 'x', from: 1, to: 2 } },
        { [BAND.light]: 2 },
      ],
      ['deleteBand', { id: BAND.light, revision: 0 }, { [BAND.light]: 2 }],
      [
        'saveFilter',
        { id: FILTER.taste, revision: 0, fields: { label: 'x', target: '味わい', enabled: true } },
        { [FILTER.taste]: 2 },
      ],
      [
        'saveSort',
        {
          id: SORT.light,
          revision: 0,
          fields: { label: 'x', target: '焙煎度', direction: '小さい順', enabled: true },
        },
        { [SORT.light]: 2 },
      ],
      ['saveText', { place: '見出し', revision: 0, text: 'x' }, { 見出し: 2 }],
      [
        'saveOptions',
        { item: '味わい', revision: 0, options: keep('ナッツ', 'ベリー') },
        { 味わい: 2 },
      ],
    ];
    for (const [op, args, revisions] of cases) {
      const res = call(op, args);
      expect(res, op).toMatchObject({ ok: false, code: 'CONFLICT' });
      expect((res as { currentRevisions: unknown }).currentRevisions, op).toEqual(revisions);
    }
    expect(writes(gas)).toEqual([]);
  });
});

describe('reorderRows（tab が項目、区分け、絞り込み、並べ替え）', () => {
  const cases: [string, () => { id: string; revision: number }[]][] = [
    [ITEM_TAB, () => display().items],
    [BAND_TAB, () => display().bands],
    [FILTER_TAB, () => display().filters],
    [SORT_TAB, () => display().sorts],
  ];

  it.each(cases)('%s: 一致すれば更新番号を変えずに並び替え、不一致は CONFLICT', (tab, rows) => {
    const gas = setup((s) => {
      patch(s.items, 3, { revision: 5 });
      patch(s.bands, 4, { revision: 5 });
      patch(s.filters, 4, { revision: 5 });
      patch(s.sorts, 3, { revision: 5 });
    });
    const before = targetsOf(rows());
    const positions = idsOnSheet(gas, tab).map((p) => p.row);
    const after = before.map((t) => t.id).reverse();
    expect(call('reorderRows', { tab, before, after })).toEqual({
      ok: true,
      data: { order: after },
    });
    expect(idsOnSheet(gas, tab)).toEqual(positions.map((row, i) => ({ row, id: after[i]! })));
    for (const { row, id } of idsOnSheet(gas, tab)) {
      expect(shown(gas, tab, row, 'revision'), `${id}`).toBe(
        String(before.find((t) => t.id === id)!.revision),
      );
    }
    expect(writtenTabs(gas)).toEqual([tab]);

    const gas2 = setup((s) => {
      patch(s.items, 3, { revision: 2 });
      patch(s.bands, 4, { revision: 2 });
      patch(s.filters, 4, { revision: 2 });
      patch(s.sorts, 3, { revision: 2 });
    });
    const current = rows();
    const stale = targetsOf(current).map((t) => ({ ...t, revision: 0 }));
    const res = call('reorderRows', {
      tab,
      before: stale,
      after: stale.map((t) => t.id).reverse(),
    });
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect((res as { currentRevisions: Record<string, number> }).currentRevisions).toEqual(
      Object.fromEntries(current.map((r) => [r.id, r.revision])),
    );
    expect(writes(gas2)).toEqual([]);
  });

  it('集合違いは BAD_REQUEST、重複 ID は INVALID、項目の並び替えは選択肢タブを書かない', () => {
    const gas = setup();
    const before = targetsOf(display().items);
    for (const after of [[ITEM.roast], [...before.map((t) => t.id).slice(1), 'i99999999']]) {
      expect(call('reorderRows', { tab: ITEM_TAB, before, after })).toMatchObject({
        ok: false,
        code: 'BAD_REQUEST',
      });
    }
    expect(writes(gas)).toEqual([]);
    call('reorderRows', { tab: ITEM_TAB, before, after: before.map((t) => t.id).reverse() });
    expect(writtenTabs(gas)).not.toContain(OPTION_TAB);

    const dup = setup((s) => patch(s.items, 4, { id: ITEM.roast }));
    const dupBefore = display().items.map((i) => ({ id: i.id, revision: i.revision }));
    expect(
      call('reorderRows', {
        tab: ITEM_TAB,
        before: dupBefore,
        after: dupBefore.map((t) => t.id).reverse(),
      }),
    ).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '項目', places: [{ row: 2 }, { row: 4 }], column: 'ID' }],
    });
    expect(writes(dup)).toEqual([]);
  });
});

describe('ロックが取れなければ、どの保存も、何も書かずに BUSY', () => {
  it('全表示設定操作が BUSY を返しシートに書かない', () => {
    const gas = setup((s) => {
      acidUsedEverywhere(s);
      balanceGroup(s);
      tasteOptions(s);
    });
    const items = display().items;
    const group = targetsOf(items.filter((i) => balanceIds.includes(i.id)));
    const itemTargets = targetsOf(items);
    const fields = itemFields(ITEM.acid);
    gas.config.lockAcquired = false;
    const calls: [string, unknown][] = [
      [
        'saveItem',
        {
          id: null,
          revision: null,
          fields: {
            ...fields,
            name: '風味',
            kind: '選択式（複数選択）',
            levels: null,
            group: '',
            display: 'チップ',
          },
        },
      ],
      ['saveItem', { id: ITEM.acid, revision: 0, fields: { ...fields, onCard: true } }],
      ['saveItem', { id: ITEM.acid, revision: 0, fields: { ...fields, name: '酸の強さ' } }],
      ['saveOptions', { item: '味わい', revision: 0, options: keep('ナッツ', 'ビター') }],
      ['renameGroup', { from: '味のバランス', to: '味の傾向', items: group }],
      [
        'saveBand',
        { id: BAND.light, revision: 0, fields: { item: '焙煎度', name: '浅い', from: 1, to: 2 } },
      ],
      ['deleteBand', { id: BAND.light, revision: 0 }],
      [
        'saveFilter',
        { id: FILTER.taste, revision: 0, fields: { label: '味', target: '味わい', enabled: true } },
      ],
      [
        'saveSort',
        {
          id: SORT.light,
          revision: 0,
          fields: { label: '浅', target: '焙煎度', direction: '小さい順', enabled: true },
        },
      ],
      ['saveText', { place: '見出し', revision: 0, text: 'x' }],
      [
        'reorderRows',
        { tab: ITEM_TAB, before: itemTargets, after: itemTargets.map((t) => t.id).reverse() },
      ],
    ];
    for (const [op, args] of calls) {
      expect(call(op, args), op).toMatchObject({ ok: false, code: 'BUSY' });
    }
    expect(writes(gas)).toEqual([]);
  });
});

describe('入力の形（admin(ctx, request) の args）', () => {
  const itemF = {
    name: 'X',
    kind: '有無',
    levels: null,
    endLow: '',
    endHigh: '',
    display: '',
    group: '',
    onCard: false,
    onDetail: true,
  };

  it.each<[string, string, unknown]>([
    ['saveItem', 'args がない', undefined],
    ['saveItem', 'fields がない', { id: ITEM.roast, revision: 0 }],
    ['saveItem', 'id だけ null', { id: null, revision: 0, fields: itemF }],
    ['saveItem', 'revision だけ null', { id: ITEM.roast, revision: null, fields: itemF }],
    ['saveItem', 'name が文字でない', { id: null, revision: null, fields: { ...itemF, name: 1 } }],
    [
      'saveItem',
      'onCard が真偽でない',
      { id: null, revision: null, fields: { ...itemF, onCard: 'true' } },
    ],
    ['saveItem', 'levels が文字', { id: null, revision: null, fields: { ...itemF, levels: '5' } }],
    ['saveOptions', 'item が文字でない', { item: 1, revision: 0, options: [] }],
    ['saveOptions', 'options が配列でない', { item: '味わい', revision: 0, options: 'x' }],
    [
      'saveOptions',
      'options の name が文字でない',
      { item: '味わい', revision: 0, options: [{ name: 1, previousName: null }] },
    ],
    [
      'saveOptions',
      'previousName が文字でも null でもない',
      { item: '味わい', revision: 0, options: [{ name: 'a', previousName: 1 }] },
    ],
    ['saveOptions', 'revision が負', { item: '味わい', revision: -1, options: [] }],
    ['renameGroup', 'from が文字でない', { from: 1, to: 'x', items: [] }],
    ['renameGroup', 'to が文字でない', { from: 'x', to: null, items: [] }],
    ['renameGroup', 'items が配列でない', { from: 'x', to: 'y', items: 'a' }],
    ['renameGroup', 'items の要素の形が違う', { from: 'x', to: 'y', items: [{ id: 'a' }] }],
    [
      'saveBand',
      'item が文字でない',
      { id: null, revision: null, fields: { item: 1, name: 'a', from: 1, to: 2 } },
    ],
    [
      'saveBand',
      'from が文字',
      { id: null, revision: null, fields: { item: 'a', name: 'a', from: '1', to: 2 } },
    ],
    ['deleteBand', 'id が文字でない', { id: 1, revision: 0 }],
    ['deleteBand', 'revision がない', { id: BAND.light }],
    [
      'saveFilter',
      'enabled が真偽でない',
      { id: null, revision: null, fields: { label: 'a', target: 'a', enabled: 1 } },
    ],
    [
      'saveSort',
      'direction が文字でない',
      {
        id: null,
        revision: null,
        fields: { label: 'a', target: 'a', direction: 1, enabled: true },
      },
    ],
    ['saveText', 'text がない', { place: '見出し', revision: 0 }],
    ['saveText', 'place が文字でない', { place: 1, revision: 0, text: 'x' }],
    ['reorderRows', 'before が配列でない（項目）', { tab: ITEM_TAB, before: 'x', after: [] }],
    [
      'reorderRows',
      'after の要素が文字でない（区分け）',
      { tab: BAND_TAB, before: [], after: [1] },
    ],
  ])('%s の %s は BAD_REQUEST。何も書かず、ロックも取らない', (op, _label, args) => {
    const gas = setup();
    expect(call(op, args)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    noChange(gas);
  });

  it('更新番号が空のままの項目の行（シートで直接足した）は 0 として読み、保存で 1 になる', () => {
    const gas = setup();
    SpreadsheetApp.getActive()!
      .getSheetByName(ITEM_TAB)!
      .getRange(2, columnOfHeader(gas, ITEM_TAB, headerOf(ITEM_TAB, 'revision')))
      .setValue('');
    expect(saveItem(ITEM.roast, { endLow: '浅い' }, 0)).toMatchObject({
      ok: true,
      data: { revision: 1 },
    });
  });
});

describe('シナリオ: このタスクの操作は、T4-0 の枠組みに載り、操作の一覧にある', () => {
  const OPS = [
    'getDisplaySettings',
    'saveItem',
    'saveOptions',
    'renameGroup',
    'saveBand',
    'deleteBand',
    'saveFilter',
    'saveSort',
    'saveText',
  ];

  it('adminOps に表示設定の9つの操作が入り、どれも admin から呼べ、返り値は JSON にできる', () => {
    expect(mod.adminOps).toEqual(expect.arrayContaining([...OPS, 'reorderRows']));
    setup();
    for (const op of OPS) expect(() => call(op, {}), op).not.toThrow();
    for (const res of [
      call('getDisplaySettings', {}),
      saveItem(ITEM.roast, { endLow: '浅い' }),
      saveItem(ITEM.roast, { endLow: '浅い' }, 9),
      call('saveItem', {}),
    ]) {
      expect(JSON.parse(JSON.stringify(res))).toEqual(res);
    }
  });
});
