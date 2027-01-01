// T4-5（#30）。項目の追加・重複/空欄拒否・豆タブ列不変・選択肢列の自動作成。
// ほかのテストは display-items-rename / display-group-rename / display-options / display-settings-save / display-targets-read / display-ops-guards に分けている。
// テストダブルの違い得る点: 先頭が ' の文字を、テストダブルは ' を除いて残す（本物は未確認）。テストダブルに insertColumnsAfter を足して使っている（選択肢タブの最後の列まで見出しが埋まっているとき、列を足す）。本物の確認は U-4（#73）で行う。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BEAN_TAB,
  ID_PATTERN,
  ITEM_TAB,
  OPTION_TAB,
  call,
  display,
  newItem,
  noChange,
  optionCol,
  optionValues,
  raw,
  rowNamed,
  saveItem,
  saveOptions,
  setup,
  shown,
  writtenTabs,
} from '../../../test/helpers/display-ops';
import { ITEM, removeRow } from '../../../test/helpers/menu-fixtures';
import type { SaveRowData } from '../../shared/admin-api';
import { readMenuSheets } from '../../shared/menu/read';
import type { MenuSheets } from '../../shared/menu/types';
import type { ItemRow, OptionColumn } from '../../shared/types';
import { collectRawMenuSheets } from '../publish/collect';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('シナリオ: 選択式の項目（単一選択）を追加すると、関係するタブに一度にできる', () => {
  const withoutOrigin = (s: MenuSheets) => {
    removeRow(s.items, 5);
    s.options = s.options.filter((c) => c.item !== '産地');
  };

  it('項目タブに「産地」の行ができ、選択肢タブに「産地」の列ができ、スクリプトが項目の形の ID を振る', () => {
    const gas = setup(withoutOrigin);
    expect(rowNamed(gas, ITEM_TAB, 'name', '産地')).toEqual([]);
    const res = newItem();
    expect(res.ok).toBe(true);
    const data = (res as { data: SaveRowData }).data;
    expect(data.id).toMatch(ID_PATTERN('i'));
    expect(data.revision).toBe(1);
    expect(data.rewrittenTabs).toEqual(['選択肢']);
    const [row] = rowNamed(gas, ITEM_TAB, 'name', '産地');
    expect(row).toBeDefined();
    expect(shown(gas, ITEM_TAB, row!, 'id')).toBe(data.id);
    expect(shown(gas, ITEM_TAB, row!, 'kind')).toBe('選択式（単一選択）');
    expect(shown(gas, ITEM_TAB, row!, 'revision')).toBe('1');
    expect(optionCol(gas, '産地')).toBeGreaterThan(0);
    expect(optionValues(gas, 'タグ')).toEqual(['ナッツ', 'ベリー']);
  });

  it('足した列は、候補が空で、更新番号が数として読める', () => {
    setup(withoutOrigin);
    newItem();
    const column = readMenuSheets(collectRawMenuSheets(SpreadsheetApp.getActive()!)).options.find(
      (c) => c.item === '産地',
    );
    expect(column).toMatchObject({ options: [], revisionNotNumber: false });
  });

  it('項目の追加は、豆タブに列も行も書かない', () => {
    const gas = setup(withoutOrigin);
    newItem();
    expect(writtenTabs(gas)).toEqual(['選択肢', '項目']);
  });
});

describe('シナリオ: 選択式の項目（複数選択）を追加すると、選択肢タブに列ができる', () => {
  it('項目タブに「風味」の行ができ、選択肢タブに「風味」の列ができる', () => {
    const gas = setup();
    const res = newItem({ name: '風味', kind: '選択式（複数選択）' });
    expect(res).toMatchObject({ ok: true, data: { rewrittenTabs: ['選択肢'] } });
    expect(rowNamed(gas, ITEM_TAB, 'name', '風味')).toHaveLength(1);
    expect(optionCol(gas, '風味')).toBeGreaterThan(0);
    expect(optionValues(gas, '風味')).toEqual([]);
  });
});

describe('シナリオ: 選択式の項目（複数選択）を追加すると、選択肢タブに列ができる（見出しが最後の列まで埋まっているとき）', () => {
  it('選択肢タブの見出しが最後の列（26列目）まで項目名で埋まっていても、列を1つ足して書き、保存が通る', () => {
    const gas = setup((s) => {
      for (let c = 3; c <= 26; c++) {
        s.options.push({
          item: `列${c}`,
          columnNumber: c,
          options: [],
          revision: 0,
          revisionNotNumber: false,
        });
      }
    });
    const sheet = SpreadsheetApp.getActive()!.getSheetByName(OPTION_TAB)!;
    expect(sheet.getMaxColumns()).toBe(26);
    const res = newItem({ name: '風味', kind: '選択式（複数選択）' });
    expect(res).toMatchObject({ ok: true, data: { rewrittenTabs: ['選択肢'] } });
    expect(sheet.getMaxColumns()).toBe(27);
    expect(optionCol(gas, '風味')).toBe(27);
    expect(gas.tab(OPTION_TAB)!.display(1, 26)).toBe('列26');
    expect(gas.tab(OPTION_TAB)!.display(2, 27)).toBe('1');
  });
});

describe('シナリオ: 有無の項目を追加すると、選択肢タブには列ができない', () => {
  it('項目タブに「有機」の行ができ、選択肢タブには列も書き込みもない。rewrittenTabs は空', () => {
    const gas = setup();
    const before = gas.tab(OPTION_TAB)!.displayRow(1, 26);
    const res = newItem({ name: '有機', kind: '有無', display: '' });
    expect(res).toMatchObject({ ok: true, data: { rewrittenTabs: [] } });
    expect(rowNamed(gas, ITEM_TAB, 'name', '有機')).toHaveLength(1);
    expect(optionCol(gas, '有機')).toBe(0);
    expect(gas.tab(OPTION_TAB)!.displayRow(1, 26)).toEqual(before);
    expect(writtenTabs(gas)).toEqual(['項目']);
  });
});

describe('シナリオ: 段階評価の項目を追加すると、項目タブに段階の数つきで行ができる', () => {
  it('段階の数 5 の「ボディ」の行ができ、送った両端の名前と固定の表示のしかたが書かれる。段階の数は数で書く。選択肢タブは書かない', () => {
    const gas = setup();
    const res = newItem({
      name: 'ボディ',
      kind: '段階評価',
      levels: 5,
      endLow: '軽い',
      endHigh: '重い',
      display: 'バー',
    });
    expect(res).toMatchObject({ ok: true, data: { revision: 1, rewrittenTabs: [] } });
    const [row] = rowNamed(gas, ITEM_TAB, 'name', 'ボディ');
    expect(raw(gas, ITEM_TAB, row!, 'levels')).toBe(5);
    expect(shown(gas, ITEM_TAB, row!, 'endLow')).toBe('軽い');
    expect(shown(gas, ITEM_TAB, row!, 'endHigh')).toBe('重い');
    expect(shown(gas, ITEM_TAB, row!, 'display')).toBe('豆アイコン');
    expect(optionCol(gas, 'ボディ')).toBe(0);
    expect(writtenTabs(gas)).toEqual(['項目']);
  });

  it('両端の名前は、送られた値をそのまま書く（初期値を入れない）', () => {
    const gas = setup();
    const res = newItem({ name: 'ボディ', kind: '段階評価', levels: 5, endLow: '', endHigh: '' });
    expect(res).toMatchObject({ ok: true });
    const [row] = rowNamed(gas, ITEM_TAB, 'name', 'ボディ');
    expect(shown(gas, ITEM_TAB, row!, 'endLow')).toBe('');
    expect(shown(gas, ITEM_TAB, row!, 'endHigh')).toBe('');
  });

  it('段階の数が空の追加は INVALID。初期値を入れず、何も書かない', () => {
    const gas = setup();
    expect(newItem({ name: 'ボディ', kind: '段階評価', levels: null })).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '項目', column: '段階の数' }],
    });
    noChange(gas);
  });
});

describe('シナリオ: すでにある項目名では追加できない', () => {
  it('項目名「焙煎度」の追加は、重複を理由に INVALID。重なる2つの行（既存の2行目と足す7行目）を知らせ、どのタブも変えず、ロックも取らない', () => {
    const gas = setup();
    const res = newItem({ name: '焙煎度', kind: '段階評価', levels: 5, display: 'ドット' });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: '項目',
          places: [{ row: 2 }, { row: 7 }],
          column: '項目名',
          message: '項目 2行目と7行目の項目名『焙煎度』が重なっています',
        },
      ],
    });
    noChange(gas);
  });

  it('前後の空白を取り除いた同じ文字も重複として拒否する', () => {
    const gas = setup();
    const res = newItem({ name: '　焙煎度 ', kind: '有無', display: '' });
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    noChange(gas);
  });

  it('選択式の項目が重複で拒否されたときは、選択肢タブにも列を作らない', () => {
    const gas = setup();
    newItem({ name: 'タグ', kind: '選択式（複数選択）' });
    expect(gas.sheetWrites).toEqual([]);
  });
});

describe('シナリオ: 項目名が空欄のときは追加できない', () => {
  it('空欄と空白だけの項目名は、入力の誤り（INVALID。column は項目名）で拒否し、どのタブも変えない', () => {
    for (const name of ['', '　 ']) {
      const gas = setup();
      const res = newItem({ name });
      expect(res).toMatchObject({
        ok: false,
        code: 'INVALID',
        errors: [{ tab: '項目', column: '項目名' }],
      });
      noChange(gas);
    }
  });
});

describe('シナリオ: 項目を足しても豆タブの列は変わらない', () => {
  it('豆タブに豆がある状態で項目を1つ足すと、豆タブの列の数と見出しは変わらず、豆タブに書かない。listProducts の項目と選択肢の列に、足した項目が入る', () => {
    const gas = setup();
    const headers = gas.tab(BEAN_TAB)!.displayRow(1, 26);
    const maxColumns = SpreadsheetApp.getActive()!.getSheetByName(BEAN_TAB)!.getMaxColumns();
    expect(newItem({ name: '風味', kind: '選択式（複数選択）' }).ok).toBe(true);
    expect(gas.tab(BEAN_TAB)!.displayRow(1, 26)).toEqual(headers);
    expect(SpreadsheetApp.getActive()!.getSheetByName(BEAN_TAB)!.getMaxColumns()).toBe(maxColumns);
    expect(writtenTabs(gas)).not.toContain(BEAN_TAB);
    const listed = call('listProducts', {});
    expect(listed.ok).toBe(true);
    const data = (listed as { data: { items: ItemRow[]; optionColumns: OptionColumn[] } }).data;
    expect(data.items.map((i) => i.name)).toContain('風味');
    expect(data.optionColumns.map((c) => c.item)).toContain('風味');
  });
});

describe('既にある項目の種類が選択式のとき、その項目名の選択肢タブの列がなければ列を作る', () => {
  const origin = (s: MenuSheets) => {
    s.options = s.options.filter((c) => c.item !== '産地');
  };

  it('種類が空の「オーガニック」を選択式に直すと列ができ、続く saveOptions が通る', () => {
    const gas = setup((s) => {
      s.items.rows[4]!.kind = '';
    });
    expect(optionCol(gas, 'オーガニック')).toBe(0);
    expect(saveItem(ITEM.organic, { kind: '選択式（複数選択）' })).toMatchObject({
      ok: true,
      data: { revision: 1, rewrittenTabs: ['選択肢'] },
    });
    expect(optionCol(gas, 'オーガニック')).toBeGreaterThan(0);
    const column = display().optionColumns.find((c) => c.item === 'オーガニック')!;
    expect(
      saveOptions('オーガニック', [{ name: 'あり', previousName: null }], column.revision),
    ).toMatchObject({ ok: true });
    expect(optionValues(gas, 'オーガニック')).toEqual(['あり']);
    expect(writtenTabs(gas)).not.toContain(BEAN_TAB);
  });

  it('シートで直接足した選択式の項目（列がない）を保存すると、列ができる', () => {
    const gas = setup(origin);
    expect(optionCol(gas, '産地')).toBe(0);
    const res = saveItem(ITEM.origin, { onCard: true });
    expect(res).toMatchObject({ ok: true, data: { rewrittenTabs: ['選択肢'] } });
    expect(optionCol(gas, '産地')).toBeGreaterThan(0);
    expect(optionValues(gas, '産地')).toEqual([]);
  });

  it('列がない選択式の項目の名前を変える保存は、新しい名前の列を作る', () => {
    const gas = setup(origin);
    const res = saveItem(ITEM.origin, { name: '生産地' });
    expect(res).toMatchObject({ ok: true, data: { rewrittenTabs: ['選択肢'] } });
    expect(optionCol(gas, '生産地')).toBeGreaterThan(0);
    expect(optionCol(gas, '産地')).toBe(0);
  });

  it('列が既にある選択式の項目を保存しても、列は増えず、rewrittenTabs は空', () => {
    const gas = setup();
    const before = gas.tab(OPTION_TAB)!.displayRow(1, 30);
    expect(saveItem(ITEM.tag, { onCard: true })).toMatchObject({
      ok: true,
      data: { rewrittenTabs: [] },
    });
    expect(gas.tab(OPTION_TAB)!.displayRow(1, 30)).toEqual(before);
    expect(writtenTabs(gas)).toEqual(['項目']);
  });

  it('有無や段階評価のままの項目を保存しても、列は作らない', () => {
    const gas = setup();
    expect(saveItem(ITEM.organic, { onCard: true })).toMatchObject({ data: { rewrittenTabs: [] } });
    expect(saveItem(ITEM.roast, { onCard: false })).toMatchObject({ data: { rewrittenTabs: [] } });
    expect(writtenTabs(gas)).toEqual(['項目']);
  });
});
