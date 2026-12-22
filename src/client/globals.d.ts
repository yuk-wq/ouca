// クライアント側のモジュール型宣言（CSS 副作用 import と Vite の import.meta.env）。
declare module '*.css';

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly DEV: boolean;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
