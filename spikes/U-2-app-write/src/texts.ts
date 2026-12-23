// U-2 のメニューとトーストの文。README.md の手順の文言と同じにする（test/build.test.ts が確認する）。
export const MENU_NAME = 'U-2 確認';

export const MENU_ITEMS = [
  { label: '1. まとめて確認', fn: 'u2CheckAll_' },
  { label: '2. 桁区切りの確認と受付停止の公開', fn: 'u2PublishClosed_' },
  { label: '3. 受付を再開して公開', fn: 'u2PublishFresh_' },
  { label: '4. 注文の記録の確認', fn: 'u2CheckOrders_' },
  { label: '5. 公開の履歴を大きくする', fn: 'u2GrowHistory_' },
  { label: '6. 片付け', fn: 'u2CleanUp_' },
] as const;

export const TOASTS = {
  prepared: '準備ができました',
  checkFinished: 'まとめて確認が終わりました',
  pressAgain: 'もう一度「1. まとめて確認」を押してください',
  ordersChecked: '注文の記録を確認しました',
  historyGrown: '公開の履歴を50行にしました',
  cleanedUp: '片付けました',
} as const;
