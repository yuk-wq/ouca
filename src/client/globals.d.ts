// クライアント側のモジュール型宣言（CSS 副作用 import と Vite の import.meta.env）。
declare module '*.css';

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly DEV: boolean;
  readonly MODE: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface ImportMeta {
  /** Vite の一括の動的 import。手元の確認用のモック（api/dev-mock.ts）だけが使う。 */
  glob(pattern: string): Record<string, () => Promise<unknown>>;
}
