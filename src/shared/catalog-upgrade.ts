// 公開データ（Catalog）の古い形式を、今の形式にする（docs/to-be/spec/loader.md §15.5、§15.6）。純粋関数。
import { SCHEMA_VERSION } from './types';

/** 形式 n から n+1 への変換の関数。n を鍵にした表（`CATALOG_UPGRADES`）に持つ。今は空（§15.6）。 */
export type CatalogUpgrade = (catalog: Record<string, unknown>) => Record<string, unknown>;
export const CATALOG_UPGRADES: Record<number, CatalogUpgrade> = {};

export type UpgradeResult =
  /** 今の形式のまま。変換していない */
  | { type: 'current'; catalog: Record<string, unknown> }
  /** 古い形式を、今の形式まで変換した */
  | { type: 'upgraded'; catalog: Record<string, unknown> }
  /** schemaVersion が今より新しい、整数でない、途中の変換がない、変換が例外になる、オブジェクトでない、のどれか */
  | { type: 'unsupported' };

/** JSON として読んだ公開データを、今の形式にする。変換の関数には、写しを渡す（受け取った値は書き換えない）。 */
export function upgradeCatalog(value: unknown): UpgradeResult {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { type: 'unsupported' };
  }
  const catalog = value as Record<string, unknown>;
  const version = catalog.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version > SCHEMA_VERSION) {
    return { type: 'unsupported' };
  }
  if (version === SCHEMA_VERSION) return { type: 'current', catalog };
  let current = catalog;
  try {
    for (let n = version; n < SCHEMA_VERSION; n++) {
      const step = CATALOG_UPGRADES[n];
      if (step === undefined) return { type: 'unsupported' };
      const copy = JSON.parse(JSON.stringify(current)) as Record<string, unknown>;
      current = { ...step(copy), schemaVersion: n + 1 };
    }
  } catch {
    return { type: 'unsupported' };
  }
  return { type: 'upgraded', catalog: current };
}
