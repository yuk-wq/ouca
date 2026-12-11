// 時間主導のトリガーの入口関数（docs/to-be/spec/loader.md §7.8）。例外を投げない（投げると失敗のまとめのメールが届く）。
import { describeError } from './codec';
import { isOwnerAccount } from './auth';
import { createRun, readPointer, readProps } from './runtime';
import { isRecord } from './responses';

const log = (reason: string): void => console.error(`onTimer_: ${reason}`);

export function onTimer_(e?: unknown): void {
  try {
    if (!isRecord(e) || typeof e.triggerUid !== 'string') return log('bad event');
    const uid = e.triggerUid;
    if (!ScriptApp.getProjectTriggers().some((t) => t.getUniqueId() === uid)) {
      return log('unknown trigger');
    }
    const spreadsheet = SpreadsheetApp.getActive();
    if (!isOwnerAccount(spreadsheet)) return log('not owner');
    const props = readProps();
    const pointer = readPointer(props);
    if (pointer === null) return log('not set up');
    const run = createRun(props, spreadsheet, pointer);
    const module = run.module();
    if (typeof module.timer !== 'function') return log('failed: timer is missing');
    module.timer(run.ctx(), e);
  } catch (error) {
    try {
      log(`failed: ${describeError(error)}`);
    } catch {
      // 何もしない
    }
  }
}
