// #211 レビューの区分をパスで決める（scripts/review-tiers.mjs）
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  REVIEWER_PATHS,
  matchesReviewerPath,
  tierForFiles,
  // @ts-expect-error .mjs には型がない
} from '../scripts/review-tiers.mjs';

describe('シナリオアウトライン: 差分のファイルからレビューの区分を決める', () => {
  it.each([
    ['src/loader/texts.ts', 'reviewer'],
    ['src/server/sheets/schema.ts', 'reviewer'],
    ['src/shared/pricing.ts', 'reviewer'],
    ['src/server/order/place-order.ts', 'reviewer'],
    ['docs/to-be/design.md', 'reviewer'],
    ['CLAUDE.md', 'reviewer'],
    ['scripts/check-docs.mjs', 'reviewer'],
    ['src/client/domain/filter.ts', 'reviewer-lite'],
  ])('%s の変更は %s', (file, tier) => {
    expect(tierForFiles([file]).tier).toBe(tier);
  });

  it.each([
    'test/check-docs.test.ts',
    'test/gas-globals.test.ts',
    'test/fakes/gas.ts',
    'src/server/admin/products.ts',
    'docs/to-be/spec/loader.md',
    'docs/to-be/spec/data-model.md',
    'vitest.config.ts',
    '.claude/settings.json',
  ])('%s も reviewer に当てる', (file) => {
    expect(tierForFiles([file]).tier).toBe('reviewer');
  });

  // #214
  it('シナリオ: 移した先の文書を変える PR は reviewer で見る', () => {
    expect(tierForFiles(['docs/to-be/rules/engineering.md']).tier).toBe('reviewer');
  });

  it('1つでも当たるファイルがあれば reviewer で、当たったパスを返す', () => {
    const r = tierForFiles(['src/client/domain/filter.ts', 'CLAUDE.md']);
    expect(r.tier).toBe('reviewer');
    expect(r.matched).toEqual(['CLAUDE.md']);
  });

  it('同じフォルダのテストも当てる（一覧が完全一致のファイルの隣のテスト）', () => {
    expect(matchesReviewerPath('src/shared/pricing.test.ts')).toBe(true);
  });

  it('X.ts には X-<任意>.test.ts も当て、テストでない pricing-table.ts には当てない', () => {
    expect(matchesReviewerPath('src/shared/pricing-table.test.ts')).toBe(true);
    expect(matchesReviewerPath('src/shared/pricing-table.ts')).toBe(false);
  });

  it('appsscript.json はリポジトリ直下だけ当てる', () => {
    expect(matchesReviewerPath('appsscript.json')).toBe(true);
    expect(matchesReviewerPath('src/client/appsscript.json')).toBe(false);
  });

  it('フォルダの一覧は前方一致で、似た名前のフォルダには当たらない', () => {
    expect(matchesReviewerPath('src/loader/a/b.ts')).toBe(true);
    expect(matchesReviewerPath('src/loader-extra/a.ts')).toBe(false);
  });
});

describe('シナリオ: 区分を決めるパスの一覧に、存在しないパスがない', () => {
  // .claude/settings.json のように、まだないファイルは .claude/ の一覧で当てる
  const tracked: string[] = execFileSync('git', ['ls-files'], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);

  it.each(REVIEWER_PATHS as string[])('%s は、追跡しているファイルの1つ以上に当たる', (p) => {
    expect(tracked.some((f) => matchesReviewerPath(f) && (f === p || f.startsWith(p)))).toBe(true);
  });
});
