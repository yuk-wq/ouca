// 公開データ（Catalog）を読む処理が、古い形式を今の形式にして返す（docs/to-be/spec/loader.md §15.5、§15.6）。GAS のテストダブルでテストする。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installGas } from '../../../test/fakes/gas';
import { catalogOf, gasWithPublished, sampleCatalogJson } from '../../../test/helpers/catalog-book';
import { ctxOf } from '../../../test/helpers/sheet-book';
import { CATALOG_UPGRADES } from '../../shared/catalog-upgrade';
import { SCHEMA_VERSION } from '../../shared/types';
import * as mod from '../module';
import { putCatalogCache, readCatalogCache } from '../publish/cache';
import { readCatalogWithoutLock } from './get-catalog';

afterEach(() => {
  for (const key of Object.keys(CATALOG_UPGRADES)) delete CATALOG_UPGRADES[Number(key)];
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const NAME = 'シナリオ: 新しいコードは、古い形式の公開データも読める';
const upgrade0to1 = (c: Record<string, unknown>) => ({ ...c, schemaVersion: 1, upgraded: true });
/** 古い形式（schemaVersion が 0）の公開した内容の JSON */
const oldJson = () => JSON.stringify({ ...catalogOf(sampleCatalogJson()), schemaVersion: 0 });
const getCatalog = () => mod.api(ctxOf(), { op: 'getCatalog' });
const cache = () => CacheService.getScriptCache()!;

describe(NAME, () => {
  it(`${NAME}（_公開データ が古い形式のとき、schemaVersion で見分けて、変換の表を通した今の形式で返る）`, () => {
    CATALOG_UPGRADES[0] = upgrade0to1;
    gasWithPublished(oldJson());
    expect(getCatalog()).toMatchObject({
      schemaVersion: SCHEMA_VERSION,
      upgraded: true,
      version: catalogOf(sampleCatalogJson()).version,
    });
  });

  it(`${NAME}（キャッシュに前のコードが置いた古い形式の内容があっても、今の形式で返る）`, () => {
    CATALOG_UPGRADES[0] = upgrade0to1;
    gasWithPublished(oldJson());
    putCatalogCache(cache(), oldJson(), catalogOf(oldJson()).version);
    expect(getCatalog()).toMatchObject({ schemaVersion: SCHEMA_VERSION, upgraded: true });
  });

  it(`${NAME}（シートから読んでキャッシュに置くのは、変換した後の JSON）`, () => {
    CATALOG_UPGRADES[0] = upgrade0to1;
    gasWithPublished(oldJson());
    getCatalog();
    expect(JSON.parse(readCatalogCache(cache())!)).toMatchObject({
      schemaVersion: SCHEMA_VERSION,
      upgraded: true,
    });
  });

  it(`${NAME}（変換した結果は、読むだけで、シートに書き戻さない。書き戻すのは republish だけ）`, () => {
    CATALOG_UPGRADES[0] = upgrade0to1;
    const gas = gasWithPublished(oldJson());
    getCatalog();
    expect(gas.writtenValues).toEqual([]);
    expect(gas.sheetWrites).toEqual([]);
  });

  it(`${NAME}（ロックを取らずに読む処理（readCatalogWithoutLock）も、今の形式で返す）`, () => {
    CATALOG_UPGRADES[0] = upgrade0to1;
    gasWithPublished(oldJson());
    expect(readCatalogWithoutLock(SpreadsheetApp.getActive()!)).toMatchObject({
      schemaVersion: SCHEMA_VERSION,
      upgraded: true,
    });
  });

  it(`${NAME}（今の形式のときは、そのまま返る）`, () => {
    gasWithPublished(sampleCatalogJson());
    expect(getCatalog()).toEqual(catalogOf(sampleCatalogJson()));
  });

  it(`${NAME}（変換できないとき（変換の表が空、今より新しい形式）は、例外にせず、読んだ内容をそのまま返す）`, () => {
    gasWithPublished(oldJson());
    expect(getCatalog()).toEqual(JSON.parse(oldJson()));
    vi.unstubAllGlobals();
    const newer = JSON.stringify({ ...catalogOf(sampleCatalogJson()), schemaVersion: 2 });
    gasWithPublished(newer);
    expect(getCatalog()).toEqual(JSON.parse(newer));
  });

  it(`${NAME}（公開前（メニューのセルが空）は、これまでどおり null）`, () => {
    installGas().addTab('_公開データ', []);
    expect(getCatalog()).toBeNull();
  });
});
