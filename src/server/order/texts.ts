// 注文のお客さんに出す文（docs/to-be/spec/validation.md §4.5）。検証の文言は src/shared/order-validation.ts。
export const ORDER_TEXTS = {
  busy: 'ただいま注文が混み合っています。少し待ってから、もう一度注文してください。',
  changed: 'メニューが更新されました。内容を確認して、もう一度注文してください。',
  outdated: '画面が古くなっています。ページを開き直してから、もう一度注文してください。',
} as const;
