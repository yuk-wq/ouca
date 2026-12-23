// A1〜A5 の判定（DESIGN.md §3）。GAS を呼ばない純粋関数。
import {
  COLOR_CODES,
  DASHBOARD,
  MENU_TABS,
  OPTIONS_TAB,
  TABS,
  type TabName,
} from '../../../src/server/sheets/schema';
import { failures, judged, type Judgement } from './judgement';

/** タブの見た目。保護は、1つずつが警告だけかの一覧 */
export type TabLook = {
  name: string;
  exists: boolean;
  hidden: boolean;
  color: string | null;
  sheetProtections: boolean[];
  rangeProtections: boolean[];
};

/** 定義から、タブの隠す設定、色、保護の数を出す */
export function expectedLook(name: TabName) {
  const def = TABS.find((t) => t.name === name)!;
  const byRange = def.protection === 'headerAndManagedColumns';
  const header = def.headerProtected && def.headerRow === 1 ? 1 : 0;
  const revision = def.name === MENU_TABS.options && OPTIONS_TAB.revisionRowManaged ? 1 : 0;
  return {
    hidden: def.hidden,
    color: COLOR_CODES[def.color],
    sheet: def.protection === 'sheet' ? 1 : 0,
    range: byRange ? header + def.columns.filter((c) => c.managed).length + revision : 0,
  };
}

/** 1つのタブの、定義と違うところ */
export function tabProblems(look: TabLook): string[] {
  if (!look.exists) return [`${look.name} がない`];
  const e = expectedLook(look.name as TabName);
  const protectedAs = (list: boolean[], count: number) =>
    list.length === count && list.every(Boolean);
  return failures([
    [`${look.name} の隠す設定`, look.hidden === e.hidden],
    [`${look.name} の色 ${look.color}`, look.color?.toLowerCase() === e.color.toLowerCase()],
    [
      `${look.name} の保護（タブ ${look.sheetProtections.length}、範囲 ${look.rangeProtections.length}）`,
      protectedAs(look.sheetProtections, e.sheet) && protectedAs(look.rangeProtections, e.range),
    ],
  ]);
}

export function judgeA1(input: { tabs: TabLook[]; hasDefaultSheet: boolean }): Judgement {
  return judged(
    [...input.tabs.flatMap(tabProblems), ...(input.hasDefaultSheet ? ['シート1 が残る'] : [])],
    `定義のタブ ${input.tabs.length} 個を確認`,
  );
}

export function judgeA2(input: {
  slotReadable: boolean;
  propertyPointer: string | null;
  cellPointer: string | null;
  activeSlot: unknown;
  files: { name: string; chars: number }[];
}): Judgement {
  return judged(
    failures([
      ['保存場所 A が読めない', input.slotReadable],
      ['プロパティの指定がない', input.propertyPointer !== null],
      ['C1 の指定がない', input.cellPointer !== null],
      ['プロパティと C1 の指定が違う', input.propertyPointer === input.cellPointer],
      [`activeSlot が ${String(input.activeSlot)}`, input.activeSlot === 'A'],
    ]),
    `字数: ${input.files.map((f) => `${f.name} ${f.chars}`).join('、')}`,
  );
}

const sameTitles = (titles: readonly string[]): boolean =>
  JSON.stringify([...titles].sort()) ===
  JSON.stringify(DASHBOARD.charts.map((c) => c.title).sort());

export function judgeA3(titles: string[]): Judgement {
  return judged(
    sameTitles(titles) ? [] : ['題名が定義と違う'],
    `グラフ ${titles.length} 個: ${titles.join('、')}`,
  );
}

/** lastRow は豆タブの getLastRow。チェックボックスだけの行を数えるかを記録する */
export function judgeA4(cells: { value: unknown; display: string }[], lastRow: number): Judgement {
  const on = cells.filter((c) => c.value === true);
  const shown = [...new Set(on.map((c) => c.display))];
  return judged(
    failures([
      ['オンのセルがない', on.length > 0],
      ['オンのセルの表示が TRUE でない', on.every((c) => c.display === 'TRUE')],
    ]),
    `オンのセル ${on.length} 個の表示: ${shown.join('、')}、getLastRow ${lastRow}`,
  );
}

/** 値が変わったタブと、なくなったタブの名前（before にあるタブだけを比べる） */
export function changedTabs(
  before: Record<string, string>,
  after: Record<string, string>,
): string[] {
  return Object.keys(before).filter((name) => before[name] !== after[name]);
}

export function judgeA5(input: {
  log: TabLook;
  validation: { type: string; allowInvalid: boolean } | null;
  chartTitles: string[];
  changed: string[];
}): Judgement {
  return judged(
    [
      ...tabProblems(input.log),
      ...failures([
        [
          `豆のカテゴリの入力規則が ${input.validation?.type ?? 'ない'}`,
          input.validation?.type === 'VALUE_IN_RANGE' && input.validation.allowInvalid === false,
        ],
        [`グラフ ${input.chartTitles.length} 個`, sameTitles(input.chartTitles)],
        [`値が変わったタブ ${input.changed.join('、')}`, input.changed.length === 0],
      ]),
    ],
    '_記録、入力規則、グラフを作り直して確認',
  );
}
