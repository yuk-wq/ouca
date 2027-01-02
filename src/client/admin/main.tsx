// 管理画面の入口（docs/to-be/design.md §4.5）。URL の引数は読まない（引数で操作を始めない。§3.3）。
import { render } from 'preact';
import { APP_VERSION } from '../../shared/version';
import { createGasAdminApi, type GasRun } from './api/gas';
import type { AdminApi } from './api/types';
import { AdminRoot } from './view/AdminRoot';
import './view/admin.css';

async function createApi(): Promise<AdminApi> {
  const run = (globalThis as { google?: { script?: { run?: GasRun } } }).google?.script?.run;
  // 手元の開発サーバーだけが使う。本番のビルドには入らない
  if (!run && import.meta.env.DEV) {
    return (await import('./api/dev-mock')).createMockAdminApi();
  }
  return createGasAdminApi(run, APP_VERSION);
}

const container = document.getElementById('admin');
if (container) void createApi().then((api) => render(<AdminRoot api={api} />, container));
