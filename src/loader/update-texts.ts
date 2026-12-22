import { LOADER_TEXTS } from './texts';
import {
  stageLabel,
  type RollbackData,
  type UpdateApplyData,
  type UpdateCheckData,
} from './update';

const fill = (t: string, v: Record<string, string>) =>
  Object.entries(v).reduce((s, [k, x]) => s.split(`{${k}}`).join(x), t);

export function updateConfirmText(i: {
  version: string;
  currentVersion: string | null;
  notes: string;
  same: boolean;
}): string {
  if (i.same) return fill(LOADER_TEXTS.updateConfirmSame, { 新しいバージョン: i.version });
  const first =
    i.currentVersion === null
      ? fill(LOADER_TEXTS.updateConfirmUnreadable, { 新しいバージョン: i.version })
      : fill(LOADER_TEXTS.updateConfirmReadable, {
          新しいバージョン: i.version,
          今のバージョン: i.currentVersion,
        });
  const lines = [first, ''];
  if (i.notes !== '') lines.push('変更点', i.notes, '');
  lines.push(LOADER_TEXTS.updateConfirmQuestion);
  return lines.join('\n');
}

export function updateResultText(
  data: UpdateApplyData | Extract<UpdateCheckData, { result: 'failed' }>,
): string {
  if (data.result === 'failed') {
    if ('reason' in data && data.reason) {
      if (data.reason === 'fetch') return LOADER_TEXTS.updateFetchFailed;
      if (data.reason === 'shape') return LOADER_TEXTS.updateShapeFailed;
      return fill(LOADER_TEXTS.updateMissingTabs, {
        足りないタブ: (data.missing ?? []).join('、'),
      });
    }
    const d = data as Extract<UpdateApplyData, { result: 'failed' }>;
    const label = stageLabel(d.stoppedAt);
    return d.systemVersion === null
      ? fill(LOADER_TEXTS.updateStoppedUnreadable, { 工程の名前: label })
      : fill(LOADER_TEXTS.updateStopped, { 工程の名前: label, 今のバージョン: d.systemVersion });
  }
  if (data.result === 'mismatch') return LOADER_TEXTS.updateMismatch;
  let text: string;
  if (data.result === 'updated')
    text = fill(LOADER_TEXTS.updated, { 新しいバージョン: data.systemVersion });
  else if (data.republish === 'done')
    text = fill(LOADER_TEXTS.updateSameRepublished, { 新しいバージョン: data.systemVersion });
  else text = fill(LOADER_TEXTS.updateSameNotPublished, { 新しいバージョン: data.systemVersion });
  return data.republish === 'needsRepublish'
    ? `${text}\n${LOADER_TEXTS.needsRepublishAfterUpdate}`
    : text;
}

export const rollbackConfirmText = (i: {
  previousVersion: string;
  currentVersion: string | null;
}): string =>
  i.currentVersion === null
    ? fill(LOADER_TEXTS.rollbackConfirmUnreadable, { 前のバージョン: i.previousVersion })
    : fill(LOADER_TEXTS.rollbackConfirmReadable, {
        前のバージョン: i.previousVersion,
        今のバージョン: i.currentVersion,
      });

export function rollbackResultText(data: RollbackData): string {
  if (data.result === 'nothingToRollBack') return LOADER_TEXTS.nothingToRollBack;
  const text = fill(LOADER_TEXTS.rolledBack, { 前のバージョン: data.systemVersion });
  return data.republish === 'needsRepublish'
    ? `${text}\n${LOADER_TEXTS.needsRepublishAfterRollback}`
    : text;
}
