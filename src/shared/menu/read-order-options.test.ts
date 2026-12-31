// 注文時の選択肢タブ、アイコンタブ、受け取り方法の送料無料になる豆代の読み取り（T3-5、#110。data-model.md §4.1）。
// 入力は、セルの表示の文字（getDisplayValues）の2次元配列。添字0がシートの1行目。
import { describe, expect, it } from 'vitest';
import {
  ICON,
  ORDER_CHOICE,
  PNG,
  addedIconRow,
  baseSheets,
  emptyRaw,
  headerRowOf,
  orderChoiceRow,
  rawRowOf,
  toRaw,
  withAddedIcons,
  withGrind,
} from '../../../test/helpers/menu-fixtures';
import { buildCatalog } from './catalog';
import { readMenuSheets } from './read';
import type { RawMenuSheets } from './types';

const withTab = <K extends keyof RawMenuSheets>(key: K, rows: RawMenuSheets[K]): RawMenuSheets => ({
  ...emptyRaw(),
  [key]: rows,
});
const choiceRaw = (cells: Record<string, unknown>) => rawRowOf('orderChoices', cells);
const iconRaw = (cells: Record<string, unknown>) => rawRowOf('addedIcons', cells);
const readChoices = (...rows: unknown[][]) =>
  readMenuSheets(withTab('orderChoices', [headerRowOf('orderChoices'), ...rows])).orderChoices;
const readIcons = (...rows: unknown[][]) =>
  readMenuSheets(withTab('addedIcons', [headerRowOf('addedIcons'), ...rows])).addedIcons;
const readDeliveries = (...rows: unknown[][]) =>
  readMenuSheets(withTab('deliveries', [headerRowOf('deliveries'), ...rows])).deliveries;

describe('注文時の選択肢タブの読み取り', () => {
  it('2行目から1行が1件。文字は前後の空白（全角を含む）を取り除き、料金は数、有効は真偽に読む', () => {
    const { rows, rowNumbers } = readChoices(
      choiceRaw({
        id: ORDER_CHOICE.medium,
        name: '　挽き方 ',
        value: ' 中挽き　',
        fee: '50',
        enabled: 'TRUE',
        revision: '2',
      }),
    );
    expect(rowNumbers).toEqual([2]);
    expect(rows).toStrictEqual([
      {
        id: ORDER_CHOICE.medium,
        name: '挽き方',
        value: '中挽き',
        fee: 50,
        enabled: true,
        revision: 2,
      },
    ]);
  });

  it('料金が空なら null、数として読めない文字は文字のまま渡す（検証が誤りにする）', () => {
    const { rows } = readChoices(
      choiceRaw({ name: '挽き方', value: '豆のまま', fee: '' }),
      choiceRaw({ name: '挽き方', value: '中挽き', fee: '五十' }),
      choiceRaw({ name: '挽き方', value: '極細挽き', fee: '-1' }),
      choiceRaw({ name: '挽き方', value: '細挽き', fee: '1.5' }),
    );
    expect(rows.map((r) => r.fee)).toStrictEqual([null, '五十', -1, 1.5]);
  });

  it('有効のチェックボックスが FALSE または空なら false', () => {
    const { rows } = readChoices(
      choiceRaw({ name: '挽き方', value: '豆のまま', enabled: 'FALSE' }),
      choiceRaw({ name: '挽き方', value: '中挽き', enabled: '' }),
    );
    expect(rows.map((r) => r.enabled)).toStrictEqual([false, false]);
  });

  it('空の行は飛ばし、残した行の番号は、シートの行の番号のまま', () => {
    const { rows, rowNumbers } = readChoices(
      choiceRaw({ name: '挽き方', value: '豆のまま', enabled: 'TRUE' }),
      choiceRaw({}),
      choiceRaw({ name: '挽き方', value: '中挽き', enabled: 'TRUE' }),
    );
    expect(rows.map((r) => r.value)).toStrictEqual(['豆のまま', '中挽き']);
    expect(rowNumbers).toStrictEqual([2, 4]);
  });

  it('ID だけが入った行は、空の行にしない', () => {
    const { rows } = readChoices(choiceRaw({ id: ORDER_CHOICE.plain }));
    expect(rows).toHaveLength(1);
  });

  it('見出しの行だけ（初期の状態）なら0行。タブの配列が空でも例外にならず0行', () => {
    expect(readChoices().rows).toStrictEqual([]);
    expect(readMenuSheets(withTab('orderChoices', [])).orderChoices).toStrictEqual({
      rows: [],
      rowNumbers: [],
    });
  });

  it('前後の全角の空白が違うだけの選択肢の名前は、同じ名前としてメニューにまとまる（data-model.md §4.2 の例）', () => {
    const raw = {
      ...toRaw(baseSheets()),
      orderChoices: [
        headerRowOf('orderChoices'),
        choiceRaw({ id: 'o1a2b3c4d', name: '挽き方', value: '豆のまま', enabled: 'TRUE' }),
        choiceRaw({
          id: 'o2a2b3c4d',
          name: '　挽き方　',
          value: '中挽き',
          fee: '50',
          enabled: 'TRUE',
        }),
      ],
    };
    const sheets = readMenuSheets(raw);
    const { catalog } = buildCatalog(sheets, {
      version: 'v',
      publishedAt: '2026-12-01T10:00:00+09:00',
    });
    expect(catalog.orderChoices).toStrictEqual([
      {
        name: '挽き方',
        values: [
          { id: 'o1a2b3c4d', value: '豆のまま', fee: 0 },
          { id: 'o2a2b3c4d', value: '中挽き', fee: 50 },
        ],
      },
    ]);
  });
});

describe('アイコンタブの読み取り', () => {
  it('名前と画像は、前後の空白（全角を含む）を取り除く（セル末尾の改行も残らない）', () => {
    const { rows, rowNumbers } = readIcons(
      iconRaw({ id: ICON.gesha, name: ' 追加_ゲイシャ　', image: `${PNG}\n`, revision: '1' }),
    );
    expect(rowNumbers).toEqual([2]);
    expect(rows).toStrictEqual([
      { id: ICON.gesha, name: '追加_ゲイシャ', image: PNG, revision: 1 },
    ]);
  });

  it('空の行は飛ばす', () => {
    const { rows, rowNumbers } = readIcons(
      iconRaw({ name: '追加_ゲイシャ', image: PNG }),
      iconRaw({}),
      iconRaw({ name: '追加_季節', image: PNG }),
    );
    expect(rows.map((r) => r.name)).toStrictEqual(['追加_ゲイシャ', '追加_季節']);
    expect(rowNumbers).toStrictEqual([2, 4]);
  });

  it('見出しの行だけなら0行', () => {
    expect(readIcons().rows).toStrictEqual([]);
  });
});

describe('受け取り方法の送料無料になる豆代の読み取り', () => {
  const delivery = (cells: Record<string, unknown>) =>
    rawRowOf('deliveries', { name: '郵送', fee: '300', enabled: 'TRUE', ...cells });

  it('空は null、数の表記は数（3000、0）、数として読めない文字は文字のまま渡す', () => {
    const { rows } = readDeliveries(
      delivery({ freeShippingFrom: '' }),
      delivery({ freeShippingFrom: '3000' }),
      delivery({ freeShippingFrom: '0' }),
      delivery({ freeShippingFrom: '¥3000' }),
      delivery({ freeShippingFrom: '-1' }),
    );
    expect(rows.map((r) => r.freeShippingFrom)).toStrictEqual([null, 3000, 0, '¥3000', -1]);
  });

  it('見出しがない（列を足す前のシート）ときは、全行を空（null）として読む', () => {
    const header = headerRowOf('deliveries').filter((h) => h !== '送料無料になる豆代');
    const cells = ['', '郵送', '300', '', 'TRUE', '0'];
    const { rows } = readMenuSheets(withTab('deliveries', [header, cells])).deliveries;
    expect(rows[0]?.freeShippingFrom).toBeNull();
  });
});

describe('読み取りの往復', () => {
  it('新しい2つのタブの行は、セルの文字に直して読み直すと同じになる', () => {
    const s = withAddedIcons(withGrind(baseSheets()));
    s.orderChoices.rows.push(orderChoiceRow('o6n8q1r3s', '袋', '袋あり', 30));
    s.orderChoices.rowNumbers.push(5);
    s.addedIcons.rows.push(addedIconRow('a5n8q1r3s', '追加_限定'));
    s.addedIcons.rowNumbers.push(4);
    const read = readMenuSheets(toRaw(s));
    expect(read.orderChoices).toStrictEqual(s.orderChoices);
    expect(read.addedIcons).toStrictEqual(s.addedIcons);
  });
});
