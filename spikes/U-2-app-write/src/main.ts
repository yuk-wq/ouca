// U-2 の確認のコード（DESIGN.md）。一番外側の名前は、build.mjs が作る関数だけで、ここの export はその中身。
// u2Prepare は、デプロイした Web アプリの画面からも呼べる名前なので、シートを変える関数は、最初に所有アカウント認証を通す。
import { isOwnerAccount } from '../../../src/loader/auth';
import { checkAll } from './check-all';
import { checkOrders, cleanUp, growHistory, prepare, publishClosed, publishFresh } from './manage';
import { MENU_ITEMS, MENU_NAME } from './texts';

function ownerOnly(action: () => void): () => void {
  return () => {
    let owner = false;
    try {
      owner = isOwnerAccount(SpreadsheetApp.getActive());
    } catch {
      // 確認できないときは、何もしない
    }
    if (owner) action();
  };
}

export const u2Prepare = ownerOnly(prepare);

// メニューを出すだけなので、認証を通さない（トリガーの中で Session からアカウントを取れるかは未確認）
export const u2OnOpen_ = (): void => {
  const menu = SpreadsheetApp.getUi().createMenu(MENU_NAME);
  for (const item of MENU_ITEMS) menu.addItem(item.label, item.fn);
  menu.addToUi();
};

export const u2CheckAll_ = ownerOnly(checkAll);
export const u2PublishClosed_ = ownerOnly(publishClosed);
export const u2PublishFresh_ = ownerOnly(publishFresh);
export const u2CheckOrders_ = ownerOnly(checkOrders);
export const u2GrowHistory_ = ownerOnly(growHistory);
export const u2CleanUp_ = ownerOnly(cleanUp);
