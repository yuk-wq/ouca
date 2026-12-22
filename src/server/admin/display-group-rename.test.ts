// T4-5（#30）。グループの名前変更と、ロックの中での読み直し確認（display-ops.test.ts から分割）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BEAN_TAB,
  FILTER_TAB,
  FILTER_X,
  ITEM_TAB,
  ITEM_X,
  OPTION_TAB,
  TEXT_TAB,
  balanceGroup,
  balanceIds,
  call,
  display,
  keep,
  noChange,
  onBeforeLock,
  optionValues,
  saveOptions,
  setCell,
  setup,
  shown,
  targetsOf,
  tasteOptions,
  writes,
  writtenTabs,
} from '../../../test/helpers/display-ops';
import { patch } from '../../../test/helpers/menu-fixtures';
import type { RowTarget } from '../../shared/admin-api';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('シナリオ: グループの名前を変えると、該当の項目の行と絞り込みの対象が書き換わる', () => {
  const rename = (to = '味の傾向', over: Partial<{ items: RowTarget[] }> = {}) =>
    call('renameGroup', {
      from: '味のバランス',
      to,
      items: targetsOf(display().items.filter((i) => balanceIds.includes(i.id))),
      ...over,
    });

  it('項目タブの4行のグループと、絞り込みの対象がすべて「味の傾向」になり、書き換えた行の更新番号が上がる', () => {
    const gas = setup(balanceGroup);
    const res = rename();
    expect(res).toEqual({
      ok: true,
      data: {
        revisions: Object.fromEntries(balanceIds.map((id) => [id, 1])),
        rewrittenTabs: ['項目', '絞り込み'],
      },
    });
    for (const row of [3, 7, 8, 9]) {
      expect(shown(gas, ITEM_TAB, row, 'group'), `${row}行目`).toBe('味の傾向');
      expect(shown(gas, ITEM_TAB, row, 'revision'), `${row}行目`).toBe('1');
    }
    expect(shown(gas, ITEM_TAB, 2, 'revision')).toBe('0');
    expect(shown(gas, FILTER_TAB, 3, 'target')).toBe('味の傾向');
    expect(shown(gas, FILTER_TAB, 3, 'revision')).toBe('1');
    expect(shown(gas, FILTER_TAB, 4, 'revision')).toBe('0');
    expect(shown(gas, FILTER_TAB, 3, 'label')).toBe('バランス');
    expect(writtenTabs(gas)).toEqual(['絞り込み', '項目']);
  });

  it('対象が古いグループの名前の絞り込みの行がなければ、rewrittenTabs は項目だけ', () => {
    setup((s) => {
      balanceGroup(s);
      s.filters.rows = s.filters.rows.filter((r) => r.id !== FILTER_X.balance);
      s.filters.rowNumbers = s.filters.rows.map((_, i) => [2, 4][i]!);
    });
    expect(rename()).toMatchObject({ ok: true, data: { rewrittenTabs: ['項目'] } });
  });

  it('to が既にあるグループの名前なら、まとまるのを許す', () => {
    const gas = setup((s) => {
      balanceGroup(s);
      patch(s.items, 2, { group: '別グループ' });
    });
    expect(rename('別グループ').ok).toBe(true);
    expect(shown(gas, ITEM_TAB, 3, 'group')).toBe('別グループ');
    expect(shown(gas, ITEM_TAB, 2, 'group')).toBe('別グループ');
  });

  it('to が空（全角の空白だけを含む）は BAD_REQUEST。何も書かない', () => {
    for (const to of ['', '　', ' 　 ']) {
      const gas = setup(balanceGroup);
      expect(rename(to)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
      noChange(gas);
    }
  });

  it('to が項目名と同じなら INVALID（グループの欄が項目名と同じです）。どのタブも変えない', () => {
    const gas = setup(balanceGroup);
    const res = rename('焙煎度');
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    const errors = (res as { errors: { tab: string; column: string; message: string }[] }).errors;
    expect(
      errors.some(
        (e) =>
          e.tab === '項目' &&
          e.column === 'グループ' &&
          e.message.includes('グループ『焙煎度』が、項目名と同じです'),
      ),
    ).toBe(true);
    noChange(gas);
  });

  it('to が組み込みの候補（お気に入り）と同じなら INVALID。どのタブも変えない', () => {
    const gas = setup(balanceGroup);
    const res = rename('お気に入り');
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    const errors = (res as { errors: { message: string }[] }).errors;
    expect(
      errors.some((e) => e.message.includes('グループ『お気に入り』が、組み込みの候補と同じです')),
    ).toBe(true);
    noChange(gas);
  });

  it('読んだときの更新番号が今と違えば、CONFLICT。currentRevisions の鍵は行の ID。何も書かない', () => {
    const gas = setup((s) => {
      balanceGroup(s);
      patch(s.items, 7, { revision: 3 });
    });
    const items = targetsOf(display().items.filter((i) => balanceIds.includes(i.id))).map((t) =>
      t.id === ITEM_X.sweet ? { ...t, revision: 2 } : t,
    );
    const res = rename('味の傾向', { items });
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(
      (res as { currentRevisions: Record<string, number> }).currentRevisions[ITEM_X.sweet],
    ).toBe(3);
    expect(writes(gas)).toEqual([]);
  });

  it('読んだ後にほかの画面が同じグループに項目を足していたら、CONFLICT。何も書かない', () => {
    const gas = setup(balanceGroup);
    const items = targetsOf(display().items.filter((i) => balanceIds.includes(i.id))).slice(0, 3);
    expect(rename('味の傾向', { items })).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(writes(gas)).toEqual([]);
  });

  it('読んだ後にグループから外れた項目があっても、CONFLICT', () => {
    const gas = setup((s) => {
      balanceGroup(s);
      patch(s.items, 9, { group: '' });
    });
    const items = [...balanceIds].map((id) => ({ id, revision: 0 }));
    expect(rename('味の傾向', { items })).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(writes(gas)).toEqual([]);
  });
});

describe('ロックの中で読み直していること（読んだ後、ロックを取るまでの間に別の保存があった場合）', () => {
  it('renameGroup: 同じグループに項目が足されたら、CONFLICT。何も書き換えない', () => {
    const gas = setup(balanceGroup);
    const items = targetsOf(display().items.filter((i) => balanceIds.includes(i.id)));
    onBeforeLock(() => {
      setCell(gas, ITEM_TAB, 10, 'id', 'i5x6c7v8b');
      setCell(gas, ITEM_TAB, 10, 'name', '別の処理の項目');
      setCell(gas, ITEM_TAB, 10, 'kind', '段階評価');
      setCell(gas, ITEM_TAB, 10, 'group', '味のバランス');
    });
    expect(call('renameGroup', { from: '味のバランス', to: '味の傾向', items })).toMatchObject({
      ok: false,
      code: 'CONFLICT',
    });
    expect(shown(gas, ITEM_TAB, 3, 'group')).toBe('味のバランス');
    expect(shown(gas, ITEM_TAB, 3, 'revision')).toBe('0');
    expect(shown(gas, FILTER_TAB, 3, 'target')).toBe('味のバランス');
  });

  it('renameGroup: 項目の更新番号が上がっていたら、CONFLICT（鍵は行の ID）。何も書き換えない', () => {
    const gas = setup(balanceGroup);
    const items = targetsOf(display().items.filter((i) => balanceIds.includes(i.id)));
    onBeforeLock(() => setCell(gas, ITEM_TAB, 7, 'revision', 1));
    const res = call('renameGroup', { from: '味のバランス', to: '味の傾向', items });
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(
      (res as { currentRevisions: Record<string, number> }).currentRevisions[ITEM_X.sweet],
    ).toBe(1);
    expect(shown(gas, ITEM_TAB, 3, 'group')).toBe('味のバランス');
    expect(shown(gas, FILTER_TAB, 3, 'target')).toBe('味のバランス');
  });

  it('saveOptions: 列の更新番号が上がっていたら、CONFLICT（鍵は項目名）。何も書き換えない', () => {
    const gas = setup(tasteOptions);
    onBeforeLock(() => {
      SpreadsheetApp.getActive()!.getSheetByName(OPTION_TAB)!.getRange(2, 1).setValue(3);
    });
    const res = saveOptions('味わい', [
      { name: '香ばしい', previousName: 'ナッツ' },
      ...keep('フルーティ', 'ビター'),
    ]);
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect((res as { currentRevisions: unknown }).currentRevisions).toEqual({ 味わい: 3 });
    expect(optionValues(gas, '味わい')).toEqual(['ナッツ', 'フルーティ', 'ビター']);
    expect(shown(gas, BEAN_TAB, 2, 'revision')).toBe('0');
  });

  it('saveText: 文言の行が2行になっていたら、INVALID（重なる行をすべて知らせる）。書かない', () => {
    const gas = setup();
    onBeforeLock(() => {
      setCell(gas, TEXT_TAB, 5, 'place', '見出し');
      setCell(gas, TEXT_TAB, 5, 'text', '別の処理');
    });
    const res = call('saveText', { place: '見出し', revision: 0, text: '新しい見出し' });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '文言', places: [{ row: 2 }, { row: 5 }], column: '場所' }],
    });
    expect(shown(gas, TEXT_TAB, 2, 'text')).toBe('COFFEE MENU');
    expect(shown(gas, TEXT_TAB, 2, 'revision')).toBe('0');
  });
});
