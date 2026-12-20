// 公開データ（Catalog）の古い形式を、今の形式にする（docs/to-be/spec/loader.md §15.5、§15.6、§15.9）。純粋関数。
import { afterEach, describe, expect, it } from 'vitest';
import { CATALOG_UPGRADES, upgradeCatalog } from './catalog-upgrade';
import { SCHEMA_VERSION } from './types';

afterEach(() => {
  for (const key of Object.keys(CATALOG_UPGRADES)) delete CATALOG_UPGRADES[Number(key)];
});

const catalog = (schemaVersion: unknown) => ({ schemaVersion, version: 'v-1', products: ['豆'] });
const from0to1 = (c: Record<string, unknown>) => ({ ...c, schemaVersion: 1, converted: true });

describe('シナリオ: 新しいコードは、古い形式の公開データも読める', () => {
  const NAME = 'シナリオ: 新しいコードは、古い形式の公開データも読める';

  it(`${NAME}（今の形式（schemaVersion が今のコードと同じ）は、変換せずにそのまま返る）`, () => {
    const value = catalog(SCHEMA_VERSION);
    expect(upgradeCatalog(value)).toEqual({ type: 'current', catalog: value });
  });

  it(`${NAME}（古い形式は、schemaVersion で見分けて、変換の表の関数を通して今の形式にする）`, () => {
    CATALOG_UPGRADES[0] = from0to1;
    const result = upgradeCatalog(catalog(0));
    expect(result.type).toBe('upgraded');
    if (result.type !== 'upgraded') return;
    expect(result.catalog).toMatchObject({ converted: true, version: 'v-1', products: ['豆'] });
    expect(result.catalog.schemaVersion).toBe(SCHEMA_VERSION);
  });

  it(`${NAME}（変換は、受け取った値を書き換えない）`, () => {
    CATALOG_UPGRADES[0] = (c) => {
      const next = { ...c, schemaVersion: 1 };
      (next as unknown as { products: string[] }).products.push('追加');
      return next;
    };
    const value = catalog(0);
    const copy = JSON.parse(JSON.stringify(value));
    upgradeCatalog(value);
    expect(value).toEqual(copy);
  });
});

describe('シナリオ: 作り直せないとき、前回の公開データのまま動き、公開を押し直すよう知らせる', () => {
  const NAME = 'シナリオ: 作り直せないとき、前回の公開データのまま動き、公開を押し直すよう知らせる';

  it(`${NAME}（変換の表が空で、古い形式のときは、変換できない）`, () => {
    expect(upgradeCatalog(catalog(0))).toEqual({ type: 'unsupported' });
  });

  it(`${NAME}（schemaVersion が今のコードより新しいときは、変換できない）`, () => {
    CATALOG_UPGRADES[0] = from0to1;
    expect(upgradeCatalog(catalog(SCHEMA_VERSION + 1))).toEqual({ type: 'unsupported' });
  });

  it(`${NAME}（schemaVersion が整数でないとき（小数、文字、null、欠けている）は、変換できない）`, () => {
    CATALOG_UPGRADES[0] = from0to1;
    for (const bad of [0.5, '0', '1', null, undefined, Number.NaN, true]) {
      expect(upgradeCatalog(catalog(bad)), String(bad)).toEqual({ type: 'unsupported' });
    }
    expect(upgradeCatalog({ version: 'v-1' })).toEqual({ type: 'unsupported' });
  });

  it(`${NAME}（必要な変換が表にないとき（途中の変換がない）は、変換できない）`, () => {
    CATALOG_UPGRADES[5] = from0to1;
    expect(upgradeCatalog(catalog(0))).toEqual({ type: 'unsupported' });
    expect(upgradeCatalog(catalog(-1))).toEqual({ type: 'unsupported' });
  });

  it(`${NAME}（変換の関数が例外を投げたときは、例外にせず、変換できない）`, () => {
    CATALOG_UPGRADES[0] = () => {
      throw new Error('boom');
    };
    expect(upgradeCatalog(catalog(0))).toEqual({ type: 'unsupported' });
  });

  it(`${NAME}（JSON として読んだ値がオブジェクトでないとき（配列、文字、null）は、変換できない）`, () => {
    for (const value of [null, [], 'text', 5, undefined]) {
      expect(upgradeCatalog(value)).toEqual({ type: 'unsupported' });
    }
  });
});
