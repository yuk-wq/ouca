// テストのファイルの範囲。vitest.config.ts と scripts/check-trace.mjs が同じ一覧を読む。
export const TEST_INCLUDE = ['src/**/*.test.ts', 'test/**/*.test.ts', 'spikes/*/test/**/*.test.ts'];

// 「**/」は0個以上のフォルダ、「*」は / を含まない文字
function toRegExp(glob) {
  const src = glob
    .split('**/')
    .map((part) =>
      part
        .split('*')
        .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
        .join('[^/]*'),
    )
    .join('(?:.*/)?');
  return new RegExp(`^${src}$`);
}

const PATTERNS = TEST_INCLUDE.map(toRegExp);

// root からの相対パス（/ 区切り）が、テストのファイルか
export function isTestFile(path) {
  return PATTERNS.some((re) => re.test(path));
}
