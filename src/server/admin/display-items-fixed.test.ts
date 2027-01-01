// #291
// 項目の定義の保存の決まり。種類と段階の数の固定と修復、出し方の固定値、グループの名前と同じ項目名、絞り込みの見出しの同期。ダミーデータだけを使う。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FILTER_TAB,
  ITEM_TAB,
  SORT_TAB,
  newItem,
  noChange,
  raw,
  rowNamed,
  saveItem,
  setup,
  shown,
} from '../../../test/helpers/display-ops';
import { ITEM, addRow, patch, removeRow } from '../../../test/helpers/menu-fixtures';
import type { Gas } from '../../../test/fakes/gas';
import type { MenuSheets } from '../../shared/menu/types';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const layoutOf = (gas: Gas, row: number) => ({
  display: shown(gas, ITEM_TAB, row, 'display'),
  group: shown(gas, ITEM_TAB, row, 'group'),
  onCard: shown(gas, ITEM_TAB, row, 'onCard'),
  onDetail: shown(gas, ITEM_TAB, row, 'onDetail'),
});
const SCALE_LAYOUT = {
  display: '豆アイコン',
  group: '味のバランス',
  onCard: 'FALSE',
  onDetail: 'TRUE',
};
const CHOICE_LAYOUT = { display: 'チップ', group: '', onCard: 'FALSE', onDetail: 'TRUE' };
const FLAG_LAYOUT = { display: '', group: '', onCard: 'TRUE', onDetail: 'TRUE' };

const rejected = (column: string, content: string) => ({
  ok: false,
  code: 'INVALID',
  errors: [{ tab: ITEM_TAB, column, content }],
});

describe('シナリオ: 既存項目の種類と段階の数は固定される（修復を除く）', () => {
  it('段階評価の種類を変える保存は INVALID。何も書かない', () => {
    const gas = setup();
    expect(saveItem(ITEM.roast, { kind: '有無' })).toMatchObject(
      rejected('種類', '種類は変更できません'),
    );
    noChange(gas);
  });

  it('段階の数を変える保存は INVALID。何も書かない', () => {
    const gas = setup();
    expect(saveItem(ITEM.roast, { levels: 5 })).toMatchObject(
      rejected('段階の数', '段階の数は変更できません'),
    );
    noChange(gas);
  });

  it('種類と段階の数の両方を変えると、2件を返す', () => {
    setup();
    expect(saveItem(ITEM.roast, { kind: '有無', levels: 5 })).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ column: '種類' }, { column: '段階の数' }],
    });
  });

  it('シートで 8 にした段階の数（画面で選べない数）も固定する', () => {
    setup((s) => patch(s.items, 3, { levels: 8 }));
    expect(saveItem(ITEM.acid, { levels: 5 })).toMatchObject({ ok: false, code: 'INVALID' });
    expect(saveItem(ITEM.acid, { endLow: '軽い' })).toMatchObject({ ok: true });
  });

  it('同じ種類と段階の数で名前と両端の名前を変える保存はでき、出し方は、送られた値でなく今の値のまま', () => {
    const gas = setup();
    const before = layoutOf(gas, 3);
    expect(
      saveItem(ITEM.acid, {
        endLow: '軽い',
        display: 'バー',
        group: '',
        onCard: false,
        onDetail: false,
      }),
    ).toMatchObject({ ok: true });
    expect(shown(gas, ITEM_TAB, 3, 'endLow')).toBe('軽い');
    expect(layoutOf(gas, 3)).toEqual(before);
  });

  it('段階評価でない項目の段階の数は、送られても書き換えない', () => {
    const gas = setup();
    expect(saveItem(ITEM.organic, { levels: 5 })).toMatchObject({ ok: true });
    expect(shown(gas, ITEM_TAB, 6, 'levels')).toBe('');
  });

  it.each([
    ['空', ''],
    ['候補にない値', '星評価'],
  ])(
    '種類が%sの項目は、種類と段階の数を受け取り、種類ごとの固定の出し方を書く',
    (_label, broken) => {
      const gas = setup((s) => patch(s.items, 6, { kind: broken, onCard: false, onDetail: false }));
      expect(saveItem(ITEM.organic, { kind: '有無' })).toMatchObject({ ok: true });
      expect(shown(gas, ITEM_TAB, 6, 'kind')).toBe('有無');
      expect(layoutOf(gas, 6)).toEqual(FLAG_LAYOUT);
    },
  );

  it.each([
    ['空', null],
    ['範囲外', 11],
  ])('段階の数が%sの段階評価は、段階の数だけを受け取り、出し方は残す', (_label, broken) => {
    const gas = setup((s) => patch(s.items, 3, { levels: broken }));
    const before = layoutOf(gas, 3);
    expect(saveItem(ITEM.acid, { levels: 5 })).toMatchObject({ ok: true });
    expect(raw(gas, ITEM_TAB, 3, 'levels')).toBe(5);
    expect(layoutOf(gas, 3)).toEqual(before);
  });

  it('段階の数が不正な段階評価でも、種類は変えられない', () => {
    setup((s) => patch(s.items, 3, { levels: null }));
    expect(saveItem(ITEM.acid, { kind: '有無', levels: null })).toMatchObject(
      rejected('種類', '種類は変更できません'),
    );
  });

  const brokenRoast = (s: MenuSheets) => patch(s.items, 2, { kind: '' });

  it('修復で区分けと並べ替えに新しい誤りが出るときは INVALID。何も書かない', () => {
    const gas = setup(brokenRoast);
    const res = saveItem(ITEM.roast, { kind: '有無' });
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    const tabs = (res as { errors: { tab: string }[] }).errors.map((e) => e.tab);
    expect(new Set(tabs)).toEqual(new Set(['区分け', '並べ替え']));
    noChange(gas);
  });

  it('直す前からある絞り込みの誤りでは、修復を止めない', () => {
    setup((s) => {
      patch(s.items, 6, { kind: '' });
      patch(s.filters, 2, { target: '存在しない項目' });
    });
    expect(saveItem(ITEM.organic, { kind: '有無' })).toMatchObject({ ok: true });
  });

  it('修復の段階の数が区分けの範囲に合わないときは INVALID。合う数なら保存する', () => {
    setup(brokenRoast);
    expect(saveItem(ITEM.roast, { kind: '段階評価', levels: 5 })).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '区分け' }],
    });
    expect(saveItem(ITEM.roast, { kind: '段階評価', levels: 7 })).toMatchObject({ ok: true });
  });

  it('区分けのない項目を段階評価で直すと、有効な絞り込みに区分けがないので INVALID', () => {
    setup((s) => patch(s.items, 4, { kind: '' }));
    expect(saveItem(ITEM.tag, { kind: '段階評価', levels: 5 })).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '絞り込み' }],
    });
  });

  it('修復と名前の変更を同時に保存しても、書き換える参照は新しい誤りに数えない', () => {
    const gas = setup(brokenRoast);
    expect(saveItem(ITEM.roast, { name: '煎り', kind: '段階評価', levels: 7 })).toMatchObject({
      ok: true,
    });
    expect(shown(gas, SORT_TAB, 3, 'target')).toBe('煎り');
  });
});

describe('シナリオ: 新規項目はサーバーが種類ごとの固定の出し方を設定する', () => {
  /** 送った出し方は使わない */
  const sent = { display: 'バー', group: '別の', onCard: true, onDetail: false } as const;

  it.each([
    ['段階評価', 5, SCALE_LAYOUT],
    ['選択式（単一選択）', null, CHOICE_LAYOUT],
    ['選択式（複数選択）', null, CHOICE_LAYOUT],
    ['有無', null, FLAG_LAYOUT],
  ])('%s', (kind, levels, layout) => {
    const gas = setup();
    expect(newItem({ ...sent, name: '苦味', kind: kind as '有無', levels })).toMatchObject({
      ok: true,
    });
    const [row] = rowNamed(gas, ITEM_TAB, 'name', '苦味');
    expect(layoutOf(gas, row!)).toEqual(layout);
  });

  it('段階評価でない新しい項目の段階の数は、空にする', () => {
    const gas = setup();
    newItem({ name: '苦味', kind: '有無', levels: 5 });
    const [row] = rowNamed(gas, ITEM_TAB, 'name', '苦味');
    expect(shown(gas, ITEM_TAB, row!, 'levels')).toBe('');
  });
});

describe('シナリオ: 使用中のグループ名と同じ項目名は保存できない', () => {
  const content = '項目名『味のバランス』が、グループの名前と同じです';

  it.each([
    ['段階評価', 5],
    ['有無', null],
  ])('%sの項目の追加は INVALID', (kind, levels) => {
    const gas = setup();
    const res = newItem({ name: '味のバランス', kind: kind as '有無', levels });
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    expect((res as { errors: { column: string; content: string }[] }).errors).toContainEqual(
      expect.objectContaining({ column: '項目名', content }),
    );
    noChange(gas);
  });

  it('改名も INVALID', () => {
    const gas = setup();
    expect(saveItem(ITEM.origin, { name: '味のバランス' })).toMatchObject(
      rejected('項目名', content),
    );
    noChange(gas);
  });

  it('グループと同じ名前になっている項目も、名前を変えない保存はできる', () => {
    setup((s) => patch(s.items, 6, { name: '味のバランス' }));
    expect(saveItem(ITEM.organic, { endLow: '弱' })).toMatchObject({ ok: true });
  });

  it('所属の項目がないグループの名前は使える', () => {
    setup((s) => patch(s.items, 3, { group: '' }));
    expect(saveItem(ITEM.origin, { name: '味のバランス' })).toMatchObject({ ok: true });
  });

  it('シートの直接の編集でグループと同じ名前になった項目は改名でき、グループを指す絞り込みは書き換えない', () => {
    const gas = setup((s) => {
      patch(s.items, 6, { name: '味のバランス' });
      patch(s.filters, 2, { target: '味のバランス' });
    });
    expect(saveItem(ITEM.organic, { name: '有機' })).toMatchObject({ ok: true });
    expect(shown(gas, FILTER_TAB, 2, 'target')).toBe('味のバランス');
  });
});

describe('シナリオ: 項目名の変更で元の項目名と同じ絞り込み見出しも同期する', () => {
  it('見出しが元の項目名と同じなら新しい項目名にし、絞り込みの行の更新番号は1だけ上がる', () => {
    const gas = setup();
    expect(saveItem(ITEM.roast, { name: '煎り' })).toMatchObject({ ok: true });
    expect(shown(gas, FILTER_TAB, 4, 'label')).toBe('煎り');
    expect(shown(gas, FILTER_TAB, 4, 'target')).toBe('煎り');
    expect(shown(gas, FILTER_TAB, 4, 'revision')).toBe('1');
  });

  it('見出しを変えていたら、見出しはそのまま', () => {
    const gas = setup((s) => patch(s.filters, 4, { label: '煎りの深さ' }));
    saveItem(ITEM.roast, { name: '煎り' });
    expect(shown(gas, FILTER_TAB, 4, 'label')).toBe('煎りの深さ');
    expect(shown(gas, FILTER_TAB, 4, 'target')).toBe('煎り');
  });

  it('新しい項目名が、ほかの絞り込みの見出しと重なるときは、見出しを変えない', () => {
    const gas = setup((s) => patch(s.filters, 2, { label: '煎り' }));
    expect(saveItem(ITEM.roast, { name: '煎り' })).toMatchObject({ ok: true });
    expect(shown(gas, FILTER_TAB, 4, 'label')).toBe('焙煎度');
    expect(shown(gas, FILTER_TAB, 4, 'target')).toBe('煎り');
  });

  it('対象が別の絞り込みは、見出しが元の項目名と同じでも変えない', () => {
    const gas = setup((s) => {
      removeRow(s.filters, 4);
      addRow(s.filters, 4, {
        id: 'f7z8x9c1v',
        label: '焙煎度',
        target: 'カテゴリ',
        enabled: true,
        revision: 0,
      });
    });
    saveItem(ITEM.roast, { name: '煎り' });
    expect(shown(gas, FILTER_TAB, 4, 'label')).toBe('焙煎度');
  });
});
