// ID の採番のテスト（T3-3 後半。#18）。ダミーデータだけを使う。
// ID の先頭の英字と形は、schema.ts の定義（ID_PREFIXES、ID_FORMAT）を読んで確かめる。値は写さない。
import { describe, expect, it } from 'vitest';
import { ID_FORMAT, ID_PREFIXES, MENU_TABS, type IdTab } from '../../server/sheets/schema';
import { baseSheets, withAddedIcons, withGrind } from '../../../test/helpers/menu-fixtures';
import { applyIds, assignMissingIds, type AssignedId } from './ids';
import type { MenuSheets, SheetRows } from './types';
import { validateMenu } from './validate';

type IdKey =
  | 'products'
  | 'categories'
  | 'deliveries'
  | 'orderChoices'
  | 'addedIcons'
  | 'items'
  | 'bands'
  | 'filters'
  | 'sorts';
const ID_KEYS = (Object.keys(MENU_TABS) as (keyof typeof MENU_TABS)[]).filter(
  (k): k is IdKey => MENU_TABS[k] in ID_PREFIXES,
);
const tabOf = (k: IdKey): IdTab => MENU_TABS[k] as IdTab;
const idsOf = (s: MenuSheets, k: IdKey): string[] =>
  (s[k] as SheetRows<{ id: string }>).rows.map((r) => r.id);
const rowsOf = (s: MenuSheets, k: IdKey) => s[k] as SheetRows<{ id: string }>;

const idPattern = (tab: IdTab) =>
  new RegExp(`^${ID_PREFIXES[tab]}[${ID_FORMAT.bodyChars}]{${ID_FORMAT.bodyLength}}$`);

/** 決まった順に値を返す、0 以上 1 未満の乱数（線形合同法）。 */
function lcg(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

/** 呼ばれた回数に応じて値を返す乱数。 */
const bySequence = (valueAt: (call: number) => number) => {
  let n = 0;
  return () => valueAt(n++);
};

/** 豆タブの先頭の行だけ ID が空の入力。 */
function oneEmptyProduct(): MenuSheets {
  const s = baseSheets();
  rowsOf(s, 'products').rows[0]!.id = '';
  return s;
}

/** 1つの ID を作るのに使う乱数の回数（実装に依らず測る）。 */
function drawsPerId(): number {
  let n = 0;
  assignMissingIds(oneEmptyProduct(), () => {
    n += 1;
    return 0.5;
  });
  return n;
}

/** 乱数が 0 のときに作られる豆の ID。 */
const idForZero = (): string => assignMissingIds(oneEmptyProduct(), () => 0)[0]!.id;

/** すべての ID のあるタブの、先頭の行の ID を空にした入力と、空にした行。 */
function emptiedFirstRows(): { sheets: MenuSheets; emptied: { tab: IdTab; row: number }[] } {
  // 注文時の選択肢とアイコンのタブも、ID のあるタブ（T3-5、#110）。基準の入力は見出しの行だけなので、行を足す
  const sheets = withAddedIcons(withGrind(baseSheets()));
  const emptied: { tab: IdTab; row: number }[] = [];
  for (const k of ID_KEYS) {
    const sheet = rowsOf(sheets, k);
    // 項目は、豆の値が ID で指しているので、どの豆の値にも入っていない最後の項目（有無）にする
    const i = k === 'items' ? sheet.rows.length - 1 : 0;
    sheet.rows[i]!.id = '';
    emptied.push({ tab: tabOf(k), row: sheet.rowNumbers[i]! });
  }
  return { sheets, emptied };
}

describe('シナリオ: 空の ID の行に、ID が振られる', () => {
  it('このテストが扱う ID のあるタブは、ID_PREFIXES のタブすべてと同じ', () => {
    expect(ID_KEYS).toHaveLength(Object.keys(ID_PREFIXES).length);
  });

  it('空だった行にだけ、タブと行の番号つきで ID を振る', () => {
    const { sheets, emptied } = emptiedFirstRows();
    const assigned = assignMissingIds(sheets, lcg(1));
    const key = (a: { tab: IdTab; row: number }) => `${a.tab}:${a.row}`;
    expect(assigned.map(key).sort()).toStrictEqual(emptied.map(key).sort());
  });

  it('すべての ID があるときは、何も振らない', () => {
    expect(assignMissingIds(baseSheets(), lcg(1))).toStrictEqual([]);
  });

  it('振る ID は、そのタブの先頭の英字と決まった形（定義の ID_PREFIXES と ID_FORMAT）になる', () => {
    const { sheets } = emptiedFirstRows();
    for (const a of assignMissingIds(sheets, lcg(2))) {
      expect(a.id, a.tab).toMatch(idPattern(a.tab));
    }
  });

  it('乱数が 0 と、1 に最も近い値でも、決まった形の ID になる', () => {
    const { sheets } = emptiedFirstRows();
    for (const random of [() => 0, () => 1 - 2 ** -53]) {
      // 同じ値しか返さない乱数でも、タブごとに空の行は1つなので、重ならずに振れる
      for (const a of assignMissingIds(sheets, random))
        expect(a.id, a.tab).toMatch(idPattern(a.tab));
    }
  });

  it('すでにある ID は変わらず、空だった行にだけ振った ID が入る（applyIds）', () => {
    const { sheets, emptied } = emptiedFirstRows();
    const assigned = assignMissingIds(sheets, lcg(3));
    const applied = applyIds(sheets, assigned);
    for (const k of ID_KEYS) {
      const before = rowsOf(sheets, k);
      const after = rowsOf(applied, k);
      expect(after.rowNumbers).toStrictEqual(before.rowNumbers);
      after.rows.forEach((row, i) => {
        const wasEmpty = emptied.some((e) => e.tab === tabOf(k) && e.row === before.rowNumbers[i]);
        if (wasEmpty) {
          const a = assigned.find((x) => x.tab === tabOf(k) && x.row === before.rowNumbers[i]);
          expect(row.id).toBe(a?.id);
        } else expect(row.id).toBe(before.rows[i]!.id);
      });
    }
  });

  it('振った後の入力は、ID の誤りがなく検証を通る', () => {
    const { sheets } = emptiedFirstRows();
    const applied = applyIds(sheets, assignMissingIds(sheets, lcg(4)));
    expect(validateMenu(applied)).toStrictEqual([]);
  });

  it('applyIds は、ID 以外の欄とほかのタブを変えない', () => {
    const { sheets } = emptiedFirstRows();
    const applied = applyIds(sheets, assignMissingIds(sheets, lcg(5)));
    expect(applied.settings).toStrictEqual(sheets.settings);
    expect(applied.options).toStrictEqual(sheets.options);
    expect(applied.texts).toStrictEqual(sheets.texts);
    const strip = (s: MenuSheets, k: IdKey) =>
      rowsOf(s, k).rows.map(({ id: _id, ...rest }) => rest);
    for (const k of ID_KEYS) expect(strip(applied, k)).toStrictEqual(strip(sheets, k));
  });

  it('形の誤りの ID の行は、空でないので ID を振らず、そのまま残す', () => {
    const sheets = baseSheets();
    rowsOf(sheets, 'categories').rows[0]!.id = 'X-broken';
    expect(assignMissingIds(sheets, lcg(6))).toStrictEqual([]);
    expect(idsOf(applyIds(sheets, []), 'categories')[0]).toBe('X-broken');
  });
});

describe('ID は重ならない', () => {
  it('同じタブのすでにある ID と重なる値になったら作り直す', () => {
    const per = drawsPerId();
    const taken = idForZero();
    const sheets = baseSheets();
    rowsOf(sheets, 'products').rows[0]!.id = taken; // 2行目に乱数 0 の ID がある
    rowsOf(sheets, 'products').rows[1]!.id = ''; // 5行目に振る
    const [a] = assignMissingIds(
      sheets,
      bySequence((call) => (call < per ? 0 : 0.5)),
    );
    expect(a?.row).toBe(5);
    expect(a?.id).not.toBe(taken);
    expect(a?.id).toMatch(idPattern(tabOf('products')));
  });

  it('同じ呼び出しで振った ID と重なる値になったら作り直す', () => {
    const per = drawsPerId();
    const sheets = baseSheets();
    for (const r of rowsOf(sheets, 'products').rows) r.id = '';
    const assigned = assignMissingIds(
      sheets,
      bySequence((call) => (call < per * 2 ? 0 : 0.5)),
    );
    expect(assigned).toHaveLength(2);
    expect(assigned[0]!.id).not.toBe(assigned[1]!.id);
  });

  it('空の行が多くても、同じタブのすべての ID が重ならない', () => {
    const sheets = baseSheets();
    const products = rowsOf(sheets, 'products');
    const template = products.rows[0]!;
    products.rows = Array.from({ length: 300 }, () => ({ ...template, id: '' }));
    products.rowNumbers = products.rows.map((_, i) => i + 2);
    const assigned = assignMissingIds(sheets, lcg(7));
    expect(assigned).toHaveLength(300);
    expect(new Set(assigned.map((a) => a.id)).size).toBe(300);
  });

  it('乱数が同じ値しか返さず、振れないときは、崩れた前提（乱数）が分かる文の例外を出す', () => {
    const sheets = baseSheets();
    rowsOf(sheets, 'products').rows[0]!.id = idForZero();
    rowsOf(sheets, 'products').rows[1]!.id = '';
    expect(() => assignMissingIds(sheets, () => 0)).toThrow(/乱数/);
  });
});

describe('入力を変えない', () => {
  it('assignMissingIds は入力を変えない', () => {
    const { sheets } = emptiedFirstRows();
    const before = structuredClone(sheets);
    assignMissingIds(sheets, lcg(8));
    expect(sheets).toStrictEqual(before);
  });

  it('applyIds は入力を変えず、新しいオブジェクトを返す', () => {
    const { sheets } = emptiedFirstRows();
    const assigned: AssignedId[] = assignMissingIds(sheets, lcg(9));
    const before = structuredClone(sheets);
    const applied = applyIds(sheets, assigned);
    expect(sheets).toStrictEqual(before);
    expect(applied).not.toBe(sheets);
    expect(rowsOf(applied, 'products').rows[0]).not.toBe(rowsOf(sheets, 'products').rows[0]);
  });
});
