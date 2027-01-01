// システムを更新と前のバージョンに戻す（docs/to-be/spec/loader.md §15.3、§15.7）。GAS を呼ぶ部分。判断は update.ts、文は update-texts.ts。
import { withLock } from '../shared/lock';
import { NEEDS_REPUBLISH_PROPERTY } from '../shared/needs-republish';
import { RELEASE_BUNDLE_URL, inspectSlot, writeActivePointer, writeSlot } from './bundle-store';
import { encodePointer, type ActivePointer, type Bundle } from './codec';
import type { AlignOutcome, RepublishOutcome } from './contract';
import { recordFailure, stage } from './failure';
import {
  ACTIVE_BUNDLE_PROPERTY,
  LAST_UPDATED_AT_PROPERTY,
  STOPPED_AT_PROPERTY,
  createRun,
  readPointer,
  readProps,
  type Run,
} from './runtime';
import {
  checkReleaseShape,
  decideRollback,
  decideWritePlan,
  findMissingTabs,
  formatUpdatedAt,
  isReadable,
  isSameVersion,
  type RollbackData,
  type UpdateApplyData,
  type UpdateCheckData,
  type UpdateFailReason,
  type UpdateStage,
} from './update';

type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;

/** ロックが取れない、または初期設定が済んでいない。呼び出し側が BUSY、NOT_SET_UP の拒否にする。 */
export type Rejection = { rejection: 'BUSY' | 'NOT_SET_UP' };

const LOCK_WAIT_MS = 10000;

type Fetched =
  { ok: true; bundle: Bundle } | { ok: false; reason: UpdateFailReason; missing?: string[] };

/** §15.3 の取得と確認（工程 fetch）。どれかで止まったら何も保存しない。 */
export function fetchAndCheck(spreadsheet: Spreadsheet): Fetched {
  let text: string;
  try {
    // 1: 固定の URL だけを取る。通信の失敗、応答の番号が 200 でないときは fetch
    const response = UrlFetchApp.fetch(RELEASE_BUNDLE_URL, { muteHttpExceptions: true });
    if (response.getResponseCode() !== 200) return { ok: false, reason: 'fetch' };
    text = response.getContentText();
  } catch {
    return { ok: false, reason: 'fetch' };
  }
  // 2: JSON として読めない、形が合わない、schemaVersion、index がないときは shape
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'shape' };
  }
  const bundle = checkReleaseShape(value);
  if (!bundle) return { ok: false, reason: 'shape' };
  // 3: 判定に含むタブが1つでもなければ missingTabs
  const missing = findMissingTabs(spreadsheet.getSheets().map((sheet) => sheet.getName()));
  if (missing.length > 0) return { ok: false, reason: 'missingTabs', missing };
  return { ok: true, bundle };
}

/** 今の保存場所が読めれば、そのバージョン。読めなければ null（§15.4。run.active() に頼らない。見出しを読む処理の例外も読めない扱い）。 */
export function currentVersion(spreadsheet: Spreadsheet, pointer: ActivePointer): string | null {
  try {
    const info = inspectSlot(spreadsheet, pointer.slot);
    return info !== null && isReadable(pointer, info) ? info.version : null;
  } catch {
    return null;
  }
}

/** checkSystemUpdate（§15.3）。ロックを取らず、何も書かない。 */
export function checkSystemUpdate(run: Run): UpdateCheckData {
  const fetched = fetchAndCheck(run.spreadsheet);
  if (!fetched.ok) {
    return {
      result: 'failed',
      reason: fetched.reason,
      ...(fetched.missing ? { missing: fetched.missing } : {}),
    };
  }
  const current = currentVersion(run.spreadsheet, run.pointer);
  if (isSameVersion(fetched.bundle.version, current)) {
    return { result: 'same', version: fetched.bundle.version };
  }
  return {
    result: 'available',
    currentVersion: current,
    version: fetched.bundle.version,
    notes: fetched.bundle.notes,
  };
}

/** 止まった工程を書く。書く処理が例外でも、元の結果をそのまま返す（§15.2）。 */
function setStopped(name: UpdateStage): void {
  try {
    PropertiesService.getScriptProperties().setProperty(STOPPED_AT_PROPERTY, name);
  } catch {
    // 書けなくても続ける
  }
}

/** 戻した先の republish が失敗した記録（§15.5）。書く処理が例外でも、戻した結果をそのまま返す。 */
function markNeedsRepublish(): void {
  try {
    PropertiesService.getScriptProperties().setProperty(
      NEEDS_REPUBLISH_PROPERTY,
      formatUpdatedAt(new Date()),
    );
  } catch {
    // 書けなくても続ける
  }
}

/** 戻し終えたら、止まった工程を消す（§15.7）。消せなくても、戻した結果をそのまま返す。 */
function clearStopped(): void {
  try {
    PropertiesService.getScriptProperties().deleteProperty(STOPPED_AT_PROPERTY);
  } catch {
    // 消せなくても続ける
  }
}

const isAlign = (value: unknown): value is AlignOutcome => {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as { type?: unknown; missing?: unknown };
  return v.type === 'done' || (v.type === 'stopped' && Array.isArray(v.missing));
};
const isRepublish = (value: unknown): value is RepublishOutcome =>
  value === 'done' || value === 'notPublished' || value === 'needsRepublish';

/** 新しい指定で稼働中のバンドルを決め、モジュールの align か republish を呼ぶ（§15.5）。止まった所は module.eval、module.<欄>。 */
function callModule<T>(
  spreadsheet: Spreadsheet,
  pointer: ActivePointer,
  field: 'align' | 'republish',
  valid: (value: unknown) => value is T,
): T {
  const run = createRun(readProps(), spreadsheet, pointer);
  const method = run.method(field);
  const ctx = run.ctx();
  return stage(`module.${field}`, () => {
    const value = method(ctx);
    if (!valid(value)) throw new TypeError('bad module result');
    return value;
  });
}

/**
 * applySystemUpdate（§15.3 の 2 以降）。menuBundle があるときはメニューの確認の後の実行で、取り直さず、更新の照合もしない（§15.7）。
 * 入口の名前 entry は console.error の行に使う。
 */
export function applySystemUpdate(
  spreadsheet: Spreadsheet,
  options: {
    entry: 'adminCall' | 'menuUpdate_';
    expectedVersion: string | null;
    menuBundle: Bundle | null;
  },
): UpdateApplyData | Rejection {
  const { entry, expectedVersion, menuBundle } = options;
  const where = entry === 'menuUpdate_' ? 'loader.update' : 'loader.applySystemUpdate';
  // 2: ロックの中で fetch から republish まで行う
  const locked = withLock(
    LockService.getScriptLock(),
    LOCK_WAIT_MS,
    (): UpdateApplyData | Rejection => {
      let current: UpdateStage = 'fetch';
      try {
        // 3: スクリプトのプロパティを読み直す。指定がなければ NOT_SET_UP
        let pointer = readPointer(readProps());
        if (pointer === null) return { rejection: 'NOT_SET_UP' };
        let bundle: Bundle;
        if (menuBundle !== null) {
          bundle = menuBundle;
        } else {
          // 4: 工程 fetch
          const fetched = stage(where, () => fetchAndCheck(spreadsheet));
          if (!fetched.ok) {
            setStopped('fetch');
            return {
              result: 'failed',
              stoppedAt: 'fetch',
              systemVersion: currentVersion(spreadsheet, pointer),
              reason: fetched.reason,
              ...(fetched.missing ? { missing: fetched.missing } : {}),
            };
          }
          // 5: 更新の照合。違えば何も変えずに mismatch（止まった場所も変えない）
          if (fetched.bundle.version !== expectedVersion) {
            return { result: 'mismatch', version: fetched.bundle.version };
          }
          bundle = fetched.bundle;
        }
        // 6: 今の保存場所を調べ、同じバージョンかを判断する
        const previous = currentVersion(spreadsheet, pointer);
        const same = isSameVersion(bundle.version, previous);
        if (!same) {
          // 7: 工程 save。書く先を決め、書いて読み直す
          current = 'save';
          const plan = decideWritePlan(pointer, previous !== null);
          const id = stage(where, () => writeSlot(spreadsheet, plan.slot, bundle));
          const next: ActivePointer = { slot: plan.slot, id, prev: plan.prev };
          // 8: 工程 switch。プロパティの指定、最後に更新した日時、C1 の順
          current = 'switch';
          stage(where, () => {
            const properties = PropertiesService.getScriptProperties();
            properties.setProperty(ACTIVE_BUNDLE_PROPERTY, encodePointer(next));
            properties.setProperty(LAST_UPDATED_AT_PROPERTY, formatUpdatedAt(new Date()));
            writeActivePointer(spreadsheet, readProps(), next);
          });
          pointer = next;
        } else {
          // 13: 保存と切り替えを飛ばす。C1 がプロパティと違えば、プロパティに従って C1 を直す
          current = 'switch';
          const kept = pointer;
          stage(where, () => writeActivePointer(spreadsheet, readProps(), kept));
        }
        // 10: 工程 align。新しい指定で決め直したモジュールを呼ぶ
        current = 'align';
        const align = callModule(spreadsheet, pointer, 'align', isAlign);
        if (align.type === 'stopped') {
          setStopped('align');
          return {
            result: 'failed',
            stoppedAt: 'align',
            systemVersion: bundle.version,
            reason: 'missingTabs',
            missing: align.missing,
          };
        }
        // 11: 工程 republish
        current = 'republish';
        const republish = callModule(spreadsheet, pointer, 'republish', isRepublish);
        // 12: 最後まで進んだので、止まった場所を消す
        PropertiesService.getScriptProperties().deleteProperty(STOPPED_AT_PROPERTY);
        return same
          ? { result: 'same', systemVersion: previous ?? bundle.version, republish }
          : {
              result: 'updated',
              systemVersion: bundle.version,
              previousVersion: previous,
              republish,
            };
      } catch (error) {
        // 14: 例外の文は返さず、console.error に1行。止まった工程を書いて failed
        recordFailure(entry, error);
        setStopped(current);
        let systemVersion: string | null = null;
        try {
          const pointer = readPointer(readProps());
          if (pointer !== null) systemVersion = currentVersion(spreadsheet, pointer);
        } catch {
          systemVersion = null;
        }
        return { result: 'failed', stoppedAt: current, systemVersion };
      } finally {
        // 15: ロックを外す前に、書いた内容を確定させる（§9）
        SpreadsheetApp.flush();
      }
    },
  );
  return locked.ok ? locked.value : { rejection: 'BUSY' };
}

/** 指定の prev の保存場所の見出しから読んだ id と version。読めない、見出しを読む処理が例外のときは null（§15.7 の戻せる条件）。 */
export function prevInfo(spreadsheet: Spreadsheet, pointer: ActivePointer) {
  if (pointer.prev === null) return null;
  try {
    return inspectSlot(spreadsheet, pointer.prev.slot);
  } catch {
    return null;
  }
}

/** rollbackSystem（§15.7 の戻す処理）。GitHub にはつながない。 */
export function rollbackSystem(
  spreadsheet: Spreadsheet,
  entry: 'adminCall' | 'menuRollback_',
): RollbackData | Rejection {
  const where = entry === 'menuRollback_' ? 'loader.rollback' : 'loader.rollbackSystem';
  const locked = withLock(
    LockService.getScriptLock(),
    LOCK_WAIT_MS,
    (): RollbackData | Rejection => {
      try {
        // 1: ロックの中で指定を読み直す
        const pointer = readPointer(readProps());
        if (pointer === null) return { rejection: 'NOT_SET_UP' };
        // 2: 戻せる条件
        const info = prevInfo(spreadsheet, pointer);
        const next = decideRollback(pointer, info);
        if (next === null || info === null) return { result: 'nothingToRollBack' };
        // 3: 指定を書く（プロパティ、C1 の順）。最後に更新した日時は変えない
        PropertiesService.getScriptProperties().setProperty(
          ACTIVE_BUNDLE_PROPERTY,
          encodePointer(next),
        );
        // プロパティを書けた時点で戻しは確定する。C1 が書けなくても、1行を記録して続ける（次の「システムを更新」が直す）
        try {
          stage(where, () => writeActivePointer(spreadsheet, readProps(), next));
        } catch (error) {
          recordFailure(entry, error);
        }
        // 4: 戻した先の republish。例外、欄がない、返り値が違うときは、戻したことを取り消さず、記録して needsRepublish
        let republish: RepublishOutcome;
        try {
          republish = callModule(spreadsheet, next, 'republish', isRepublish);
        } catch {
          markNeedsRepublish();
          republish = 'needsRepublish';
        }
        // 5: 止まった更新は戻しで取り消されるので、止まった工程を消す
        clearStopped();
        // 6
        return { result: 'rolledBack', systemVersion: info.version, republish };
      } finally {
        // 7: ロックを外す前に確定させる（§9）
        SpreadsheetApp.flush();
      }
    },
  );
  return locked.ok ? locked.value : { rejection: 'BUSY' };
}
