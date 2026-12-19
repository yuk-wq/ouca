// T4-10（#161）。設定の保存の純粋関数（行の配列を渡す）。ダミーデータだけを使う。
import { describe, expect, it } from 'vitest';
import { baseSheets } from '../../../test/helpers/menu-fixtures';
import { validateMenu } from '../../shared/menu/validate';
import { mergeSettings, settingErrorsToStop } from './settings';

describe('mergeSettings: 今の設定に送った変更を重ねる', () => {
  it('送った設定の値だけを置き換え、ほかの行と、更新番号、行の番号は変えない。元の配列は変えない', () => {
    const settings = baseSheets().settings;
    const merged = mergeSettings(settings, { accepting: false, maxTypes: 5 });
    const valueOf = (rows: typeof merged, name: string) =>
      rows.rows.find((r) => r.name === name)!.value;
    expect(valueOf(merged, '受付中')).toBe(false);
    expect(valueOf(merged, '種類数の上限')).toBe(5);
    expect(valueOf(merged, '合計の上限g')).toBe(450);
    expect(merged.rowNumbers).toEqual(settings.rowNumbers);
    expect(merged.rows.map((r) => r.revision)).toEqual(settings.rows.map((r) => r.revision));
    expect(valueOf(settings, '受付中')).toBe(true);
  });

  it('null を送った数の設定は、空の値（null）にする', () => {
    const merged = mergeSettings(baseSheets().settings, { maxTypes: null });
    expect(merged.rows.find((r) => r.name === '種類数の上限')!.value).toBeNull();
  });
});

describe('settingErrorsToStop: 保存を止める誤りだけに絞る（validation.md §3）', () => {
  const sheets = () => baseSheets();

  it('保存する設定名に当たる誤り（column が設定名）を残し、ほかの設定の誤りは外す', () => {
    const s = sheets();
    s.settings.rows.find((r) => r.name === '刻みg')!.value = null;
    s.settings.rows.find((r) => r.name === '種類数の上限')!.value = 0;
    const errors = validateMenu({ ...s, settings: s.settings });
    const stop = settingErrorsToStop(errors, s.settings, ['種類数の上限']);
    expect(stop.map((e) => e.column)).toEqual(['種類数の上限']);
  });

  it('矛盾の誤りは、places の2つの行のどちらの設定を保存しても残す', () => {
    const s = sheets();
    s.settings.rows.find((r) => r.name === '1種類の最小g')!.value = 350;
    const errors = validateMenu(s);
    expect(settingErrorsToStop(errors, s.settings, ['1種類の上限g'])).toHaveLength(1);
    expect(settingErrorsToStop(errors, s.settings, ['1種類の最小g'])).toHaveLength(1);
    expect(settingErrorsToStop(errors, s.settings, ['お知らせ'])).toEqual([]);
  });

  it('設定タブでない誤りと、places が空のタブ全体の誤りは残さない', () => {
    const s = sheets();
    s.products.rows.length = 0;
    s.products.rowNumbers.length = 0;
    const errors = validateMenu(s);
    expect(errors.length).toBeGreaterThan(0);
    expect(settingErrorsToStop(errors, s.settings, ['受付中', '1種類の最小g'])).toEqual([]);
  });
});
