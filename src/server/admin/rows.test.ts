// 管理画面の保存の土台の純粋関数（T4-8。#60）。行の配列だけを渡す。ダミーデータだけを使う。
import { describe, expect, it } from 'vitest';
import {
  checkReorder,
  duplicateResolution,
  locateRow,
  locateRowByName,
  mergeItemValues,
} from './rows';
import { TABS, VALIDATED_TABS } from '../sheets/schema';

const rev = (id: string, revision = 0) => ({ id, revision });

describe('locateRow: 保存先の行を ID で探す', () => {
  const ids = ['b00000001', 'b00000002', 'b00000003'];
  const rows = [2, 3, 4];

  it('1行だけあれば、その行の位置とシートの行の番号を返す', () => {
    expect(locateRow('豆', ids, rows, 'b00000002')).toEqual({ type: 'found', index: 1, row: 3 });
  });

  it('0行なら、places が空で column が null の誤りを1件返す（validation.md §3）', () => {
    expect(locateRow('豆', ids, rows, 'b99999999')).toEqual({
      type: 'invalid',
      errors: [
        {
          tab: '豆',
          places: [],
          column: null,
          message:
            '保存できませんでした。保存先の行が豆タブに見つかりません。画面を再読み込みして、もう一度操作してください。',
          target: '豆の追加・編集',
          content:
            '保存できませんでした。保存先の行が豆タブに見つかりません。画面を再読み込みして、もう一度操作してください。',
        },
      ],
    });
  });

  it('2行以上なら、重なる行すべてを places に入れ、column は ID にする。3行重なれば「、」でつなぐ', () => {
    const result = locateRow('豆', ['b1', 'b2', 'b1', 'b1'], [2, 3, 4, 7], 'b1');
    expect(result).toEqual({
      type: 'invalid',
      errors: [
        {
          tab: '豆',
          places: [
            { row: 2, rowId: 'b1' },
            { row: 4, rowId: 'b1' },
            { row: 7, rowId: 'b1' },
          ],
          column: 'ID',
          message:
            '保存できませんでした。豆 2行目、4行目と7行目の ID が重なっています。増えた方の行の ID を消してから、もう一度操作してください。',
          target: '豆の追加・編集',
          content:
            '保存できませんでした。豆 2行目、4行目と7行目の ID が重なっています。増えた方の行の ID を消してから、もう一度操作してください。',
        },
      ],
    });
  });

  it('非表示タブで2行以上なら、PC でスプレッドシートからそのタブを開く操作も案内する', () => {
    const result = locateRow('カテゴリ', ['c1', 'c2', 'c1'], [2, 3, 5], 'c1');
    expect(result).toEqual({
      type: 'invalid',
      errors: [
        {
          tab: 'カテゴリ',
          places: [
            { row: 2, rowId: 'c1' },
            { row: 5, rowId: 'c1' },
          ],
          column: 'ID',
          message:
            '保存できませんでした。カテゴリ 2行目と5行目の ID が重なっています。PC でスプレッドシートの「非表示のシートを表示」からカテゴリタブを開き、増えた方の行の ID を消してから、もう一度操作してください。',
          target: '商品の共通設定',
          content:
            '保存できませんでした。カテゴリ 2行目と5行目の ID が重なっています。PC でスプレッドシートの「非表示のシートを表示」からカテゴリタブを開き、増えた方の行の ID を消してから、もう一度操作してください。',
        },
      ],
    });
  });

  it('空の ID は探さない（空の ID の行を保存先にしない）', () => {
    expect(locateRow('豆', ['', 'b1'], [2, 3], '').type).toBe('invalid');
  });
});

describe('checkReorder: 並び替えの照合', () => {
  const current = [rev('a', 1), rev('b', 0), rev('c', 4)];

  it('今の並びと更新番号が before と同じで、after が同じ ID の並べ替えなら ok', () => {
    expect(checkReorder(current, current, ['c', 'a', 'b'])).toEqual({
      type: 'ok',
      order: ['c', 'a', 'b'],
    });
  });

  it('更新番号が1つ違えば conflict。今の更新番号を行の ID ごとに返す', () => {
    const before = [rev('a', 1), rev('b', 0), rev('c', 3)];
    expect(checkReorder(current, before, ['a', 'b', 'c'])).toEqual({
      type: 'conflict',
      currentRevisions: { a: 1, b: 0, c: 4 },
    });
  });

  it('今の並びの順が before と違えば conflict', () => {
    const before = [rev('c', 4), rev('b', 0), rev('a', 1)];
    expect(checkReorder(current, before, ['a', 'b', 'c']).type).toBe('conflict');
  });

  it('別の画面が行を足していて、今の行が before より多ければ conflict', () => {
    const now = [...current, rev('d')];
    expect(checkReorder(now, current, ['a', 'b', 'c']).type).toBe('conflict');
  });

  it('別の画面が行を減らしていて、今の行が before より少なければ conflict', () => {
    expect(checkReorder(current.slice(0, 2), current, ['a', 'b', 'c']).type).toBe('conflict');
  });

  it.each([
    ['after が1つ足りない', ['a', 'b']],
    ['after に before にない ID がある', ['a', 'b', 'x']],
    ['after に同じ ID が2つある', ['a', 'a', 'b']],
    ['after が空', []],
  ])('%s: bad（今と違っていても、after の誤りが先）', (_name, after) => {
    expect(checkReorder(current, current, after).type).toBe('bad');
    expect(checkReorder([rev('z')], current, after).type).toBe('bad');
  });

  it('0行どうしの並び替えは ok', () => {
    expect(checkReorder([], [], [])).toEqual({ type: 'ok', order: [] });
  });
});

describe('mergeItemValues: 項目の値の合成', () => {
  const IDS = ['i1', 'i2', 'i3'];

  it('送ったキーだけを書き換え、送らなかったキーは残す', () => {
    expect(mergeItemValues({ i1: 3, i2: ['ナッツ'] }, { i1: 5 }, IDS)).toEqual({
      i1: 5,
      i2: ['ナッツ'],
    });
  });

  it('null を送ったキーは消す', () => {
    const merged = mergeItemValues({ i1: 3, i2: ['ナッツ'] }, { i2: null }, IDS);
    expect(merged).toEqual({ i1: 3 });
    expect('i2' in merged).toBe(false);
  });

  it('項目タブにない ID のキーは書かない。ほかのキーは書く', () => {
    expect(mergeItemValues({ i1: 3 }, { i9: 7, i1: 4 }, IDS)).toEqual({ i1: 4 });
  });

  it('現在の値にある、項目タブにない ID のキーは残す', () => {
    expect(mergeItemValues({ i9: 1, i1: 3 }, { i1: 4 }, IDS)).toEqual({ i9: 1, i1: 4 });
  });

  it('__proto__、constructor、toString のキーは、項目タブになければ書かず、プロトタイプも変えない', () => {
    const sent = JSON.parse(
      '{"__proto__":{"polluted":true},"constructor":1,"toString":2,"i1":4}',
    ) as Record<string, never>;
    const merged = mergeItemValues({}, sent, IDS);
    expect(Object.keys(merged)).toEqual(['i1']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(merged)).not.toHaveProperty('polluted');
  });

  it('現在の値に __proto__ のキーがあっても、結果のプロトタイプは変わらず、キーも増えない', () => {
    const current = JSON.parse('{"__proto__":{"polluted":true},"i1":1}') as Record<string, unknown>;
    const merged = mergeItemValues(current, { i1: 2 }, IDS);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(merged.polluted).toBeUndefined();
    expect(merged.i1).toBe(2);
  });

  it('入力のオブジェクトを書き換えない', () => {
    const current = Object.freeze({ i1: 3 });
    const sent = Object.freeze({ i1: 4 });
    expect(() => mergeItemValues(current, sent, IDS)).not.toThrow();
    expect(current).toEqual({ i1: 3 });
  });

  it('JSON にして読み直せる（項目の値のセルに書く文字になる）', () => {
    const merged = mergeItemValues({ i1: 3 }, { i2: ['ナッツ', 'ベリー'], i3: true }, IDS);
    expect(JSON.parse(JSON.stringify(merged))).toEqual({
      i1: 3,
      i2: ['ナッツ', 'ベリー'],
      i3: true,
    });
  });
});

describe('locateRowByName: 保存先の行を名前で探す（設定は設定名。validation.md §3）', () => {
  const names = ['受付中', '案内文', 'お知らせ'];
  const rows = [2, 5, 7];

  it('1行だけあれば、その行の位置とシートの行の番号を返す', () => {
    expect(locateRowByName('設定', '設定名', names, rows, '案内文')).toEqual({
      type: 'found',
      index: 1,
      row: 5,
    });
  });

  it('0行なら、ID で探す保存と同じ文言で、places が空で column が null の誤りを1件返す。設定は、対象の名前を画面の呼び方にし、setting に欄名を入れる', () => {
    const byId = locateRow('設定', ['x'], [2], 'y');
    if (byId.type !== 'invalid') throw new Error('見つからないはず');
    expect(locateRowByName('設定', '設定名', names, rows, '刻みg')).toEqual({
      type: 'invalid',
      errors: [{ ...byId.errors[0], setting: 'stepGrams', target: '選択単位' }],
    });
  });

  it('2行以上なら、重なる行すべてを places に入れ、column は列の見出し、文言は名前で探す保存の形', () => {
    expect(
      locateRowByName('設定', '設定名', ['案内文', '受付中', '案内文'], [3, 4, 5], '案内文'),
    ).toEqual({
      type: 'invalid',
      errors: [
        {
          tab: '設定',
          places: [
            { row: 3, rowId: null },
            { row: 5, rowId: null },
          ],
          column: '設定名',
          setting: 'guide',
          message:
            '保存できませんでした。設定 3行目と5行目の設定名『案内文』が重なっています。PC でスプレッドシートの「非表示のシートを表示」から設定タブを開き、増えた方の行を消してから、もう一度操作してください。',
          target: '注文前の案内',
          content:
            '保存できませんでした。設定 3行目と5行目の設定名『案内文』が重なっています。PC でスプレッドシートの「非表示のシートを表示」から設定タブを開き、増えた方の行を消してから、もう一度操作してください。',
        },
      ],
    });
  });

  it('3行重なれば「、」でつなぎ、空の名前は探さない（0行）', () => {
    const three = locateRowByName('設定', '設定名', ['a', 'a', 'a'], [2, 3, 6], 'a');
    expect(three).toMatchObject({
      type: 'invalid',
      errors: [{ message: expect.stringContaining('設定 2行目、3行目と6行目の設定名『a』') }],
    });
    expect(locateRowByName('設定', '設定名', ['', 'x'], [2, 3], '')).toMatchObject({
      type: 'invalid',
      errors: [{ places: [], column: null }],
    });
  });
});

describe('duplicateResolution: タブの hidden に応じて解消手順を返す（validation.md §3）', () => {
  it('VALIDATED_TABS の全13タブで、hidden と「非表示のシートを表示」の有無が一致し、「複写」を含まない', () => {
    for (const tab of VALIDATED_TABS) {
      const def = TABS.find((t) => t.name === tab);
      expect(def, tab).toBeDefined();
      for (const target of ['行の ID', '行', '列'] as const) {
        const msg = duplicateResolution(tab, target);
        const what = target === '行の ID' ? '行の ID ' : target;
        expect(msg, `${tab}/${target}`).not.toContain('複写');
        if (def!.hidden) {
          expect(msg, `${tab}/${target}`).toBe(
            `PC でスプレッドシートの「非表示のシートを表示」から${tab}タブを開き、増えた方の${what}を消してから、もう一度操作してください。`,
          );
        } else {
          expect(msg, `${tab}/${target}`).toBe(
            `増えた方の${what}を消してから、もう一度操作してください。`,
          );
        }
      }
    }
  });
});
