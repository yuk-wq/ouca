// 名前の正規化（validation.md §8）。
const HONORIFICS = ['さん', '様', 'さま', 'ちゃん', 'くん'];

const KATAKANA = /[ァ-ヶ]/g;

export function normalizeName(name: string): string {
  const base = name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s/g, '')
    .replace(KATAKANA, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  for (const h of HONORIFICS) {
    if (base.endsWith(h) && base.length > h.length) return base.slice(0, -h.length);
  }
  return base;
}
