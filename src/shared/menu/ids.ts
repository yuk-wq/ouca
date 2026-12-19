// ID の採番（T3-3 後半。#18。docs/to-be/spec/data-model.md §2）。
// 空の ID の行にだけ ID を振る純粋関数。乱数は引数で受け取る（Math.random を中で使わない）。
import { ID_FORMAT, ID_PREFIXES, MENU_TABS, type IdTab } from '../../server/sheets/schema';
import type { MenuSheets, SheetRows } from './types';

/** 振った ID。tab は ID_PREFIXES のキー（タブの名前）、row はシートの行の番号。 */
export type AssignedId = { tab: IdTab; row: number; id: string };

/** 0 以上 1 未満の数を返す関数（Math.random と同じ形）。 */
export type RandomFn = () => number;

/** 同じ ID を作り直す回数の上限。続けて重なったら、乱数が崩れていると判断する。 */
const MAX_REDRAWS = 100;

const ID_KEYS = [
  'products',
  'categories',
  'deliveries',
  'orderChoices',
  'addedIcons',
  'items',
  'bands',
  'filters',
  'sorts',
] as const;

type IdSheet = SheetRows<{ id: string }>;
const sheetOf = (sheets: MenuSheets, key: (typeof ID_KEYS)[number]): IdSheet =>
  sheets[key] as IdSheet;

/** 文字クラスの中身（例 0-9a-z）を、文字の配列に広げる。 */
function expandChars(spec: string): string[] {
  const out: string[] = [];
  const chars = Array.from(spec);
  for (let i = 0; i < chars.length; i++) {
    const from = chars[i] as string;
    if (chars[i + 1] === '-' && i + 2 < chars.length) {
      const to = chars[i + 2] as string;
      for (let c = from.codePointAt(0) as number; c <= (to.codePointAt(0) as number); c++) {
        out.push(String.fromCodePoint(c));
      }
      i += 2;
    } else out.push(from);
  }
  return out;
}

const ALPHABET = expandChars(ID_FORMAT.bodyChars);

/** 先頭の英字 prefix の後ろに、形式どおりの文字を並べた ID の候補を作る。重なりの確認は呼ぶ側 */
export function draw(random: RandomFn, prefix: string): string {
  let id = prefix;
  for (let i = 0; i < ID_FORMAT.bodyLength; i++) {
    const r = random();
    const index = Number.isFinite(r) ? Math.floor(r * ALPHABET.length) : 0;
    id += ALPHABET[Math.min(ALPHABET.length - 1, Math.max(0, index))];
  }
  return id;
}

/** ID が空の行に振る ID の一覧を返す。入力は変えない。 */
export function assignMissingIds(sheets: MenuSheets, random: RandomFn): AssignedId[] {
  const assigned: AssignedId[] = [];
  for (const key of ID_KEYS) {
    const tab = MENU_TABS[key] as IdTab;
    const sheet = sheetOf(sheets, key);
    // 形の誤りの ID も含め、同じタブのすべての ID と、この呼び出しで振った ID を使えない
    const taken = new Set(sheet.rows.map((r) => r.id));
    sheet.rows.forEach((r, i) => {
      if (r.id !== '') return;
      for (let redraws = 0; ; redraws++) {
        if (redraws >= MAX_REDRAWS) {
          throw new Error(
            `${tab}タブの ID を ${MAX_REDRAWS} 回作り直しても、重ならない ID にならなかった。乱数が同じ値しか返していない可能性がある`,
          );
        }
        const id = draw(random, ID_PREFIXES[tab]);
        if (taken.has(id)) continue;
        taken.add(id);
        assigned.push({ tab, row: sheet.rowNumbers[i] as number, id });
        return;
      }
    });
  }
  return assigned;
}

/** 振った ID を入れた新しい MenuSheets を返す。入力は変えない（ID のあるタブの行は複製する）。 */
export function applyIds(sheets: MenuSheets, assigned: readonly AssignedId[]): MenuSheets {
  const out: MenuSheets = { ...sheets };
  for (const key of ID_KEYS) {
    const tab = MENU_TABS[key];
    const sheet = sheetOf(sheets, key);
    const byRow = new Map(assigned.filter((a) => a.tab === tab).map((a) => [a.row, a.id]));
    (out as Record<string, unknown>)[key] = {
      rows: sheet.rows.map((r, i) => ({
        ...r,
        id: byRow.get(sheet.rowNumbers[i] as number) ?? r.id,
      })),
      rowNumbers: [...sheet.rowNumbers],
    };
  }
  return out;
}
