// バージョンごとの画面の入口（docs/to-be/spec/client-entry.md §1.2）。
import { h, render } from 'preact';
import { createGasApi } from './api/gas';
import type { AppMountFn, AppMountProps, MountedApp } from './entry-contract';
import { createBrowserBackNavigation } from './state/back-navigation';
import { AppRoot } from './view/AppRoot';
import './view/app.css';

export const mountApp: AppMountFn = (container: HTMLElement, props: AppMountProps): MountedApp => {
  const api = createGasApi(props.apiUrl);
  render(
    h(AppRoot, {
      catalog: props.catalog,
      systemVersion: props.systemVersion,
      api,
      backNavigation: createBrowserBackNavigation(),
    }),
    container,
  );
  return {
    unmount() {
      render(null, container);
    },
  };
};
