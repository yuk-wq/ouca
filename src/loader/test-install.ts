// テスト用スクリプトにだけ送る道具（docs/to-be/spec/loader.md §14.8）。手元のバンドルを `_コード` に入れて切り替える。
// ローダーの入口（main.ts）からは取り込まない。scripts/build-test-bundle.mjs が別の IIFE にまとめる。
import { isOwnerAccount } from './auth';
import { inspectSlot, writeActivePointer, writeSlot } from './bundle-store';
import { parsePointer, validateBundle, type ActivePointer } from './codec';
import { ACTIVE_BUNDLE_PROPERTY } from './runtime';

export function installTestBundle(bundleJson: string): void {
  const spreadsheet = SpreadsheetApp.getActive();
  if (!spreadsheet || !isOwnerAccount(spreadsheet)) return;
  const bundle = validateBundle(JSON.parse(bundleJson));
  if (!bundle) throw new Error('the bundle has a wrong shape');
  const props = PropertiesService.getScriptProperties().getProperties();
  const current = parsePointer(props[ACTIVE_BUNDLE_PROPERTY]);
  const prev: ActivePointer['prev'] =
    current && inspectSlot(spreadsheet, current.slot)?.id === current.id
      ? { slot: current.slot, id: current.id }
      : null;
  const slot = prev ? (prev.slot === 'A' ? 'B' : 'A') : 'A';
  const id = writeSlot(spreadsheet, slot, bundle);
  writeActivePointer(spreadsheet, props, { slot, id, prev });
  console.log(`installTestBundle: slot=${slot} version=${bundle.version}`);
}
