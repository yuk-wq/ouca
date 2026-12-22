// 変換の表 CATALOG_UPGRADES に、形式 1 から今の形式の1つ前までの変換がそろっていること（docs/to-be/spec/loader.md §15.6）。
// catalog-upgrade.test.ts は表を空にするので、本物の表を見るテストはここに置く。
import { describe, expect, it } from 'vitest';
import { CATALOG_UPGRADES } from './catalog-upgrade';
import { SCHEMA_VERSION } from './types';

/** 形式 1 から schemaVersion - 1 までのうち、表にない番号 */
const missingUpgrades = (schemaVersion: number, table: Record<number, unknown>): number[] =>
  Array.from({ length: Math.max(0, schemaVersion - 1) }, (_, i) => i + 1).filter(
    (n) => typeof table[n] !== 'function',
  );

describe('シナリオ: 新しいコードは、古い形式の公開データも読める', () => {
  const NAME = 'シナリオ: 新しいコードは、古い形式の公開データも読める';

  it(`${NAME}（本物の変換の表に、形式 1 から今の形式の1つ前までの変換がそろっている）`, () => {
    expect(missingUpgrades(SCHEMA_VERSION, CATALOG_UPGRADES)).toEqual([]);
  });

  it(`${NAME}（足りない番号を見つける。今の形式が 3 で表に 1 だけなら、2 が足りない。今の形式が 1 なら範囲は空）`, () => {
    expect(missingUpgrades(3, { 1: () => ({}) })).toEqual([2]);
    expect(missingUpgrades(3, {})).toEqual([1, 2]);
    expect(missingUpgrades(3, { 1: () => ({}), 2: () => ({}) })).toEqual([]);
    expect(missingUpgrades(1, {})).toEqual([]);
  });
});
