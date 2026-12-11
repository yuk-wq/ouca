// onOpen とメニュー OUCA の操作（docs/to-be/spec/loader.md §7.6、§7.7）。getUi を呼ぶのはここだけ。
import { isOwnerAccount } from './auth';
import { LOADER_TEXTS } from './texts';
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

/** 所有アカウント認証、初期設定の確認の後に action を呼ぶ。失敗はダイアログにする。 */
function menuAction(requiresSetUp: boolean, action: (run: Run) => void): void {
  let spreadsheet: GoogleAppsScript.Spreadsheet.Spreadsheet | null = null;
  let owner = false;
  try {
    spreadsheet = SpreadsheetApp.getActive();
    owner = isOwnerAccount(spreadsheet);
  } catch {
    owner = false;
  }
  if (!owner || spreadsheet === null) {
    showAlert(LOADER_TEXTS.menuNotOwner);
    return;
  }
  try {
    if (!requiresSetUp) {
      throw new Error('setup is not available yet'); // 初期設定は T4-1（#26）が作る
    }
    const props = readProps();
    const pointer = readPointer(props);
    if (pointer === null) {
      showAlert(LOADER_TEXTS.menuNotSetUp);
      return;
    }
    action(createRun(props, spreadsheet, pointer));
  } catch {
    showAlert(LOADER_TEXTS.menuFailed);
  }
}

function callMenu(action: 'publish' | 'export'): (run: Run) => void {
  return (run) => {
    const module = run.module();
    if (typeof module.menu !== 'function') throw new Error('menu is missing');
    module.menu(run.ctx(), action);
  };
}

/** 更新と戻しの中身は T4-7（#32）が作る。それまでは例外として扱い、「操作を完了できなかった」になる。 */
const notAvailableYet = (): void => {
  throw new Error('not available yet');
};

export function menuPublish_(): void {
  menuAction(true, callMenu('publish'));
}

export function menuUpdate_(): void {
  menuAction(true, notAvailableYet);
}

export function menuRollback_(): void {
  menuAction(true, notAvailableYet);
}

export function menuExport_(): void {
  menuAction(true, callMenu('export'));
}

export function menuSetup_(): void {
  menuAction(false, notAvailableYet);
}
