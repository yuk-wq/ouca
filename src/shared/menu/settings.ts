// 設定タブの行の探し方（検証と公開用のメニューの作成が同じものを使う。T3-3。#18）。
import { SETTING_ROWS, normalizeHeader } from '../../server/sheets/schema';
import type { SettingSheetRow, SheetRows } from './types';

/** 設定名が同じ行を、行の順に返す（設定名の前後の空白は無視する）。 */
export function settingRowsByName(
  settings: SheetRows<SettingSheetRow> | undefined,
  name: string,
): { row: number; value: SettingSheetRow['value'] }[] {
  const found: { row: number; value: SettingSheetRow['value'] }[] = [];
  const rows = settings?.rows ?? [];
  rows.forEach((s, i) => {
    if (normalizeHeader(String(s.name ?? '')) === name) {
      found.push({ row: settings?.rowNumbers[i] ?? i + 2, value: s.value });
    }
  });
  return found;
}

/** 設定の欄名（SettingsRow の欄名）から、最初の行の値を返す。行がなければ undefined。 */
export function settingValue(
  settings: SheetRows<SettingSheetRow> | undefined,
  field: string,
): SettingSheetRow['value'] | undefined {
  const def = SETTING_ROWS.find((s) => s.field === field);
  return def ? settingRowsByName(settings, def.name)[0]?.value : undefined;
}
