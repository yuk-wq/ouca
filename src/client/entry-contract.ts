// アプリの入口のページとバージョンごとの画面の間の取り決め（docs/to-be/spec/client-entry.md §1）。
import type { Catalog } from '../shared/types';
import { formatVersionLabel } from '../shared/version';

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

export type AppMountProps = {
  catalog: Catalog;
  systemVersion: string;
  apiUrl: string;
};

export type MountedApp = {
  unmount(): void;
};

export type AppMountFn = (container: HTMLElement, props: AppMountProps) => MountedApp;

/** バージョン文字列がパスに安全に使える semver 形式かを確認する（先頭の v の有無を許す）。 */
export function isValidSystemVersion(version: string): boolean {
  const normalized = version.startsWith('v') ? version.slice(1) : version;
  return SEMVER_RE.test(normalized);
}

/** システムのバージョンから、画面の JS と CSS のパスを組み立てる。形式外は例外にする。 */
export function buildVersionAssetUrls(
  systemVersion: string,
  basePath = '',
): { jsUrl: string; cssUrl: string } {
  if (!isValidSystemVersion(systemVersion)) {
    throw new Error(`Invalid systemVersion: ${systemVersion}`);
  }
  const dir = `${basePath.replace(/\/+$/, '')}/${formatVersionLabel(systemVersion)}`;
  return {
    jsUrl: `${dir}/app.js`,
    cssUrl: `${dir}/app.css`,
  };
}

/** VITE_API_URL（空文字・空白のみは未設定扱い）と data-api-url 属性から API の URL を決める。 */
export function resolveEntryApiUrl(
  envApiUrl: string | undefined,
  dataApiUrl: string | undefined,
): string {
  const env = envApiUrl?.trim() ?? '';
  if (env !== '') return env;
  return dataApiUrl?.trim() ?? '';
}
