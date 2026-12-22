// システムを更新と前のバージョンに戻すの、GAS を呼ばない判断（docs/to-be/spec/loader.md §15.2〜§15.4、§15.7、§14.4）。
import { compareSystemVersions } from '../shared/version-compare';
import { SETUP_CHECK_TABS } from './setup-tabs';
import { validateBundle, type Bundle, type ActivePointer, type Slot } from './codec';
import type { LoaderOpMap, UpdateFailReason, UpdateStage } from '../shared/admin-api';
import type { SlotInfo } from './setup';

/** 止まった工程の名前。工程の順（docs/to-be/spec/loader.md §15.2）。 */
export const UPDATE_STAGES: readonly UpdateStage[] = [
  'fetch',
  'save',
  'switch',
  'align',
  'republish',
];
export type { UpdateStage, UpdateFailReason };
export type UpdateCheckData = LoaderOpMap['checkSystemUpdate']['data'];
export type UpdateApplyData = LoaderOpMap['applySystemUpdate']['data'];
export type RollbackData = LoaderOpMap['rollbackSystem']['data'];

const LABELS: Record<UpdateStage, string> = {
  fetch: '最新のシステムの取得',
  save: '新しいシステムの保存',
  switch: '新しいシステムへの切り替え',
  align: '列と行の追加',
  republish: 'メニューの公開のやり直し',
};
export const stageLabel = (stage: UpdateStage): string => LABELS[stage];

export function checkReleaseShape(value: unknown): Bundle | null {
  const bundle = validateBundle(value);
  if (!bundle || bundle.schemaVersion !== 1) return null;
  if (!bundle.files.some((f) => f.name === 'index')) return null;
  return bundle;
}

export function findMissingTabs(tabNames: readonly string[]): string[] {
  return SETUP_CHECK_TABS.filter((name) => !tabNames.includes(name));
}

export const isReadable = (pointer: ActivePointer, info: SlotInfo): boolean =>
  info !== null && info.id === pointer.id;

export const isSameVersion = (fetched: string, current: string | null): boolean =>
  current !== null && compareSystemVersions(fetched, current) === 0;

export type WritePlan = { slot: Slot; prev: ActivePointer['prev'] };
export function decideWritePlan(pointer: ActivePointer, readable: boolean): WritePlan {
  if (!readable) return { slot: pointer.slot, prev: pointer.prev };
  return { slot: pointer.slot === 'A' ? 'B' : 'A', prev: { slot: pointer.slot, id: pointer.id } };
}

export function decideRollback(pointer: ActivePointer, prevInfo: SlotInfo): ActivePointer | null {
  if (pointer.prev === null || prevInfo === null || prevInfo.id !== pointer.prev.id) return null;
  return { slot: pointer.prev.slot, id: pointer.prev.id, prev: null };
}

export function formatUpdatedAt(now: Date): string {
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return `${jst.toISOString().slice(0, 19)}+09:00`;
}
