// テストのファイルの範囲。vitest.config.ts と scripts/check-trace.mjs が TEST_INCLUDE を、
// vitest.spikes.config.ts が SPIKE_TEST_INCLUDE を読む。
export const TEST_INCLUDE = [
  'src/**/*.test.ts',
  'src/**/*.test.tsx',
  'test/**/*.test.ts',
  'test/**/*.test.tsx',
];
export const SPIKE_TEST_INCLUDE = ['spikes/*/test/**/*.test.ts'];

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

// root からの相対パス（/ 区切り）が、通常のテストのファイルか
export function isTestFile(path) {
  return PATTERNS.some((re) => re.test(path));
}
