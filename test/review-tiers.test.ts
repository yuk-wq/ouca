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
    'src/client/admin/view/OrderCard.tsx',
    'vite.admin.config.ts',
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
    expect(matchesReviewerPath('src/client/domain/selection.test.ts')).toBe(true);
  });

  it('X.ts には X-<任意>.test.ts も当て、テストでない selection-label.ts には当てない', () => {
    expect(matchesReviewerPath('src/client/domain/selection-label.test.ts')).toBe(true);
    expect(matchesReviewerPath('src/client/domain/selection-label.ts')).toBe(false);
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

// #268
describe('シナリオ: 迷ったら reviewer とする方針に沿った不足パスが REVIEWER_PATHS に追加される', () => {
  it.each([
    ['サーバー処理', 'src/server/admin/publish-ops.ts'],
    ['サーバー処理に後から足すファイル', 'src/server/admin/added-later.ts'],
    ['共通処理', 'src/shared/menu/validate.ts'],
    ['共通処理に後から足すファイル', 'src/shared/added-later.ts'],
    ['仕様書', 'docs/to-be/spec/validation.md'],
    ['管理画面の要件', 'docs/to-be/admin-requirements.md'],
    ['受け渡しと更新の流れ', 'docs/to-be/delivery-flow.md'],
    ['GAS の動作の根拠（検証の結果）', 'docs/to-be/spikes.md'],
    ['GAS の動作の根拠（公式の資料）', 'docs/to-be/sources.md'],
    ['アプリの入口のページ', 'src/client/entry/main.ts'],
    ['入口のページと画面の取り決め', 'src/client/entry-contract.ts'],
    ['取り決めの画面の側', 'src/client/app-mount.ts'],
    ['API の呼び出し', 'src/client/api/response.ts'],
    ['注文の内容の作成', 'src/client/domain/order-request.ts'],
    ['金額の明細', 'src/client/domain/order-summary.ts'],
    ['選んだ豆の量と選択肢', 'src/client/domain/selection.ts'],
    ['メニューが変わったときの選択の扱い', 'src/client/domain/menu-update.ts'],
    ['注文の番号と端末ID の作成', 'src/client/domain/uuid.ts'],
    ['注文の入力の状態', 'src/client/state/use-order-screen.ts'],
    ['注文の送信', 'src/client/state/use-order-submit.ts'],
    ['名前と端末ID の保存', 'src/client/state/storage.ts'],
    ['注文の送信のテスト', 'src/client/view/order.test.tsx'],
    ['注文の結果のテスト', 'src/client/view/order-results.test.tsx'],
    ['量の選択と合計のテスト', 'src/client/view/selection.test.tsx'],
    ['送信中に戻る操作のテスト', 'src/client/view/navigation.test.tsx'],
    ['画面のテストの共通の準備', 'src/client/view/testing/app-harness.tsx'],
    ['画面のテストの準備に後から足すファイル', 'src/client/view/testing/added-later.ts'],
    ['依存の固定', 'package-lock.json'],
    ['お客さんの画面のビルド', 'vite.config.ts'],
    ['型の点検の設定', 'tsconfig.base.json'],
    ['テストの型の点検の設定', 'tsconfig.tooling.json'],
    ['画面の型の点検の設定', 'src/client/tsconfig.json'],
    ['画面のテストの型の点検の設定', 'src/client/tsconfig.test.json'],
    ['資格情報をコミットしない設定', '.gitignore'],
  ])('%s（%s）は reviewer', (_, file) => {
    expect(tierForFiles([file]).tier).toBe('reviewer');
  });
});

// #268
describe('シナリオ: 追加後の区分判定がテストで確認される', () => {
  it.each([
    'src/client/view/app.css',
    'src/client/view/OrderScreen.tsx',
    'src/client/view/menu-card.test.tsx',
    'src/client/domain/sort.ts',
    'src/client/state/back-navigation.ts',
    'docs/to-be/glossary.md',
    'docs/to-be/work-plan.md',
    'mock/catalog.json',
    'spikes/T4-7-lock/src/main.ts',
    'README.md',
    '.prettierrc',
  ])('対象にしなかった %s は reviewer-lite のまま', (file) => {
    expect(tierForFiles([file]).tier).toBe('reviewer-lite');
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
