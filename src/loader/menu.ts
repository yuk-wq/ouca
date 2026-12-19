// onOpen とメニュー OUCA の操作（docs/to-be/spec/loader.md §7.6、§7.7）。getUi を呼ぶのはここだけ。
import { isOwnerAccount } from './auth';
import {
  fetchLatestBundle,
  inspectSlot,
  readCellPointer,
  writeActivePointer,
  writeSlot,
} from './bundle-store';
import { parsePointer, type ActivePointer } from './codec';
import {
  buildLinksHtml,
  classifySpreadsheet,
  decideActivePointer,
  parseExecUrl,
  setupPartialText,
} from './setup';
import { LOADER_TEXTS } from './texts';
import { isCodeUnreadable, recordFailure, stage } from './failure';
import {
  ACTIVE_BUNDLE_PROPERTY,
  SPREADSHEET_ID_PROPERTY,
  createRun,
  readPointer,
  readProps,
  type Props,
  type Run,
} from './runtime';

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

/** 更新と戻しの中身は T4-7（#32）が作る。それまでは例外として扱い、「操作を完了できなかった」になる。 */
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

/** 稼働バンドルの指定を決めて書き、スプレッドシートの ID を保存する（docs/to-be/spec/loader.md §14.4）。 */
function decideAndWritePointer(spreadsheet: Spreadsheet, props: Props): ActivePointer {
  const decision = decideActivePointer({
    property: parsePointer(props[ACTIVE_BUNDLE_PROPERTY]),
    cell: readCellPointer(spreadsheet),
    slots: { A: inspectSlot(spreadsheet, 'A'), B: inspectSlot(spreadsheet, 'B') },
  });
  let pointer = decision.pointer;
  if (pointer === null) {
    const id = writeSlot(spreadsheet, 'A', fetchLatestBundle());
    pointer = { slot: 'A', id, prev: null };
  }
  writeActivePointer(spreadsheet, props, pointer);
  const spreadsheetId = spreadsheet.getId();
  if (props[SPREADSHEET_ID_PROPERTY] !== spreadsheetId) {
    PropertiesService.getScriptProperties().setProperty(SPREADSHEET_ID_PROPERTY, spreadsheetId);
  }
  return pointer;
}

/** /exec の URL を貼る欄を出し、2つの URL を出す（§14.7）。 */
function askExecUrl(): void {
  const ui = SpreadsheetApp.getUi();
  const answer = ui.prompt(
    LOADER_TEXTS.setupPromptTitle,
    LOADER_TEXTS.setupPromptText,
    ui.ButtonSet.OK_CANCEL,
  );
  if (answer.getSelectedButton() !== ui.Button.OK) return;
  const url = parseExecUrl(answer.getResponseText());
  if (url.kind === 'empty') ui.alert(LOADER_TEXTS.setupNoDeploy);
  else if (url.kind === 'invalid') ui.alert(LOADER_TEXTS.setupBadUrl);
  else {
    ui.showModalDialog(
      HtmlService.createHtmlOutput(buildLinksHtml(url.url)),
      LOADER_TEXTS.setupLinksTitle,
    );
  }
}

export function menuSetup_(): void {
  menuAction('menuSetup_', (spreadsheet) => {
    const props = readProps();
    const shape = stage('loader.setup', () =>
      classifySpreadsheet(spreadsheet.getSheets().map((sheet) => sheet.getName())),
    );
    if (shape.shape === 'partial') {
      showAlert(setupPartialText(shape.missing));
      return;
    }
    const pointer = stage('loader.setup', () => decideAndWritePointer(spreadsheet, props));
    const run = createRun(props, spreadsheet, pointer);
    const setup = run.method('setup');
    const ctx = run.ctx();
    stage('module.setup', () => setup(ctx));
    stage('loader.setup', askExecUrl);
  });
}
