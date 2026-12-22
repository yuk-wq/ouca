// T4-5（#30）。選択肢の並び替え・名前変更・削除・豆編集からの追加・検証・不正 JSON の扱い（display-ops.test.ts から分割）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BEAN_TAB,
  NOT_FOUND,
  OPTION_TAB,
  beanValues,
  keep,
  noChange,
  optionCol,
  optionRevision,
  optionValues,
  saveOptions,
  setup,
  shown,
  tasteOptions,
  writes,
  writtenTabs,
} from '../../../test/helpers/display-ops';
import { ITEM, patch } from '../../../test/helpers/menu-fixtures';
import { readMenuSheets } from '../../shared/menu/read';
import { validateMenu } from '../../shared/menu/validate';
import { collectRawMenuSheets } from '../publish/collect';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('シナリオ: 選択式の項目の選択肢を並べ替えられる', () => {
  it('味わいの選択肢を「ビター」「ナッツ」「フルーティ」の順に保存すると、選択肢タブの味わいの列がその順になる。列の更新番号が 1 上がる', () => {
    const gas = setup(tasteOptions);
    expect(saveOptions('味わい', keep('ビター', 'ナッツ', 'フルーティ'))).toEqual({
      ok: true,
      data: { revision: 1, rewrittenTabs: [] },
    });
    expect(optionValues(gas, '味わい')).toEqual(['ビター', 'ナッツ', 'フルーティ']);
    expect(optionRevision(gas, '味わい')).toBe('1');
    expect(optionValues(gas, '産地')).toEqual(['ブラジル']);
    expect(optionRevision(gas, '産地')).toBe('0');
    expect(writtenTabs(gas)).toEqual(['選択肢']);
  });
});

describe('シナリオ: 選択式の項目の選択肢の名前を変えられる', () => {
  const renameNuts = () =>
    saveOptions('味わい', [
      { name: '香ばしい', previousName: 'ナッツ' },
      { name: 'フルーティ', previousName: 'フルーティ' },
      { name: 'ビター', previousName: 'ビター' },
    ]);

  it('選択肢タブの味わいの列の「ナッツ」が「香ばしい」になり、ほかの選択肢と順番は変わらない', () => {
    const gas = setup(tasteOptions);
    expect(renameNuts()).toMatchObject({ ok: true, data: { revision: 1 } });
    expect(optionValues(gas, '味わい')).toEqual(['香ばしい', 'フルーティ', 'ビター']);
  });

  it('「ナッツ」を持つ豆の項目の値も「香ばしい」になり、書き換えた豆の行の更新番号が上がる。rewrittenTabs は豆', () => {
    const gas = setup(tasteOptions);
    expect(renameNuts()).toMatchObject({ ok: true, data: { rewrittenTabs: ['豆'] } });
    expect(beanValues(gas, 2)).toEqual({
      [ITEM.roast]: 4,
      [ITEM.acid]: 3,
      [ITEM.taste]: ['香ばしい', 'ビター'],
    });
    expect(beanValues(gas, 4)).toEqual({
      [ITEM.roast]: 4,
      [ITEM.acid]: 3,
      [ITEM.taste]: ['香ばしい'],
    });
    expect(shown(gas, BEAN_TAB, 2, 'revision')).toBe('1');
    expect(shown(gas, BEAN_TAB, 4, 'revision')).toBe('1');
    // 「ナッツ」を持たない豆は書き換えない
    expect(beanValues(gas, 3)).toEqual({
      [ITEM.roast]: 4,
      [ITEM.acid]: 3,
      [ITEM.taste]: ['フルーティ'],
    });
    expect(shown(gas, BEAN_TAB, 3, 'revision')).toBe('0');
    expect(shown(gas, BEAN_TAB, 5, 'revision')).toBe('0');
  });

  it('豆の更新番号は照合せず、今の更新番号に 1 を足す。表示オフ、取扱終了の豆も書き換える', () => {
    const gas = setup((s) => {
      tasteOptions(s);
      patch(s.products, 2, { revision: 5 });
      patch(s.products, 4, { discontinued: true, visible: false });
    });
    renameNuts();
    expect(shown(gas, BEAN_TAB, 2, 'revision')).toBe('6');
    expect(beanValues(gas, 4)[ITEM.taste]).toEqual(['香ばしい']);
    expect(shown(gas, BEAN_TAB, 4, 'revision')).toBe('1');
  });

  it('名前の変更の後に、公開の検証の誤りは出ない（豆の値が候補にあるまま）', () => {
    setup(tasteOptions);
    renameNuts();
    const sheets = readMenuSheets(collectRawMenuSheets(SpreadsheetApp.getActive()!));
    expect(validateMenu(sheets)).toEqual([]);
  });

  it('豆の行を、列を書き換える前に、同じロックの中で書き、flush してからロックを外す', () => {
    const gas = setup(tasteOptions);
    renameNuts();
    const ev = gas.events;
    const lockAt = ev.indexOf('lock:tryLock');
    const flushAt = ev.indexOf('flush');
    const writeAt = ev.map((e, i) => (/^sheet:[^:]+:set/.test(e) ? i : -1)).filter((i) => i >= 0);
    expect(ev.filter((e) => e === 'lock:tryLock')).toHaveLength(1);
    expect(writeAt.every((i) => i > lockAt && i < flushAt)).toBe(true);
    expect(flushAt).toBeLessThan(ev.indexOf('lock:releaseLock'));
    expect(writtenTabs(gas)).toEqual(['豆', '選択肢']);
  });

  it('選択式の項目でない名前（段階評価の項目名など）の保存は、選択肢タブに列がないので INVALID（保存先が0行）', () => {
    const gas = setup();
    expect(saveOptions('焙煎度', [])).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '選択肢', places: [], column: null, message: NOT_FOUND('選択肢') }],
    });
    noChange(gas);
  });
});

describe('シナリオ: 選択式の項目の選択肢を削除できる', () => {
  const removeFruity = () => saveOptions('味わい', keep('ナッツ', 'ビター'));

  it('「フルーティ」を削除すると、選択肢タブの味わいの列が「ナッツ」「ビター」になり、下のセルは空になる', () => {
    const gas = setup(tasteOptions);
    expect(removeFruity()).toMatchObject({ ok: true, data: { revision: 1 } });
    expect(optionValues(gas, '味わい')).toEqual(['ナッツ', 'ビター']);
    expect(gas.tab(OPTION_TAB)!.display(5, optionCol(gas, '味わい'))).toBe('');
  });

  it('「フルーティ」を持つ豆の項目の値から「フルーティ」が外れ、書き換えた豆の行の更新番号が上がる。rewrittenTabs は豆', () => {
    const gas = setup(tasteOptions);
    expect(removeFruity()).toMatchObject({ ok: true, data: { rewrittenTabs: ['豆'] } });
    expect((beanValues(gas, 3)[ITEM.taste] as string[] | undefined) ?? []).toEqual([]);
    expect(shown(gas, BEAN_TAB, 3, 'revision')).toBe('1');
    // 「フルーティ」を持たない豆の値と更新番号は変わらない
    expect(beanValues(gas, 2)[ITEM.taste]).toEqual(['ナッツ', 'ビター']);
    expect(shown(gas, BEAN_TAB, 2, 'revision')).toBe('0');
  });

  it('単一選択の項目の候補を消して値が空になった豆も、公開の検証の誤りにならない', () => {
    const gas = setup(tasteOptions);
    expect(saveOptions('産地', [])).toMatchObject({ ok: true, data: { rewrittenTabs: ['豆'] } });
    expect((beanValues(gas, 5)[ITEM.origin] as string[] | undefined) ?? []).toEqual([]);
    const sheets = readMenuSheets(collectRawMenuSheets(SpreadsheetApp.getActive()!));
    expect(validateMenu(sheets)).toEqual([]);
  });

  it('消した候補も名前を変えた候補もない保存（並べ替えだけ）は、豆タブを書かない', () => {
    const gas = setup(tasteOptions);
    saveOptions('味わい', keep('ビター', 'ナッツ', 'フルーティ'));
    expect(writtenTabs(gas)).not.toContain(BEAN_TAB);
  });

  it('豆の項目の値が JSON として読めない豆は、書き換えず、何も書かずに INVALID', () => {
    const gas = setup((s) => {
      tasteOptions(s);
      patch(s.products, 3, { valuesText: '{壊れた' });
    });
    const res = removeFruity();
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    const errors = (res as { errors: { tab: string; column: string; message: string }[] }).errors;
    expect(
      errors.some(
        (e) =>
          e.tab === '豆' &&
          e.column === '項目の値' &&
          e.message.includes('項目の値が JSON の形になっていません'),
      ),
    ).toBe(true);
    expect(writes(gas)).toEqual([]);
    expect(optionValues(gas, '味わい')).toEqual(['ナッツ', 'フルーティ', 'ビター']);
  });
});

describe('シナリオ: 選択式の項目の選択肢を、豆の編集の画面からその場で足せる', () => {
  it('味わいに「ナッツ」を足す操作を送ると、選択肢タブの味わいの列に「ナッツ」が足される。豆タブは書かない', () => {
    const gas = setup((s) => {
      s.options[0]!.options = [{ value: 'ベリー', row: 3 }];
    });
    const res = saveOptions('味わい', [...keep('ベリー'), { name: 'ナッツ', previousName: null }]);
    expect(res).toEqual({ ok: true, data: { revision: 1, rewrittenTabs: [] } });
    expect(optionValues(gas, '味わい')).toEqual(['ベリー', 'ナッツ']);
    expect(writtenTabs(gas)).toEqual(['選択肢']);
  });

  it('候補が0件の列にも足せる', () => {
    const gas = setup((s) => {
      s.options[0]!.options = [];
    });
    expect(saveOptions('味わい', [{ name: 'ナッツ', previousName: null }]).ok).toBe(true);
    expect(optionValues(gas, '味わい')).toEqual(['ナッツ']);
  });
});

describe('選択肢の保存の検証と書き方', () => {
  it('同じ候補が2つあれば INVALID（選択肢の候補の重なり。column は項目名）。何も書かず、ロックも取らない', () => {
    const gas = setup(tasteOptions);
    const res = saveOptions('味わい', [...keep('ナッツ'), { name: 'ナッツ', previousName: null }]);
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '選択肢', column: '味わい' }],
    });
    noChange(gas);
  });

  it("候補は、数式や日付にならないように、先頭に ' を付けた文字として書く", () => {
    const gas = setup(tasteOptions);
    saveOptions('味わい', [...keep('ナッツ'), { name: '=1+1', previousName: null }]);
    const sent = gas.writtenValues.flatMap((w) => w.values.flat());
    expect(sent).toContain("'=1+1");
    expect(sent).not.toContain('=1+1');
  });

  it('選択肢タブの1行目に同じ項目名が2列あれば、保存先を決められないので INVALID（places は重なる列の1行目）。書かない', () => {
    const gas = setup((s) => {
      s.options.push({
        item: '味わい',
        columnNumber: 3,
        options: [],
        revision: 0,
        revisionNotNumber: false,
      });
    });
    const res = saveOptions('味わい', keep('ナッツ'));
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: '選択肢',
          column: '項目名',
          places: [{ row: 1 }, { row: 1 }],
          message:
            '保存できませんでした。選択肢 1行目の項目名『味わい』が重なっています。PC でスプレッドシートの「非表示のシートを表示」から選択肢タブを開き、増えた方の列を消してから、もう一度操作してください。',
        },
      ],
    });
    expect(gas.sheetWrites).toEqual([]);
  });
});

describe('saveOptions: 豆の項目の値が JSON として読めない豆があるときの止め方', () => {
  it('候補を足すか並べ替えるだけの保存は、豆を読まないので止めず、壊れた豆も書き換えない', () => {
    const gas = setup((s) => {
      tasteOptions(s);
      patch(s.products, 3, { valuesText: '{壊れた' });
    });
    const res = saveOptions('味わい', [
      ...keep('ビター', 'ナッツ', 'フルーティ'),
      { name: '新しい', previousName: null },
    ]);
    expect(res).toEqual({ ok: true, data: { revision: 1, rewrittenTabs: [] } });
    expect(optionValues(gas, '味わい')).toEqual(['ビター', 'ナッツ', 'フルーティ', '新しい']);
    expect(shown(gas, BEAN_TAB, 3, 'valuesText')).toBe('{壊れた');
    expect(writtenTabs(gas)).toEqual(['選択肢']);
  });
});
