// 豆の「項目の値」のセルの文字のパース（T3-3。#18）。検証と公開用のメニューの作成が同じ関数を使う。
import { normalizeHeader } from '../../server/sheets/schema';

export type ParsedItemValues = { ok: true; values: Record<string, unknown> } | { ok: false };

/**
 * 項目の ID から値への JSON。前後の空白を取り除いて空なら {}。
 * JSON として読めない、または JSON のオブジェクトでないときは ok: false。
 * 値の型は直さない（型に合わない値の判定は検証が行う）。
 */
export function parseItemValues(text: string): ParsedItemValues {
  const trimmed = normalizeHeader(text);
  if (trimmed === '') return { ok: true, values: {} };
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    // 構文の誤りと、深すぎる入れ子（RangeError）の両方を、読めなかったこととして扱う
    return { ok: false };
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false };
  return { ok: true, values: parsed as Record<string, unknown> };
}
