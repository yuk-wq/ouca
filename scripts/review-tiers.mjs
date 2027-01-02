// PR の差分のパスから、レビューの区分（reviewer か reviewer-lite）を決める。
// 「/」で終わるものは前方一致、それ以外は完全一致。迷ったら reviewer とする決まりのため、完全一致のファイルの隣のテストも当てる。
export const REVIEWER_PATHS = [
  'src/loader/',
  'src/server/',
  'src/shared/',
  // お客さんの画面のうち、入口のページとの取り決めと、注文の内容、金額、個人情報を扱う処理
  'src/client/entry/',
  'src/client/entry-contract.ts',
  'src/client/app-mount.ts',
  'src/client/api/',
  'src/client/domain/order-request.ts',
  'src/client/domain/order-summary.ts',
  'src/client/domain/selection.ts',
  'src/client/domain/menu-update.ts',
  'src/client/domain/uuid.ts',
  'src/client/state/use-order-screen.ts',
  'src/client/state/use-order-submit.ts',
  'src/client/state/storage.ts',
  // 上の注文の処理のテストは、隣ではなく画面のフォルダにある
  'src/client/view/order.test.tsx',
  'src/client/view/order-results.test.tsx',
  'src/client/view/selection.test.tsx',
  'src/client/view/navigation.test.tsx',
  'src/client/view/testing/',
  // 管理画面は、注文、金額、個人情報を扱う
  'src/client/admin/',
  'src/client/tsconfig.json',
  'src/client/tsconfig.test.json',
  'appsscript.json',
  'scripts/',
  'test/',
  'vite.config.ts',
  'vite.admin.config.ts',
  'vitest.config.ts',
  'vitest.spikes.config.ts',
  'tsconfig.base.json',
  'tsconfig.tooling.json',
  '.github/',
  '.gitignore',
  'package.json',
  'package-lock.json',
  'docs/to-be/design.md',
  'docs/to-be/admin-requirements.md',
  'docs/to-be/delivery-flow.md',
  'docs/to-be/spikes.md',
  'docs/to-be/sources.md',
  'docs/to-be/rules/',
  'docs/to-be/spec/',
  'CLAUDE.md',
  'GEMINI.md',
  '.claude/',
  '.agents/skills/',
];

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function matchesEntry(file, entry) {
  if (entry.endsWith('/')) return file.startsWith(entry);
  if (file === entry) return true;
  const dot = entry.lastIndexOf('.');
  const stem = escape(entry.slice(0, dot));
  const ext = escape(entry.slice(dot + 1));
  return new RegExp(`^${stem}(-[^/]*)?\\.test\\.${ext}$`).test(file);
}

export function matchesReviewerPath(file) {
  return REVIEWER_PATHS.some((p) => matchesEntry(file, p));
}

export function tierForFiles(files) {
  const matched = files.filter(matchesReviewerPath);
  return { tier: matched.length > 0 ? 'reviewer' : 'reviewer-lite', matched };
}
