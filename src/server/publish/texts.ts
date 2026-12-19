// 「メニューを公開」でオーナーに出す文（docs/to-be/spec/validation.md §1.5）。コードの文言はこの1か所に置く。

export const PUBLISH_TEXTS = {
  /** ロックが取れなかったときのダイアログ */
  busy: 'ほかの操作の処理中のため、公開できませんでした。少し待ってから、もう一度公開してください。',
  /** 準備の後にシートが変わったときのダイアログ */
  changed: '公開の準備の後にシートが変わったため、公開できませんでした。もう一度公開してください。',
  /** 成功のトースト。受付中がオフのまま公開したときは、続けて「受付は停止中です。」を足す */
  published: (count: number, accepting: boolean): string =>
    accepting ? `${count}種類を公開しました` : `${count}種類を公開しました。受付は停止中です。`,
  /** 誤りのダイアログの見出し */
  invalidHeading: (count: number): string =>
    `公開できませんでした。誤りが${count}件あります。直してから、もう一度公開してください。`,
} as const;
