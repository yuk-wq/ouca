// onOpen とメニュー OUCA の操作（docs/to-be/spec/loader.md §7.6、§7.7）。getUi を呼ぶのはここだけ。
import { isOwnerAccount } from './auth';
import { LOADER_TEXTS } from './texts';
import { isCodeUnreadable, recordFailure, stage } from './failure';
import { createRun, readPointer, readProps, type Run } from './runtime';

function showAlert(text: string): void {
  try {
    SpreadsheetApp.getUi().alert(text);
  } catch {
    // 画面に触れられないときは、何もしない
  }
}

export function onOpen(e?: unknown): void {
  try {
    const source = (e as { source?: { getId?: unknown } } | null | undefined)?.source;
    if (!source || typeof source.getId !== 'function') return;
    const active = SpreadsheetApp.getActive();
    if (source.getId() !== active.getId()) return;
    let setUp = true;
    try {
      setUp = readPointer(readProps()) !== null;
    } catch {
      setUp = true; // 押されたときに状態を確認し直す
    }
    const menu = SpreadsheetApp.getUi().createMenu('OUCA');
    if (setUp) {
      menu
        .addItem('メニューを公開', 'menuPublish_')
        .addItem('システムを更新', 'menuUpdate_')
        .addItem('前のバージョンに戻す', 'menuRollback_')
        .addItem('調査用に書き出す', 'menuExport_')
        .addSeparator();
    }
    menu.addItem('初期設定', 'menuSetup_').addToUi();
  } catch {
    // 何もしない
  }
}

type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;

/** 所有アカウント認証の後に body を呼ぶ。失敗は console.error に1行書き、ダイアログにする。 */
function menuAction(entry: string, body: (spreadsheet: Spreadsheet) => void): void {
  try {
    const spreadsheet = stage('open', () => SpreadsheetApp.getActive());
    if (!stage('auth', () => isOwnerAccount(spreadsheet))) {
      showAlert(LOADER_TEXTS.menuNotOwner);
      return;
    }
    body(spreadsheet);
  } catch (error) {
    recordFailure(entry, error);
    showAlert(isCodeUnreadable(error) ? LOADER_TEXTS.menuCodeUnreadable : LOADER_TEXTS.menuFailed);
  }
}

/** 初期設定が済んでいなければダイアログを出し、済んでいれば action を呼ぶ。 */
function whenSetUp(action: (run: Run) => void): (spreadsheet: Spreadsheet) => void {
  return (spreadsheet) => {
    const props = readProps();
    const pointer = readPointer(props);
    if (pointer === null) showAlert(LOADER_TEXTS.menuNotSetUp);
    else action(createRun(props, spreadsheet, pointer));
  };
}

function callMenu(action: 'publish' | 'export'): (run: Run) => void {
  return (run) => {
    const menu = run.method('menu');
    const ctx = run.ctx();
    stage('module.menu', () => menu(ctx, action));
  };
}

/** 更新、戻し、初期設定の中身は T4-1（#26）と T4-7（#32）が作る。それまでは例外として扱い、「操作を完了できなかった」になる。 */
const notAvailableYet = (name: string) => (): void =>
  stage(`loader.${name}`, () => {
    throw new Error(`${name} is not available yet`);
  });

export function menuPublish_(): void {
  menuAction('menuPublish_', whenSetUp(callMenu('publish')));
}

export function menuUpdate_(): void {
  menuAction('menuUpdate_', whenSetUp(notAvailableYet('update')));
}

export function menuRollback_(): void {
  menuAction('menuRollback_', whenSetUp(notAvailableYet('rollback')));
}

export function menuExport_(): void {
  menuAction('menuExport_', whenSetUp(callMenu('export')));
}

export function menuSetup_(): void {
  menuAction('menuSetup_', notAvailableYet('setup'));
}
