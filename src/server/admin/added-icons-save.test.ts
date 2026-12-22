// T4-13（#164）。足したアイコンの追加・一覧・並び替えと画像の検証（order-choices-icons.test.ts から分割）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ICON, PNG, addedIconRow, patch, pngOf } from '../../../test/helpers/menu-fixtures';
import {
  ICON_TAB,
  ID_PATTERN,
  NOT_FOUND,
  call,
  icons,
  lastRow,
  newIcon,
  saveIcon,
  setup,
  sheetsNow,
  shown,
  writes,
  writtenTabs,
} from '../../../test/helpers/order-choices-icons';
import type { SaveRowData } from '../../shared/admin-api';
import type { MenuSheets } from '../../shared/menu/types';
import { validateMenu } from '../../shared/menu/validate';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('シナリオ: アイコンを足す', () => {
  it('名前「ゲイシャ」と PNG で足すと、アイコンタブに1行足され、名前に頭「追加_」が付き、更新番号は 1、rewrittenTabs は空', () => {
    const gas = setup((s) => {
      s.addedIcons = { rows: [], rowNumbers: [] };
    });
    const res = newIcon('ゲイシャ');
    expect(res).toMatchObject({ ok: true, data: { revision: 1, rewrittenTabs: [] } });
    const id = (res as { data: SaveRowData }).data.id;
    expect(id).toMatch(ID_PATTERN('a'));
    expect(lastRow(gas, ICON_TAB)).toBe(2);
    expect(shown(gas, ICON_TAB, 2, 'ID')).toBe(id);
    expect(shown(gas, ICON_TAB, 2, '名前')).toBe('追加_ゲイシャ');
    expect(shown(gas, ICON_TAB, 2, '画像')).toBe(PNG);
    expect(shown(gas, ICON_TAB, 2, '更新番号')).toBe('1');
    expect(writtenTabs(gas)).toEqual([ICON_TAB]);
  });

  it('足したアイコンは、豆とカテゴリのアイコンの候補に入る（追加_ゲイシャを豆が使っても、一覧にない誤りにならない）', () => {
    setup((s) => {
      s.addedIcons = { rows: [], rowNumbers: [] };
    });
    expect(newIcon('ゲイシャ').ok).toBe(true);
    const sheets = sheetsNow();
    sheets.products.rows[0]!.icon = '追加_ゲイシャ';
    sheets.categories.rows[0]!.icon = '追加_ゲイシャ';
    const iconErrors = validateMenu(sheets).filter((e) => e.column === 'アイコン');
    expect(iconErrors).toEqual([]);
  });

  it('listAddedIcons は全行を行の順に、名前を頭つきのまま返す', () => {
    setup();
    expect(icons().map((i) => [i.id, i.name, i.image])).toEqual([
      [ICON.gesha, '追加_ゲイシャ', PNG],
      [ICON.season, '追加_季節', PNG],
    ]);
  });

  it('listAddedIcons は、ID が空の行に ID を振って返す。空の ID がなければロックを取らない', () => {
    const gas = setup();
    expect(icons()).toHaveLength(2);
    expect(gas.lockCalls).toEqual([]);
    const gas2 = setup((s) => patch(s.addedIcons, 3, { id: '' }));
    const rows = icons();
    expect(rows[1]!.id).toMatch(ID_PATTERN('a'));
    expect(shown(gas2, ICON_TAB, 3, 'ID')).toBe(rows[1]!.id);
  });

  it('listAddedIcons は、空の ID があってロックが取れなければ BUSY', () => {
    const gas = setup((s) => patch(s.addedIcons, 3, { id: '' }));
    gas.config.lockAcquired = false;
    expect(call('listAddedIcons', {})).toMatchObject({ ok: false, code: 'BUSY' });
  });

  it('名前の前後の空白（全角を含む）は取り除いて頭を付ける', () => {
    const gas = setup();
    expect(newIcon('　ゲイシャ2 ').ok).toBe(true);
    expect(shown(gas, ICON_TAB, 4, '名前')).toBe('追加_ゲイシャ2');
  });

  it('名前が空（空白だけを含む）なら、新しい行の ID の誤りで INVALID にして、何も書かない', () => {
    const gas = setup();
    for (const name of ['', '   ']) {
      const res = newIcon(name);
      expect(res).toMatchObject({
        ok: false,
        code: 'INVALID',
        errors: [{ tab: ICON_TAB, column: '名前' }],
      });
      expect(
        (res as { errors: { places: { rowId: string }[] }[] }).errors[0]!.places[0]!.rowId,
      ).toMatch(ID_PATTERN('a'));
    }
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });

  it('名前がほかのアイコンと重なる（追加_ゲイシャ）保存は、保存する行の誤りで INVALID にする。自分の行の名前のままの保存は重ならない', () => {
    const gas = setup();
    const dup = newIcon('ゲイシャ');
    expect(dup).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: ICON_TAB, column: '名前' }],
    });
    expect(saveIcon(ICON.season, 'ゲイシャ')).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ places: expect.arrayContaining([{ row: 3, rowId: ICON.season }]) }],
    });
    expect(gas.sheetWrites).toEqual([]);
    expect(saveIcon(ICON.gesha, 'ゲイシャ').ok).toBe(true);
  });

  it('アイコンの数が30個ちょうどになる追加は保存でき、31個目の追加は新しい行の ID の誤りで止まる', () => {
    const many = (n: number) => (s: MenuSheets) => {
      const rows = Array.from({ length: n }, (_, i) =>
        addedIconRow(`a${String(i).padStart(8, '0')}`, `追加_色${i}`),
      );
      s.addedIcons = { rows, rowNumbers: rows.map((_, i) => i + 2) };
    };
    const gas29 = setup(many(29));
    expect(newIcon('三十個目').ok).toBe(true);
    expect(lastRow(gas29, ICON_TAB)).toBe(31);
    const gas30 = setup(many(30));
    const res = newIcon('三十一個目');
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: ICON_TAB, column: '名前' }],
    });
    expect(
      (res as { errors: { places: { row: number; rowId: string }[] }[] }).errors[0]!.places[0]!.row,
    ).toBe(32);
    expect(gas30.sheetWrites).toEqual([]);
    expect(lastRow(gas30, ICON_TAB)).toBe(31);
  });

  it('すでに30個あるとき、30個の中の行の保存は止めない', () => {
    setup((s) => {
      const rows = Array.from({ length: 30 }, (_, i) =>
        addedIconRow(`a${String(i).padStart(8, '0')}`, `追加_色${i}`),
      );
      s.addedIcons = { rows, rowNumbers: rows.map((_, i) => i + 2) };
    });
    expect(saveIcon('a00000000', '色0改').ok).toBe(true);
  });

  it('保存先の行が0行、2行以上なら INVALID で書かない。CONFLICT は今の更新番号を返す。ロックが取れなければ BUSY', () => {
    const gas = setup();
    expect(saveIcon('a0000000z', 'x')).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: ICON_TAB, places: [], column: null, message: NOT_FOUND(ICON_TAB) }],
    });
    expect(gas.sheetWrites).toEqual([]);
    const gas2 = setup((s) => patch(s.addedIcons, 3, { id: ICON.gesha }));
    expect(saveIcon(ICON.gesha, 'x')).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: ICON_TAB, column: 'ID', places: [{ row: 2 }, { row: 3 }] }],
    });
    expect(gas2.sheetWrites).toEqual([]);
    const gas3 = setup((s) => patch(s.addedIcons, 2, { revision: 4 }));
    const res = saveIcon(ICON.gesha, 'ゲイシャ', PNG, 3);
    expect((res as { currentRevisions: unknown }).currentRevisions).toEqual({ [ICON.gesha]: 4 });
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(writes(gas3)).toEqual([]);
    gas3.config.lockAcquired = false;
    expect(saveIcon(ICON.gesha, 'ゲイシャ', PNG, 4)).toMatchObject({ ok: false, code: 'BUSY' });
    expect(newIcon('新しい')).toMatchObject({ ok: false, code: 'BUSY' });
  });

  it('fields の形の誤り（画像が文字列でない、名前が文字列でない、欠け）は BAD_REQUEST で、何も書かない', () => {
    const gas = setup();
    for (const fields of [
      { name: 'a', image: 123 },
      { name: 'a', image: null },
      { name: 5, image: PNG },
      { image: PNG },
      { name: 'a' },
      null,
      [],
    ]) {
      expect(call('saveAddedIcon', { id: null, revision: null, fields })).toMatchObject({
        ok: false,
        code: 'BAD_REQUEST',
      });
    }
    expect(
      call('saveAddedIcon', { id: ICON.gesha, revision: null, fields: { name: 'a', image: PNG } }),
    ).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(gas.sheetWrites).toEqual([]);
  });

  describe('並び替え', () => {
    it('アイコンを、全行の ID の並びと更新番号がすべて一致するときだけ並び替え、更新番号は上げない', () => {
      const gas = setup();
      const before = icons().map((i) => ({ id: i.id, revision: i.revision }));
      const after = before.map((t) => t.id).reverse();
      expect(call('reorderRows', { tab: ICON_TAB, before, after })).toEqual({
        ok: true,
        data: { order: after },
      });
      expect([2, 3].map((r) => shown(gas, ICON_TAB, r, 'ID'))).toEqual(after);
      expect(shown(gas, ICON_TAB, 2, '更新番号')).toBe('0');
    });
  });
});

describe('シナリオ: 画像の形が違うか、字数が上限を超えるアイコンは保存しない', () => {
  it('data URL の形に合わない画像（gif、本体なし、= が3個、空白を含む、頭が大文字、URL）は INVALID で、保存する行の画像の誤りを返し、何も書かない', () => {
    const gas = setup();
    for (const image of [
      'data:image/gif;base64,AAAA',
      'data:image/png;base64,',
      'data:image/png;base64,AA===',
      'data:image/png;base64,AA AA',
      'DATA:image/png;base64,AAAA',
      'https://example.com/a.png',
      '<svg></svg>',
      '',
    ]) {
      const res = newIcon('ゲイシャ2', image);
      expect(res, image).toMatchObject({
        ok: false,
        code: 'INVALID',
        errors: [{ tab: ICON_TAB, column: '画像' }],
      });
    }
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });

  it('形の誤りの文言は、保存する行の名前（頭つき）を入れる', () => {
    setup();
    const res = saveIcon(ICON.gesha, 'ゲイシャ', 'data:image/gif;base64,AAAA');
    expect(res).toMatchObject({
      ok: false,
      errors: [
        {
          column: '画像',
          places: [{ row: 2, rowId: ICON.gesha }],
          message:
            'アイコン 2行目『追加_ゲイシャ』画像の形が正しくありません。管理画面でアイコンを追加し直してください',
        },
      ],
    });
  });

  it('画像が 20,001 字なら保存しない（上限の文言）。20,000 字ちょうどは保存する（境界）', () => {
    const gas = setup();
    expect(saveIcon(ICON.gesha, 'ゲイシャ', pngOf(20001))).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: ICON_TAB,
          column: '画像',
          message:
            'アイコン 2行目『追加_ゲイシャ』画像のデータが大きすぎます。もっと小さい画像で、追加し直してください',
        },
      ],
    });
    expect(gas.sheetWrites).toEqual([]);
    expect(saveIcon(ICON.gesha, 'ゲイシャ', pngOf(20000)).ok).toBe(true);
    expect(shown(gas, ICON_TAB, 2, '画像').length).toBe(20000);
  });

  it('svg+xml の base64 の画像は保存できる', () => {
    setup();
    expect(newIcon('線画', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=').ok).toBe(true);
  });

  it('使っている足したアイコンの合計の字数の誤り（タブ全体の誤り）は、保存を止めない', () => {
    setup((s) => {
      const rows = [
        addedIconRow('a0000000a', '追加_大1', pngOf(20000)),
        addedIconRow('a0000000b', '追加_大2', pngOf(20000)),
        addedIconRow('a0000000c', '追加_大3', pngOf(20000)),
        addedIconRow('a0000000d', '追加_大4', pngOf(20000)),
        addedIconRow('a0000000e', '追加_大5', pngOf(20000)),
        addedIconRow('a0000000f', '追加_大6', pngOf(20000)),
      ];
      s.addedIcons = { rows, rowNumbers: rows.map((_, i) => i + 2) };
      rows.forEach((r, i) => patch(s.products, i + 2, { icon: r.name }));
    });
    expect(saveIcon('a0000000a', '大1', pngOf(20000)).ok).toBe(true);
  });
});
