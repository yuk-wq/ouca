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

  it('選択肢タブの味わいの列と「ナッツ」を持つ豆の項目の値が「香ばしい」になり、更新番号が上がる', () => {
    const gas = setup(tasteOptions);
    expect(renameNuts()).toMatchObject({ ok: true, data: { revision: 1, rewrittenTabs: ['豆'] } });
    expect(optionValues(gas, '味わい')).toEqual(['香ばしい', 'フルーティ', 'ビター']);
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
    expect(beanValues(gas, 3)).toEqual({
      [ITEM.roast]: 4,
      [ITEM.acid]: 3,
      [ITEM.taste]: ['フルーティ'],
    });
    expect(shown(gas, BEAN_TAB, 3, 'revision')).toBe('0');
    expect(shown(gas, BEAN_TAB, 5, 'revision')).toBe('0');
  });

  it('豆の更新番号は照合せず 1 足し、表示オフ・取扱終了も書き換え、検証に通る', () => {
    const gas = setup((s) => {
      tasteOptions(s);
      patch(s.products, 2, { revision: 5 });
      patch(s.products, 4, { discontinued: true, visible: false });
    });
    renameNuts();
    expect(shown(gas, BEAN_TAB, 2, 'revision')).toBe('6');
    expect(beanValues(gas, 4)[ITEM.taste]).toEqual(['香ばしい']);
    expect(shown(gas, BEAN_TAB, 4, 'revision')).toBe('1');
    expect(validateMenu(readMenuSheets(collectRawMenuSheets(SpreadsheetApp.getActive()!)))).toEqual(
      [],
    );
  });

  it('豆と選択肢を同じロックの中で書き flush し、列のない項目名は INVALID', () => {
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

    const gas2 = setup();
    expect(saveOptions('焙煎度', [])).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '選択肢', places: [], column: null, message: NOT_FOUND('選択肢') }],
    });
    noChange(gas2);
  });
});

describe('シナリオ: 選択式の項目の選択肢を削除できる', () => {
  const removeFruity = () => saveOptions('味わい', keep('ナッツ', 'ビター'));

  it('候補と豆の値から「フルーティ」が外れ、下のセルは空になり、更新番号が上がる', () => {
    const gas = setup(tasteOptions);
    expect(removeFruity()).toMatchObject({
      ok: true,
      data: { revision: 1, rewrittenTabs: ['豆'] },
    });
    expect(optionValues(gas, '味わい')).toEqual(['ナッツ', 'ビター']);
    expect(gas.tab(OPTION_TAB)!.display(5, optionCol(gas, '味わい'))).toBe('');
    expect((beanValues(gas, 3)[ITEM.taste] as string[] | undefined) ?? []).toEqual([]);
    expect(shown(gas, BEAN_TAB, 3, 'revision')).toBe('1');
    expect(beanValues(gas, 2)[ITEM.taste]).toEqual(['ナッツ', 'ビター']);
    expect(shown(gas, BEAN_TAB, 2, 'revision')).toBe('0');
  });

  it('単一選択の候補削除後も検証が通り、並べ替えだけなら豆タブを書かない', () => {
    const gas = setup(tasteOptions);
    expect(saveOptions('産地', [])).toMatchObject({ ok: true, data: { rewrittenTabs: ['豆'] } });
    expect((beanValues(gas, 5)[ITEM.origin] as string[] | undefined) ?? []).toEqual([]);
    expect(validateMenu(readMenuSheets(collectRawMenuSheets(SpreadsheetApp.getActive()!)))).toEqual(
      [],
    );

    const gas2 = setup(tasteOptions);
    saveOptions('味わい', keep('ビター', 'ナッツ', 'フルーティ'));
    expect(writtenTabs(gas2)).not.toContain(BEAN_TAB);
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
  it('既存の列や候補 0 件の列に候補を足せ、豆タブは書かない', () => {
    const gas = setup((s) => {
      s.options[0]!.options = [{ value: 'ベリー', row: 3 }];
    });
    expect(
      saveOptions('味わい', [...keep('ベリー'), { name: 'ナッツ', previousName: null }]),
    ).toEqual({ ok: true, data: { revision: 1, rewrittenTabs: [] } });
    expect(optionValues(gas, '味わい')).toEqual(['ベリー', 'ナッツ']);
    expect(writtenTabs(gas)).toEqual(['選択肢']);

    const gas2 = setup((s) => {
      s.options[0]!.options = [];
    });
    expect(saveOptions('味わい', [{ name: 'ナッツ', previousName: null }]).ok).toBe(true);
    expect(optionValues(gas2, '味わい')).toEqual(['ナッツ']);
  });
});

describe('選択肢の保存の検証と書き方', () => {
  it('重複候補・重複列は INVALID で書かず、候補の先頭には数式対策のシングルクォートを付ける', () => {
    const gas = setup(tasteOptions);
    expect(
      saveOptions('味わい', [...keep('ナッツ'), { name: 'ナッツ', previousName: null }]),
    ).toMatchObject({ ok: false, code: 'INVALID', errors: [{ tab: '選択肢', column: '味わい' }] });
    noChange(gas);

    const gas2 = setup(tasteOptions);
    saveOptions('味わい', [...keep('ナッツ'), { name: '=1+1', previousName: null }]);
    const sent = gas2.writtenValues.flatMap((w) => w.values.flat());
    expect(sent).toContain("'=1+1");
    expect(sent).not.toContain('=1+1');

    const gas3 = setup((s) => {
      s.options.push({
        item: '味わい',
        columnNumber: 3,
        options: [],
        revision: 0,
        revisionNotNumber: false,
      });
    });
    expect(saveOptions('味わい', keep('ナッツ'))).toMatchObject({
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
    expect(gas3.sheetWrites).toEqual([]);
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
