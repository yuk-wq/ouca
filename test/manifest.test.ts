// マニフェスト（appsscript.json）の権限の範囲と高度なサービス（docs/to-be/spec/loader.md §14.9、設計書 §4.4）。
// テンプレートの後に足せないので、過不足なくそろっていることを、ビルドの結果でも確かめる。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) =>
  JSON.parse(readFileSync(resolve(__dirname, '..', path), 'utf8')) as {
    oauthScopes?: string[];
    dependencies?: { enabledAdvancedServices?: Record<string, string>[] };
    webapp?: Record<string, string>;
  };

const SCOPE_PREFIX = 'https://www.googleapis.com/auth/';
const SCOPES = [
  'spreadsheets',
  'script.container.ui',
  'script.external_request',
  'script.send_mail',
  'script.scriptapp',
  'userinfo.email',
  'drive.file',
].map((s) => SCOPE_PREFIX + s);

const ADVANCED = [
  { userSymbol: 'Drive', serviceId: 'drive', version: 'v3' },
  { userSymbol: 'Sheets', serviceId: 'sheets', version: 'v4' },
];

describe.each([
  ['appsscript.json', 'appsscript.json'],
  ['ビルドの結果 dist/gas/appsscript.json', 'dist/gas/appsscript.json'],
])('%s', (_name, path) => {
  it('oauthScopes は、スプレッドシート、メニューのダイアログ、外部への通信、メールの送信、トリガーの管理、メールアドレスの確認、このシステムが作ったドライブのファイルの7つだけ', () => {
    expect([...(read(path).oauthScopes ?? [])].sort()).toEqual([...SCOPES].sort());
  });

  it('高度なサービスは、Drive（v3）と Sheets（v4）の2つだけ', () => {
    const services = read(path).dependencies?.enabledAdvancedServices ?? [];
    const sort = (list: Record<string, string>[]) =>
      [...list].sort((a, b) => (a.userSymbol! < b.userSymbol! ? -1 : 1));
    expect(sort(services)).toEqual(sort(ADVANCED));
  });

  it('Web アプリの設定（所有アカウントとして実行、だれでも）は変わらない', () => {
    expect(read(path).webapp).toEqual({ executeAs: 'USER_DEPLOYING', access: 'ANYONE_ANONYMOUS' });
  });
});
