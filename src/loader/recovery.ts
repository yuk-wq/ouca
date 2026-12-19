// ローダーの中の復旧用のページ（docs/to-be/spec/loader.md §7.1）。スプレッドシートもモジュールも使わない。
// 中身の HTML と文言は T4-9（#61）が作る。今は見出しだけ。
export function recoveryPage(): GoogleAppsScript.HTML.HtmlOutput {
  return HtmlService.createHtmlOutput(
    '<!DOCTYPE html><html><head><base target="_top"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><h1>復旧用のページ</h1></body></html>',
  )
    .setTitle('OUCA')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}
