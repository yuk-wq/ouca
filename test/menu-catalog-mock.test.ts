// T3-3 後半（#18）。公開用のメニューの作成を、モックと照らし合わせる。
// - 行のモックと Catalog の組（mock/variants/discontinued.json、hidden.json）
// - 現行メニューを表すシートの入力 → 読み取り → 検証 → ID の採番 → 公開用のメニュー = mock/catalog.json
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { baseSheets } from './helpers/menu-fixtures';
import { currentMenuRaw } from './fixtures/current-menu-sheets';
import { applyIds, assignMissingIds } from '../src/shared/menu/ids';
import { buildCatalog } from '../src/shared/menu/catalog';
import { readMenuSheets } from '../src/shared/menu/read';
import type { MenuSheets } from '../src/shared/menu/types';
import { validateMenu } from '../src/shared/menu/validate';
import { catalog as checkCatalog } from './helpers/shape';
import type { Catalog, CategoryRow, ItemRow, ProductRow } from '../src/shared/types';

const root = resolve(__dirname, '..');
const readJson = <T>(rel: string): T => JSON.parse(readFileSync(resolve(root, rel), 'utf8')) as T;

type RowsMock = {
  categories: CategoryRow[];
  items: ItemRow[];
  products: ProductRow[];
  catalog: Catalog;
};

/** 決まった順に値を返す、0 以上 1 未満の乱数（線形合同法）。 */
function lcg(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

/**
 * 行のモックから入力を作る。行のモックにない欄（区分け、選択肢の候補）は、組の Catalog から補う。
 * 受け取り方法、絞り込み、並べ替え、文言、設定は、基準の入力のまま。
 */
function sheetsFromRowsMock(m: RowsMock): MenuSheets {
  const s = baseSheets();
  // 組の中で使うアイコンの名前を、候補として渡す
  s.iconCandidates = [
    ...new Set([...m.categories.map((c) => c.icon), ...m.products.map((p) => p.icon)]),
  ].filter((i) => i !== '');
  const seq = (n: number) => Array.from({ length: n }, (_, i) => i + 2);
  s.categories = {
    rows: m.categories.map((c) => ({ ...c })),
    rowNumbers: seq(m.categories.length),
  };
  s.items = { rows: m.items.map((i) => ({ ...i })), rowNumbers: seq(m.items.length) };
  s.products = {
    rows: m.products.map(({ values, ...p }) => ({ ...p, valuesText: JSON.stringify(values) })),
    rowNumbers: seq(m.products.length),
  };
  const bands = m.catalog.items.flatMap((it) =>
    it.kind === 'scale' ? it.bands.map((b) => ({ item: it.name, ...b })) : [],
  );
  s.bands = {
    rows: bands.map((b, i) => ({
      id: `r${String(i).padStart(8, '0')}`,
      item: b.item,
      name: b.name,
      from: b.from,
      to: b.to,
      revision: 0,
    })),
    rowNumbers: seq(bands.length).map((n) => n + 1),
  };
  s.options = m.catalog.items.flatMap((it) =>
    it.kind === 'single' || it.kind === 'multi'
      ? [
          {
            item: it.name,
            options: it.options.map((value, i) => ({ value, row: i + 3 })),
            revision: 0,
            revisionNotNumber: false,
          },
        ]
      : [],
  ) as never;
  s.options.forEach((c, i) => {
    c.columnNumber = i + 1;
  });
  return s;
}

describe('行のモックと Catalog の組から、同じ categories、items、products ができる', () => {
  for (const name of ['discontinued', 'hidden']) {
    it(`mock/variants/${name}.json: 行から作ったメニューの categories、items、products が、組の catalog と一致する`, () => {
      const m = readJson<RowsMock>(`mock/variants/${name}.json`);
      const s = sheetsFromRowsMock(m);
      expect(validateMenu(s)).toStrictEqual([]);
      const { catalog } = buildCatalog(s, {
        version: m.catalog.version,
        publishedAt: m.catalog.publishedAt,
      });
      expect(catalog.categories).toStrictEqual(m.catalog.categories);
      expect(catalog.items).toStrictEqual(m.catalog.items);
      expect(catalog.products).toStrictEqual(m.catalog.products);
    });
  }
});

describe('シナリオ: 現行メニューの入力から、現行メニューのモックと同じメニューができる', () => {
  const mock = readJson<Catalog>('mock/catalog.json');
  const meta = { version: mock.version, publishedAt: mock.publishedAt };

  it('読み取り、検証は誤りの一覧が空になる', () => {
    expect(validateMenu(readMenuSheets(currentMenuRaw()))).toStrictEqual([]);
  });

  it('ID が空の行には ID が振られ、豆と項目の ID は変わらない', () => {
    const sheets = readMenuSheets(currentMenuRaw());
    const assigned = assignMissingIds(sheets, lcg(11));
    const tabs = new Set(assigned.map((a) => a.tab));
    expect(tabs.size).toBe(5); // カテゴリ、受け取り方法、区分け、絞り込み、並べ替え
    const applied = applyIds(sheets, assigned);
    expect(applied.products.rows.map((r) => r.id)).toStrictEqual(
      sheets.products.rows.map((r) => r.id),
    );
    expect(applied.items.rows.map((r) => r.id)).toStrictEqual(sheets.items.rows.map((r) => r.id));
    expect(validateMenu(applied)).toStrictEqual([]);
  });

  it('読み取り → 検証 → ID の採番 → 公開用のメニュー: mock/catalog.json と一致する（バージョンと公開日時は同じ値を渡す）', () => {
    const sheets = readMenuSheets(currentMenuRaw());
    expect(validateMenu(sheets)).toStrictEqual([]);
    const filled = applyIds(sheets, assignMissingIds(sheets, lcg(12)));
    const { catalog, serverSettings } = buildCatalog(filled, meta);
    expect(catalog).toStrictEqual(mock);
    expect(checkCatalog(catalog, 'catalog')).toStrictEqual([]);
    expect(serverSettings).toStrictEqual({ notifyEmail: '' });
  });

  it('振られる ID が違っても（乱数が違っても）、メニューは同じになる', () => {
    const sheets = readMenuSheets(currentMenuRaw());
    const a = applyIds(sheets, assignMissingIds(sheets, lcg(13)));
    const b = applyIds(sheets, assignMissingIds(sheets, lcg(14)));
    expect(buildCatalog(a, meta).catalog).toStrictEqual(buildCatalog(b, meta).catalog);
  });
});
