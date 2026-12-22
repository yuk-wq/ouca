// ローダーの中の復旧用のページ（docs/to-be/spec/loader.md §7.1、§16）。スプレッドシートもモジュールも使わない。
// HTML と CSS には @（@media など）と meta viewport を書かない（viewport は addMetaTag で付ける）。
import { RECOVERY_TEXTS } from './texts';

declare const __RECOVERY_SCRIPT__: string | undefined;

const RECOVERY_STYLE = [
  'body{font-family:sans-serif;margin:0;padding:16px;line-height:1.6;color:#222;background:#fafafa;}',
  'main{max-width:480px;margin:0 auto;}',
  'h1{font-size:20px;margin:0 0 12px;}',
  'p,li{margin:8px 0;}',
  '.box{background:#fff;border:1px solid #d9d9d9;border-radius:8px;padding:12px;margin:12px 0;}',
  '.pre{white-space:pre-wrap;}',
  '.actions{display:flex;flex-direction:column;gap:10px;margin:16px 0;}',
  'button{min-height:44px;padding:10px 16px;font-size:16px;border-radius:8px;border:1px solid #888;background:#fff;color:#222;}',
  'button.primary{background:#222;color:#fff;border-color:#222;}',
  'button:disabled{opacity:0.5;}',
  '[hidden]{display:none;}',
].join('');

function buildRecoveryHtml(): string {
  const script = typeof __RECOVERY_SCRIPT__ === 'string' ? __RECOVERY_SCRIPT__ : '';
  return [
    '<!DOCTYPE html>',
    '<html lang="ja">',
    '<head><base target="_top"><meta charset="utf-8">',
    `<style>${RECOVERY_STYLE}</style>`,
    '</head>',
    '<body><main>',
    '<h1>復旧用のページ</h1>',
    '<p id="heading" hidden></p>',
    '<ul>',
    '<li id="guide-1" hidden></li>',
    '<li id="guide-2" hidden></li>',
    '<li id="guide-3" hidden></li>',
    '</ul>',
    '<section id="status-box" class="box" hidden>',
    '<p id="version" hidden></p>',
    '<p id="slot" hidden></p>',
    '<p id="stopped" hidden></p>',
    '<p id="last-updated" hidden></p>',
    '</section>',
    '<p id="notice" class="box" hidden></p>',
    '<p id="message" class="box pre" hidden></p>',
    '<section id="confirm-box" class="box" hidden>',
    '<p id="confirm-text" class="pre"></p>',
    '<div class="actions">',
    '<button id="confirm-btn" class="primary" type="button" hidden></button>',
    `<button id="cancel-btn" type="button" hidden>${RECOVERY_TEXTS.recoveryButtonCancel}</button>`,
    '</div>',
    '</section>',
    '<div class="actions">',
    `<button id="update-btn" class="primary" type="button" hidden>${RECOVERY_TEXTS.recoveryButtonUpdate}</button>`,
    `<button id="rollback-btn" type="button" hidden>${RECOVERY_TEXTS.recoveryButtonRollback}</button>`,
    `<button id="recheck-btn" type="button" hidden>${RECOVERY_TEXTS.recoveryButtonRecheck}</button>`,
    '</div>',
    '</main>',
    `<script>${script}</script>`,
    '</body></html>',
  ].join('');
}

export function recoveryPage(): GoogleAppsScript.HTML.HtmlOutput {
  return HtmlService.createHtmlOutput(buildRecoveryHtml())
    .setTitle('OUCA')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}
