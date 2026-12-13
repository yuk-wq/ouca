// 時間主導のトリガーの入口関数（docs/to-be/spec/loader.md §7.8）。例外を投げない（投げると失敗のまとめのメールが届く）。
import { isOwnerAccount } from './auth';
import { logStop, recordFailure, stage } from './failure';
import { createRun, readPointer, readProps } from './runtime';
import { isRecord } from './responses';

export function onTimer_(e?: unknown): void {
  try {
    if (!isRecord(e) || typeof e.triggerUid !== 'string') return logStop('onTimer_', 'bad event');
    const uid = e.triggerUid;
    const known = stage('auth', () =>
      ScriptApp.getProjectTriggers().some((t) => t.getUniqueId() === uid),
    );
    if (!known) return logStop('onTimer_', 'unknown trigger');
    const spreadsheet = stage('open', () => SpreadsheetApp.getActive());
    if (!stage('auth', () => isOwnerAccount(spreadsheet))) return logStop('onTimer_', 'not owner');
    const props = readProps();
    const pointer = readPointer(props);
    if (pointer === null) return logStop('onTimer_', 'not set up');
    const run = createRun(props, spreadsheet, pointer);
    const timer = run.method('timer');
    const ctx = run.ctx();
    stage('module.timer', () => timer(ctx, e));
  } catch (error) {
    recordFailure('onTimer_', error);
  }
}
