// 調査用の書き出しの、個人情報の置き換え（設計書 §2.14「調査用に書き出す」）。純粋関数。

/** 備考と通知先メールの代わりに書く文字。割り当てにない名前にも使う */
export const MASKED_TEXT = '（伏せた）';

/** 値ごとに、prefix に1からの連番を付けた別名を割り当てる。同じ値は同じ別名。空の値は割り当てない。最初に出た順 */
export function buildAliases(values: readonly string[], prefix: string): Map<string, string> {
  const aliases = new Map<string, string>();
  for (const value of values) {
    if (value !== '' && !aliases.has(value)) aliases.set(value, `${prefix}${aliases.size + 1}`);
  }
  return aliases;
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * 候補の理由の文の名前を置き換える（docs/to-be/spec/validation.md §8 の文の形）。
 * 割り当てにある名前を長い順に「」ごと置き換え（名前に「」」が入っても、名前の一部が残らない）、残った「」の中は「（伏せた）」にする。
 * 「」のない部分はそのまま。1回の走査で置き換えるので、置き換えた後の文字をもう一度置き換えない。
 */
export function replaceNamesInReason(text: string, aliases: ReadonlyMap<string, string>): string {
  const known = [...aliases.keys()]
    .sort((a, b) => b.length - a.length)
    .map((name) => `「${escapeRegExp(name)}」`);
  const pattern = new RegExp([...known, '「[^」]*」'].join('|'), 'g');
  return text.replace(
    pattern,
    (matched) => `「${aliases.get(matched.slice(1, -1)) ?? MASKED_TEXT}」`,
  );
}
