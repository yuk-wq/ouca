// 想定外のセルの値でも、読み取りと検証が例外を出さず、誤りの一覧を返す（Issue #18 のシナリオ、validation.md §2.7）。
import { describe, expect, it } from 'vitest';
import {
  baseSheets,
  emptyRaw,
  headerRowOf,
  patch,
  rawRowOf,
  setSetting,
  toRaw,
} from '../../../test/helpers/menu-fixtures';
import { MENU_TABS, SETTING_ROWS, VALIDATED_TABS } from '../../server/sheets/schema';
import { readMenuSheets } from './read';
import type { MenuSheets, RawMenuSheets } from './types';
import { validateMenu } from './validate';

const run = (raw: RawMenuSheets) => validateMenu(readMenuSheets(raw));

/** 誤りの一覧の形が崩れていない。 */
const expectWellFormed = (errors: unknown) => {
  expect(Array.isArray(errors)).toBe(true);
  for (const e of errors as ReturnType<typeof validateMenu>) {
    expect(VALIDATED_TABS).toContain(e.tab);
    expect(typeof e.message).toBe('string');
    expect(e.message.length).toBeGreaterThan(0);
    expect(Array.isArray(e.places)).toBe(true);
    for (const p of e.places) {
      expect(Number.isInteger(p.row) && p.row >= 1).toBe(true);
      expect(p.rowId === null || typeof p.rowId === 'string').toBe(true);
    }
    expect(e.column === null || typeof e.column === 'string').toBe(true);
  }
};

describe('シナリオ: 想定外のセルの値でも、検証は止まらずに誤りの一覧を返す', () => {
  it('列が足りない行、見出しだけのタブ、空の配列のタブがあっても、例外を出さずに誤りの一覧を返す', () => {
    const raw: RawMenuSheets = {
      ...emptyRaw(),
      products: [headerRowOf('products'), ['b3n8x1c5d'], ['b7k2m9q4x', 'TRUE']],
      categories: [],
      items: [headerRowOf('items'), ['i2r4t6y8u', '焙煎度']],
      options: [],
      settings: [headerRowOf('settings'), ['受付中']],
    };
    expectWellFormed(run(raw));
  });

  it('見出しの行、データの行、選択肢タブの行が穴の空いた配列でも、例外を出さない', () => {
    const holey = (cells: unknown[]): unknown[] => {
      const a = new Array(cells.length + 1);
      cells.forEach((c, i) => {
        if (i % 2 === 0) a[i] = c;
      });
      return a;
    };
    const raw: RawMenuSheets = {
      ...emptyRaw(),
      products: [holey(headerRowOf('products')), holey(['b3n8x1c5d', 'TRUE', 'FALSE'])],
      items: [new Array(3), new Array(3)],
      settings: [holey(headerRowOf('settings')), holey(['受付中', 'TRUE'])],
      options: [holey(['味わい', '産地']), new Array(2), holey(['ナッツ', 'ブラジル'])],
      categories: [headerRowOf('categories'), new Array(4)],
    };
    expectWellFormed(run(raw));
  });

  it('文字でないセル（数、真偽、null、undefined、オブジェクト、配列、NaN）があっても、例外を出さない', () => {
    const weird = [
      null,
      undefined,
      0,
      7,
      -3,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      true,
      false,
      {},
      [],
      ['a'],
    ];
    const raw: RawMenuSheets = {
      ...emptyRaw(),
      products: [headerRowOf('products'), weird, [...weird].reverse()],
      items: [headerRowOf('items'), weird],
      options: [weird, weird, weird],
    };
    expectWellFormed(run(raw));
  });

  describe('豆の項目の値のセルが、JSON の配列、数、null、壊れた JSON、深い入れ子、型に合わない値でも、例外を出さない', () => {
    const cells = [
      '[4,3]',
      '4',
      'null',
      '"x"',
      '{"i2r4t6y8u":',
      '{"i2r4t6y8u":{"a":{"b":[1,2,{"c":null}]}},"i3q5w7e9r":[[1]],"i4m6n8b1v":{"x":1},"i6k8j1h3g":[]}',
      '{"__proto__":{"polluted":1},"constructor":1}',
      '{"i2r4t6y8u":1e999,"i3q5w7e9r":-1e999}',
      '['.repeat(100000) + ']'.repeat(100000),
      '{"a":'.repeat(100000) + '1' + '}'.repeat(100000),
      '{"i4m6n8b1v":[null,true,1,"a",[],{}],"i5c7x9z2l":"x"}',
    ];
    it.each(cells.map((c) => [c.length > 60 ? `${c.slice(0, 20)}…（${c.length}字）` : c, c]))(
      '項目の値が %s',
      (_label, cell) => {
        const s = baseSheets();
        patch(s.products, 5, { valuesText: cell as string });
        const errors = validateMenu(s);
        expectWellFormed(errors);
        expect(errors.length).toBeGreaterThan(0);
        expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      },
    );
  });

  it('数の欄が NaN、Infinity、極端に大きい数や小さい数でも、例外を出さず、誤りにする', () => {
    const s = baseSheets();
    patch(s.categories, 2, { price100g: Number.NaN });
    patch(s.categories, 3, { price100g: Number.POSITIVE_INFINITY });
    patch(s.deliveries, 2, { fee: Number.MAX_SAFE_INTEGER + 2 });
    patch(s.items, 2, { levels: Number.NEGATIVE_INFINITY });
    setSetting(s, '刻みg', Number.NaN);
    const errors = validateMenu(s);
    expectWellFormed(errors);
    expect(errors.some((e) => e.tab === 'カテゴリ' && e.places[0]?.row === 2)).toBe(true);
    expect(errors.some((e) => e.tab === 'カテゴリ' && e.places[0]?.row === 3)).toBe(true);
    expect(errors.some((e) => e.tab === '設定' && e.column === '刻みg')).toBe(true);
  });

  it('設定名、行の名前、グループの名前に、__proto__ や constructor のような名前があっても、例外を出さない', () => {
    const s = baseSheets();
    patch(s.items, 2, { name: '__proto__', group: 'constructor' });
    patch(s.items, 3, { name: 'constructor', group: '__proto__' });
    patch(s.categories, 2, { name: 'toString' });
    patch(s.products, 5, { category: 'hasOwnProperty' });
    expectWellFormed(validateMenu(s));
  });
});

describe('決まった種（seed）の擬似乱数で作った想定外の入力でも、例外を出さずに誤りの一覧を返す', () => {
  const mulberry32 = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const settingNames = SETTING_ROWS.map((r) => r.name);
  const strings = [
    '',
    ' ',
    '　',
    '\n',
    'a\nb',
    'TRUE',
    'FALSE',
    'true',
    '0',
    '1',
    '-1',
    '7',
    '1.5',
    '1e3',
    '５',
    'abc',
    '{',
    '[',
    '{}',
    '[]',
    'null',
    '"',
    "'",
    '<b>',
    '=SUM(A1)',
    '__proto__',
    'constructor',
    '{"i2r4t6y8u":4}',
    '{"i2r4t6y8u":"x","i4m6n8b1v":[1]}',
    '[[[[[[[[[[',
    '🍀'.repeat(9),
    '長い'.repeat(50),
    'STANDARD',
    'LIMITED',
    '焙煎度',
    '酸味',
    '味わい',
    '段階評価',
    '選択式（複数選択）',
    '有無',
    'ドット',
    'チップ',
    '小さい順',
    '大きい順',
    '全期間',
    '直近4週',
    'a@b',
    'b3n8x1c5d',
    'c1s2t3d4a',
    'i2r4t6y8u',
    ...settingNames,
  ];
  const others: unknown[] = [
    null,
    undefined,
    0,
    7,
    -3,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    true,
    false,
    {},
    [],
    ['a'],
    10n,
  ];

  const keys = Object.keys(MENU_TABS).filter((k) => k !== 'customers') as (keyof RawMenuSheets)[];

  const pick = <T>(rand: () => number, a: readonly T[]): T => a[Math.floor(rand() * a.length)] as T;
  const cell = (rand: () => number): unknown =>
    rand() < 0.85 ? pick(rand, strings) : pick(rand, others);

  const randomRaw = (rand: () => number): RawMenuSheets => {
    const raw = emptyRaw() as unknown as Record<string, unknown[][]>;
    for (const key of keys) {
      const header = raw[key]?.[0] ?? [];
      const width = Math.max(header.length, 4);
      const rows: unknown[] = [];
      rows.push(
        rand() < 0.8 && header.length > 0
          ? header
          : Array.from({ length: width }, () => cell(rand)),
      );
      const n = Math.floor(rand() * 7);
      for (let i = 0; i < n; i++) {
        if (rand() < 0.05) rows.push(pick(rand, [null, 'abc', 5]));
        else rows.push(Array.from({ length: Math.floor(rand() * (width + 3)) }, () => cell(rand)));
      }
      raw[key] = rand() < 0.05 ? [] : (rows as unknown[][]);
    }
    return raw as unknown as RawMenuSheets;
  };

  const mutatedBase = (rand: () => number): RawMenuSheets => {
    const raw = toRaw(baseSheets()) as unknown as Record<string, unknown[][]>;
    const count = 1 + Math.floor(rand() * 5);
    for (let k = 0; k < count; k++) {
      const rows = raw[pick(rand, keys)] ?? [];
      const row = rows[Math.floor(rand() * rows.length)];
      if (!Array.isArray(row)) continue;
      row[Math.floor(rand() * (row.length + 1))] = cell(rand);
    }
    return raw as unknown as RawMenuSheets;
  };

  const runSeeds = (make: (rand: () => number) => RawMenuSheets, from: number) => {
    for (let seed = from; seed < from + 300; seed++) {
      let result: unknown;
      try {
        result = run(make(mulberry32(seed)));
      } catch (e) {
        throw new Error(`seed ${seed} で例外: ${e instanceof Error ? e.message : String(e)}`);
      }
      expectWellFormed(result);
    }
  };

  it('完全にでたらめなセルの入力（300通り）', () => {
    runSeeds(randomRaw, 1);
  });

  it('誤りのない入力に、でたらめなセルを1〜5個混ぜた入力（300通り）', () => {
    runSeeds(mutatedBase, 1000);
  });

  it('同じ種からは同じ入力ができ、結果も同じになる（再現できる）', () => {
    const a = run(randomRaw(mulberry32(42)));
    const b = run(randomRaw(mulberry32(42)));
    expect(a).toEqual(b);
  });
});

describe('空の入力と、欄の足りない行', () => {
  it('すべてのタブが見出しだけの入力と、欄の足りない豆の行は、読み取りと検証が止まらない', () => {
    const raw = emptyRaw();
    expect(() =>
      run({
        ...raw,
        products: [headerRowOf('products'), rawRowOf('products', { name: 'ケニア', values: '[]' })],
      }),
    ).not.toThrow();
    const sheets: MenuSheets = readMenuSheets(raw);
    expect(() => validateMenu(sheets)).not.toThrow();
  });
});
