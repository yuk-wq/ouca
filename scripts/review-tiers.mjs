// PR の差分のパスから、レビューの区分（reviewer か reviewer-lite）を決める。
// 「/」で終わるものは前方一致、それ以外は完全一致。迷ったら reviewer とする決まりのため、完全一致のファイルの隣のテストも当てる。
export const REVIEWER_PATHS = [
  'src/loader/',
  'src/server/module.ts',
  'src/server/system-update.ts',
  'src/server/sheets/',
  'src/server/order/',
  'src/server/export/',
  'src/server/publish/',
  'src/server/admin/products.ts',
  'src/server/admin/orders.ts',
  'src/server/admin/customers.ts',
  'src/server/admin/dashboard.ts',
  'src/server/admin/settings.ts',
  'src/server/admin/order-choices-icons.ts',
  'src/shared/pricing.ts',
  'src/shared/limits.ts',
  'src/shared/lock.ts',
  'src/shared/order-line.ts',
  'src/shared/order-validation.ts',
  'src/shared/dashboard/',
  'src/shared/menu/settings.ts',
  'appsscript.json',
  'scripts/',
  'test/',
  'vitest.config.ts',
  'vitest.spikes.config.ts',
  '.github/',
  'package.json',
  'docs/to-be/design.md',
  'docs/to-be/rules/',
  'docs/to-be/spec/sheets.md',
  'docs/to-be/spec/loader.md',
  'docs/to-be/spec/data-model.md',
  'CLAUDE.md',
  'GEMINI.md',
  'AGENTS.md',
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
