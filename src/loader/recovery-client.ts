// 復旧用のページのブラウザ側の起動処理（docs/to-be/spec/loader.md §16）。
// URL の引数は読まず、開いたときに getSystemVersion だけを呼ぶ。
import {
  mountRecoveryView,
  type AdminCaller,
  type RecoveryButtonEl,
  type RecoveryElements,
  type RecoveryTextEl,
} from './recovery-view';

type DomLike = {
  getElementById(id: string): unknown;
};

type GasRunChain = {
  withSuccessHandler(fn: (raw: string) => void): GasRunChain;
  withFailureHandler(fn: () => void): GasRunChain;
  adminCall(json: string): void;
};

type GlobalLike = {
  document?: DomLike;
  google?: { script?: { run?: GasRunChain } };
};

const g = globalThis as unknown as GlobalLike;

function textEl(doc: DomLike, id: string): RecoveryTextEl {
  return doc.getElementById(id) as RecoveryTextEl;
}

function buttonEl(doc: DomLike, id: string): RecoveryButtonEl {
  return doc.getElementById(id) as RecoveryButtonEl;
}

function start(): void {
  const doc = g.document;
  const run = g.google?.script?.run;
  if (!doc || !run) return;

  const els: RecoveryElements = {
    heading: textEl(doc, 'heading'),
    guides: [textEl(doc, 'guide-1'), textEl(doc, 'guide-2'), textEl(doc, 'guide-3')],
    statusBox: textEl(doc, 'status-box'),
    version: textEl(doc, 'version'),
    slot: textEl(doc, 'slot'),
    stopped: textEl(doc, 'stopped'),
    lastUpdated: textEl(doc, 'last-updated'),
    message: textEl(doc, 'message'),
    notice: textEl(doc, 'notice'),
    confirmBox: textEl(doc, 'confirm-box'),
    confirmText: textEl(doc, 'confirm-text'),
    updateBtn: buttonEl(doc, 'update-btn'),
    rollbackBtn: buttonEl(doc, 'rollback-btn'),
    confirmBtn: buttonEl(doc, 'confirm-btn'),
    cancelBtn: buttonEl(doc, 'cancel-btn'),
    recheckBtn: buttonEl(doc, 'recheck-btn'),
  };

  const callAdmin: AdminCaller = (json, onSuccess, onFailure) => {
    run.withSuccessHandler(onSuccess).withFailureHandler(onFailure).adminCall(json);
  };

  mountRecoveryView(els, callAdmin);
}

start();
