// スプレッドシートのテストダブル（タブ、範囲、入力規則、保護、条件付き書式、グラフ）。test/fakes/gas.ts が使う。
// 本物と同じにした点と違い得る点は、docs/to-be/spec/loader.md §11 に書く（T4-1 の報告の一覧が元）。
// 本物にない便利な振る舞いは足さない。テストが中身を見るための取り出し口は `view` と `snapshot` だけで、
// 本物の API の名前を持たない（テストダブルだけの印）。
//
// 本物と同じにした点
//   - 新しいタブは 1000 行 × 26 列。範囲がそれを超えると例外（getRange、insertSheet の既定の大きさ）
//   - insertSheet(name, index) は、位置の引数で入れる。同じ名前があると例外。位置を渡さないと例外（位置を渡さないときの動きは未確認なので、頼らない）。deleteSheet は最後の1枚だと例外
//   - setValue、setValues は、先頭が = の文字を数式にする（資料 range-setvalue-formula）
//   - getDisplayValues は真偽を TRUE、FALSE の文字にする
//   - getRange('E:E') のように列全体を A1 形式で指すと、その列のすべての行になる
//   - チェックボックスの入力規則があり値のないセルは、false（表示は FALSE）
//   - getLastRow は、値か数式のある行に加えて、チェックボックスの入力規則（CHECKBOX）がある空の行も数える（U-2 の A4。豆8件の豆タブで 1000 を返した動きを再現する。チェックボックスが原因かは未確認だが、空の行まで 1000 を返す状態でテストするため）
//   - 入力規則の許可しない入力（setAllowInvalid）の既定は true（本物の既定）
//   - sheet.protect()、range.protect() は警告つきでない保護を返し、setWarningOnly(true) で警告つきになる
//   - 条件付き書式は、setConditionalFormatRules で、そのタブの規則を丸ごと置き換える
//   - Charts の BAR は横棒、COLUMN は縦棒
//   - getNotes は範囲と同じ大きさの2次元配列を返す（資料 range-getnotes）。setNotes は範囲と同じ大きさの2次元配列を受け取る（資料 range-setnotes）
//   - setNotes の null の値はメモを消す（資料 range-setnotes-null）
//   - deleteRows(行, 数) は、その行から数だけの行を消す（資料 sheet-deleterows）。insertRowsAfter(行, 数) は、その行の後ろに数だけの行を足す（資料 sheet-insertrowsafter）。getMaxRows は行数を返す（資料 sheet-getmaxrows）。タブごとに行数を持ち、範囲が行数を超えると例外
//   - sheet.copyTo(spreadsheet)（T4-6。#31）は、別のスプレッドシートに、名前が「Copy of 元の名前」のタブを足して、そのタブを返す（資料 sheet-copyto）。スプレッドシートを作る SpreadsheetApp.create は test/fakes/gas.ts（資料 spreadsheetapp-create）
// 違い得る点（テストダブルにはない）
//   - copyTo（T4-6。#31）で写すのは、値、数式、数の書式、背景色、メモ、入力規則、列の非表示だけ。保護、グラフ、条件付き書式、タブの色、タブを隠す設定は写さない（本物が写すかは未確認）。「Copy of 元の名前」と同じ名前のタブが先にあるとき、テストダブルは例外にする（本物は別の名前にするか例外にするか未確認）。写す先が同じスプレッドシートのとき、テストダブルは例外にする（本物は写せる。資料 sheet-copyto の原文）
//   - sheet.setName(name)（T4-6。#31）は、同じ名前のタブが先にあると例外にする（本物の例外の文は未確認）。名前の長さと使えない文字は検査しない
//   - SpreadsheetApp.create で作ったスプレッドシートの最初のタブの名前は「シート1」にする（本物の名前は、アカウントの言語で決まり得て、未確認）
//   - createTextFinder(text)（範囲とタブのどちらにもある）。テストダブルは、範囲の中のセルの表示の文字から探し、matchEntireCell(true)、matchCase(true)、findNext()、findAll() を持つ。探した呼び出しは events に textfinder:<タブ>:<範囲> で残る。U-2 の A11（#232 の再確認）の結果: 見つからないときの findNext() は null、既定は大文字小文字を区別しない（`Abc` を小文字で探すと見つかる）、matchCase(true) で区別する、数式のセルの結果を探せる（テストダブルは数式のセルを探さないので、違い得る）、非表示の列を探せる、複数が合ったときは E2、A3 の順（上の行から、行の中は左から）、書式 #,##0 の 1200 は「1,200」で見つかり「1200」では見つからない（表示の文字で探す）
//   - メモのないセルの getNotes が空の文字であること、setNotes に空の文字を渡したときの動き（どちらも未確認。テストダブルは空の文字を返し、空の文字は null と同じにメモを消す）
//   - deleteRows で下の行が詰まること、行数が減ること、メモが一緒に動くこと（どれも未確認。テストダブルは詰め、減らし、動かす。行数が減らなくても足りる作りかを確かめるため）、メモの文字数の上限、setNotes の大きさの不一致の例外の文（テストダブルは setValues と同じ文）
//   - getFormulasR1C1、setFormulaR1C1、getBackgrounds、setBackgrounds（T4-8。#60）。資料の一覧にないので、同じに振る舞うと言える点はない。テストダブルは、A1 形式の数式の単純な参照（`C2`、`$A$1`、範囲の両端）だけを R1C1 形式（`RC[-1]`、`R[1]C`、`R1C1`）と相互に変換し、関数名、文字列の中、別のシートの参照は区別しない。getBackgrounds は背景色のないセルに '#ffffff' を返し、setBackgrounds の '#ffffff' と null は背景色を消す（本物が返す色の表記と、setBackgrounds に null を渡したときの動きは未確認。U-4 で確認）
//   - getDisplayValues の数の書式は、'#,##0'（3桁区切り）だけを表示に効かせる。ほかの書式は表示に効かない（本物は書式で表示が変わる。書式の細部は未確認）
//   - 先頭が ' の文字を ' を除いた文字として残す動き、先頭が + の文字を数式にする動き（どちらも未確認。T4-1 の U-2 で確かめる）
//   - getValues は数式のセルに '#FORMULA' を返す（本物は計算した値を返す）
//   - deleteColumns(列, 数)（T4-7。#32）。資料の一覧にないので、同じに振る舞うと言える点はない。テストダブルは、その列から数だけの列を消し、右の列を左へ詰め、列数を減らし、最後の列より右の範囲は例外にする。すべての列を消すと例外にする（本物の例外の文と、列数が減ることは未確認。U-4 で確認）。deleteColumn(列)（1列。T4-1）は列数を減らさない
//   - insertColumnsAfter(列, 数)、getMaxColumns（T4-5。#30）。資料の一覧にないので、同じに振る舞うと言える点はない。テストダブルは、その列の右に数だけの列を足して右のセルを動かし、列数を増やし、最後の列より右の範囲は例外にする。本物は足した列に左の列の書式や入力規則を写し得るが、テストダブルは写さない（どれも未確認。U-4 で確認）
//   - 数式の計算、数や日付への自動の変換（'5' を数にしない）、書式 @ の効き方
//   - 隠した列と保護の編集者、グラフの見た目、setPosition の座標の意味（行と列の番号だけを記録する）
export type Hooks = {
  /** 読みの呼び出し（sheetTouches に残る） */
  touch(what: string): void;
  /** 書きの呼び出し（sheetTouches と sheetWrites に残る） */
  write(what: string): void;
  /** 時系列の記録 */
  event(what: string): void;
  /** 例外にする設定 */
  failures: {
    rangeThrowsColumn(): number | null;
    getSheetByNameThrows(): boolean;
    throwOnTab(): string | null;
    manglesCodeWrites(): boolean;
    /** この名前のタブの copyTo が例外になる（null は例外にしない） */
    copyToThrowsOn(): string | null;
  };
  /** 書いた値の記録 */
  written(entry: { tab: string; row: number; col: number; values: unknown[][] }): void;
  /** 範囲の読みの記録 */
  read(entry: { row: number; col: number; numRows: number; numCols: number }): void;
};

export const MAX_ROWS = 1000;
export const MAX_COLS = 26;

export function gasException(message: string): Error {
  const e = new Error(message);
  e.name = 'Exception';
  return e;
}

const key = (r: number, c: number) => `${r},${c}`;

/** 行と列を鍵にした入れ物。snapshot は、同じ値が続く範囲にまとめて、書いた順に左右されない形にする。 */
class CellMap<T> {
  readonly map = new Map<string, T>();
  get(r: number, c: number): T | undefined {
    return this.map.get(key(r, c));
  }
  set(r: number, c: number, v: T) {
    this.map.set(key(r, c), v);
  }
  delete(r: number, c: number) {
    this.map.delete(key(r, c));
  }
  /** 行 r の後ろを upward に詰める（deleteRow） */
  shiftRows(from: number, count: number) {
    const next = new Map<string, T>();
    for (const [k, v] of this.map) {
      const [r, c] = k.split(',').map(Number) as [number, number];
      if (r >= from && r < from + count) continue;
      next.set(key(r >= from + count ? r - count : r, c), v);
    }
    this.map.clear();
    next.forEach((v, k) => this.map.set(k, v));
  }
  /** 行 after の後ろに count 行を足す（insertRowsAfter）。下の行は count だけ下へ動く */
  insertRowsAfter(after: number, count: number) {
    const next = new Map<string, T>();
    for (const [k, v] of this.map) {
      const [r, c] = k.split(',').map(Number) as [number, number];
      next.set(key(r > after ? r + count : r, c), v);
    }
    this.map.clear();
    next.forEach((v, k) => this.map.set(k, v));
  }
  /** 列 after の右に count 列を足す（insertColumnsAfter）。右の列は count だけ右へ動く */
  insertColumnsAfter(after: number, count: number) {
    const next = new Map<string, T>();
    for (const [k, v] of this.map) {
      const [r, c] = k.split(',').map(Number) as [number, number];
      next.set(key(r, c > after ? c + count : c), v);
    }
    this.map.clear();
    next.forEach((v, k) => this.map.set(k, v));
  }
  shiftCols(from: number, count: number) {
    const next = new Map<string, T>();
    for (const [k, v] of this.map) {
      const [r, c] = k.split(',').map(Number) as [number, number];
      if (c >= from && c < from + count) continue;
      next.set(key(r, c >= from + count ? c - count : c), v);
    }
    this.map.clear();
    next.forEach((v, k) => this.map.set(k, v));
  }
  /** 列ごとに、同じ値が続く行をまとめた一覧 */
  runs(): { col: number; from: number; to: number; value: T }[] {
    const cols = new Map<number, [number, T][]>();
    for (const [k, v] of this.map) {
      const [r, c] = k.split(',').map(Number) as [number, number];
      if (!cols.has(c)) cols.set(c, []);
      cols.get(c)!.push([r, v]);
    }
    const out: { col: number; from: number; to: number; value: T }[] = [];
    for (const col of [...cols.keys()].sort((a, b) => a - b)) {
      const cells = cols.get(col)!.sort((a, b) => a[0] - b[0]);
      let cur: { col: number; from: number; to: number; value: T } | null = null;
      for (const [r, v] of cells) {
        if (cur && cur.to === r - 1 && JSON.stringify(cur.value) === JSON.stringify(v)) cur.to = r;
        else {
          if (cur) out.push(cur);
          cur = { col, from: r, to: r, value: v };
        }
      }
      if (cur) out.push(cur);
    }
    return out;
  }
}

type Area = {
  row: number;
  col: number;
  numRows: number;
  numCols: number;
  /** 列全体を A1 形式（E:E）で指した範囲。テストダブルだけの印 */
  wholeColumn?: boolean;
};

export type RuleData = {
  type: 'CHECKBOX' | 'VALUE_IN_LIST' | 'VALUE_IN_RANGE' | 'NUMBER_BETWEEN';
  values: unknown[];
  allowInvalid: boolean;
};
export type ConditionalRuleData = {
  kind: 'FORMULA' | 'EMPTY';
  formula: string | null;
  background: string;
  areas: (Area & { sheet: string })[];
};
export type ChartData = {
  id: number;
  title: string | null;
  type: string;
  areas: (Area & { sheet: string })[];
  position: { row: number; col: number } | null;
  options: Record<string, unknown>;
};
export type ProtectionData = {
  scope: 'sheet' | 'range';
  area: Area | null;
  warningOnly: boolean;
  description: string;
};

class SheetData {
  hidden = false;
  /** 行数。新しいタブは MAX_ROWS。deleteRows で減り、insertRowsAfter で増える */
  maxRows = MAX_ROWS;
  /** 列数。新しいタブは MAX_COLS。insertColumnsAfter で増える */
  maxCols = MAX_COLS;
  tabColor: string | null = null;
  values = new CellMap<unknown>();
  formulas = new CellMap<string>();
  formats = new CellMap<string>();
  backgrounds = new CellMap<string>();
  notes = new CellMap<string>();
  validations = new CellMap<RuleData>();
  hiddenColumns = new Set<number>();
  protections: ProtectionData[] = [];
  rules: ConditionalRuleData[] = [];
  charts: ChartData[] = [];
  constructor(public name: string) {}
  lastColumn(): number {
    let last = 0;
    for (const m of [this.values.map, this.formulas.map]) {
      for (const k of m.keys()) last = Math.max(last, Number(k.split(',')[1]));
    }
    return last;
  }
  lastRow(): number {
    let last = 0;
    for (const m of [this.values.map, this.formulas.map]) {
      for (const k of m.keys()) last = Math.max(last, Number(k.split(',')[0]));
    }
    for (const [k, v] of this.validations.map) {
      if (v.type === 'CHECKBOX') last = Math.max(last, Number(k.split(',')[0]));
    }
    return last;
  }
}

const letters = (col: number): string => {
  let s = '';
  for (let n = col; n > 0; n = Math.floor((n - 1) / 26))
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};
const colNumber = (s: string): number =>
  [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);

function parseA1(a1: string): Area {
  const m = /^([A-Z]+)(\d*)(?::([A-Z]+)(\d*))?$/.exec(a1);
  if (!m) throw gasException(`The range cannot be found: ${a1}`);
  const c1 = colNumber(m[1]!);
  const whole = m[2] === '';
  const r1 = whole ? 1 : Number(m[2]);
  if (!m[3]) return { row: r1, col: c1, numRows: whole ? MAX_ROWS : 1, numCols: 1 };
  const c2 = colNumber(m[3]);
  const wholeColumns = whole && m[4] === '';
  const r2 = m[4] === '' ? MAX_ROWS : Number(m[4]);
  return {
    row: r1,
    col: c1,
    numRows: r2 - r1 + 1,
    numCols: c2 - c1 + 1,
    ...(wholeColumns ? { wholeColumn: true } : {}),
  };
}

const a1Of = (a: Area): string => {
  if (a.wholeColumn) return `${letters(a.col)}:${letters(a.col + a.numCols - 1)}`;
  const head = `${letters(a.col)}${a.row}`;
  return a.numRows === 1 && a.numCols === 1
    ? head
    : `${head}:${letters(a.col + a.numCols - 1)}${a.row + a.numRows - 1}`;
};

const displayOf = (v: unknown): string => {
  if (v === true) return 'TRUE';
  if (v === false) return 'FALSE';
  if (v === undefined || v === null) return '';
  return String(v);
};

/** A1 形式の数式の参照を、セル (r, c) から見た R1C1 形式にする（単純な参照だけ。違い得る点は先頭の注釈） */
const a1ToR1C1 = (formula: string, r: number, c: number): string =>
  formula.replace(
    /(?<![A-Za-z0-9])(\$?)([A-Z]{1,3})(\$?)(\d+)\b/g,
    (_m, ca: string, col: string, ra: string, row: string) => {
      const cn = colNumber(col);
      const rn = Number(row);
      const rp = ra === '$' ? `R${rn}` : rn === r ? 'R' : `R[${rn - r}]`;
      const cp = ca === '$' ? `C${cn}` : cn === c ? 'C' : `C[${cn - c}]`;
      return rp + cp;
    },
  );

/** R1C1 形式の数式の参照を、セル (r, c) から見た A1 形式にする */
const r1c1ToA1 = (formula: string, r: number, c: number): string =>
  formula.replace(
    /\bR(\[-?\d+\]|\d+)?C(\[-?\d+\]|\d+)?(?![A-Za-z0-9])/g,
    (_m, rp?: string, cp?: string) => {
      const part = (p: string | undefined, base: number) =>
        p === undefined
          ? { n: base, abs: false }
          : p.startsWith('[')
            ? { n: base + Number(p.slice(1, -1)), abs: false }
            : { n: Number(p), abs: true };
      const row = part(rp, r);
      const col = part(cp, c);
      return `${col.abs ? '$' : ''}${letters(col.n)}${row.abs ? '$' : ''}${row.n}`;
    },
  );

export type Book = ReturnType<typeof createBook>;

export function createBook(hooks: Hooks, spreadsheetId: string) {
  const sheets: SheetData[] = [];
  const sheetObjects = new Map<SheetData, any>();
  let nextChartId = 1;

  const data = (name: string) => sheets.find((s) => s.name === name) ?? null;

  /** 範囲の中のセルを、表示の文字で探す（テストダブルだけの素朴な作り。違い得る点は先頭の注釈） */
  const textFinderOf = (sd: SheetData, area: Area, text: string): any => {
    let entire = false;
    let caseSensitive = false;
    const hits = (): { r: number; c: number }[] => {
      const found: { r: number; c: number }[] = [];
      hooks.touch('textFinder.find');
      hooks.event(`textfinder:${sd.name}:${a1Of(area)}`);
      for (let r = area.row; r < area.row + area.numRows; r++) {
        for (let c = area.col; c < area.col + area.numCols; c++) {
          const v = sd.values.get(r, c);
          if (v === undefined || sd.formulas.get(r, c) !== undefined) continue;
          const cell = caseSensitive ? displayOf(v) : displayOf(v).toLowerCase();
          const want = caseSensitive ? text : text.toLowerCase();
          if (entire ? cell === want : cell.includes(want)) found.push({ r, c });
        }
      }
      return found;
    };
    const finder: any = {
      matchEntireCell(b: boolean) {
        entire = b;
        return finder;
      },
      matchCase(b: boolean) {
        caseSensitive = b;
        return finder;
      },
      findNext() {
        const first = hits()[0];
        return first
          ? rangeObject(sd, { row: first.r, col: first.c, numRows: 1, numCols: 1 })
          : null;
      },
      findAll() {
        return hits().map((h) => rangeObject(sd, { row: h.r, col: h.c, numRows: 1, numCols: 1 }));
      },
    };
    return finder;
  };

  const rangeObject = (sd: SheetData, area: Area): any => {
    const { row, col, numRows: nr, numCols: nc } = area;
    const each = (fn: (r: number, c: number) => void) => {
      for (let r = row; r < row + nr; r++) for (let c = col; c < col + nc; c++) fn(r, c);
    };
    const valueAt = (r: number, c: number): unknown => {
      if (sd.formulas.get(r, c) !== undefined) return '#FORMULA';
      const v = sd.values.get(r, c);
      if (v !== undefined) return v;
      return sd.validations.get(r, c)?.type === 'CHECKBOX' ? false : '';
    };
    const grid = <T>(fn: (r: number, c: number) => T): T[][] =>
      Array.from({ length: nr }, (_, i) =>
        Array.from({ length: nc }, (_, j) => fn(row + i, col + j)),
      );
    const writeOne = (r: number, c: number, v: unknown) => {
      sd.formulas.delete(r, c);
      sd.values.delete(r, c);
      let stored: unknown = v;
      if (stored === null || stored === undefined) stored = '';
      if (
        sd.name === '_コード' &&
        hooks.failures.manglesCodeWrites() &&
        typeof stored === 'string'
      ) {
        stored = stored.slice(0, -1);
      }
      if (typeof stored === 'string') {
        if (stored.startsWith("'")) stored = stored.slice(1);
        else if (stored.startsWith('=') || stored.startsWith('+')) {
          sd.formulas.set(r, c, stored);
          return;
        }
      }
      if (stored !== '') sd.values.set(r, c, stored);
    };
    const record = (what: string) => {
      hooks.write(what);
      hooks.event(`sheet:${sd.name}:${what.replace('range.', '')}:${a1Of(area)}`);
    };
    const api: any = {
      getA1Notation: () => a1Of(area),
      getRow: () => row,
      getColumn: () => col,
      getNumRows: () => nr,
      getNumColumns: () => nc,
      getSheet: () => sheetObject(sd),
      /** テストダブルだけの印（範囲の座標をテストが読む） */
      area: { ...area, sheet: sd.name },
      getValues(): unknown[][] {
        hooks.touch('range.getValues');
        hooks.event(`read:${sd.name}`);
        hooks.read({ row, col, numRows: nr, numCols: nc });
        return grid(valueAt);
      },
      getValue(): unknown {
        hooks.touch('range.getValue');
        hooks.event(`read:${sd.name}`);
        hooks.read({ row, col, numRows: nr, numCols: nc });
        return valueAt(row, col);
      },
      getDisplayValues(): string[][] {
        hooks.touch('range.getDisplayValues');
        hooks.event(`read:${sd.name}`);
        hooks.read({ row, col, numRows: nr, numCols: nc });
        return grid((r, c) => {
          const v = valueAt(r, c);
          // 数の書式は #,##0 だけ表示に効く（違い得る点は先頭の注釈）
          return typeof v === 'number' && sd.formats.get(r, c) === '#,##0'
            ? v.toLocaleString('en-US')
            : displayOf(v);
        });
      },
      getDisplayValue(): string {
        hooks.touch('range.getDisplayValue');
        hooks.event(`read:${sd.name}`);
        return displayOf(valueAt(row, col));
      },
      createTextFinder(text: string) {
        return textFinderOf(sd, area, text);
      },
      getNotes(): string[][] {
        hooks.touch('range.getNotes');
        hooks.event(`read:${sd.name}`);
        return grid((r, c) => sd.notes.get(r, c) ?? '');
      },
      setNotes(notes: string[][]) {
        record('range.setNotes');
        if (
          !Array.isArray(notes) ||
          notes.length !== nr ||
          notes.some((r) => !Array.isArray(r) || r.length !== nc)
        ) {
          throw gasException(
            'The number of rows in the data does not match the number in the range.',
          );
        }
        notes.forEach((r, i) =>
          r.forEach((n, j) => {
            if (n === '' || n === null || n === undefined) sd.notes.delete(row + i, col + j);
            else sd.notes.set(row + i, col + j, String(n));
          }),
        );
        return api;
      },
      getFormulas: () => {
        hooks.touch('range.getFormulas');
        return grid((r, c) => sd.formulas.get(r, c) ?? '');
      },
      getFormulasR1C1: () => {
        hooks.touch('range.getFormulasR1C1');
        return grid((r, c) => {
          const f = sd.formulas.get(r, c);
          return f === undefined ? '' : a1ToR1C1(f, r, c);
        });
      },
      setFormulaR1C1(formula: string) {
        record('range.setFormulaR1C1');
        each((r, c) => {
          sd.values.delete(r, c);
          sd.formulas.set(r, c, r1c1ToA1(formula, r, c));
        });
        return api;
      },
      setFormulasR1C1(formulas: string[][]) {
        record('range.setFormulasR1C1');
        if (formulas.length !== nr || formulas.some((r) => r.length !== nc)) {
          throw gasException(
            'The number of rows in the data does not match the number in the range.',
          );
        }
        formulas.forEach((r, i) =>
          r.forEach((f, j) => {
            if (f === '') return;
            sd.values.delete(row + i, col + j);
            sd.formulas.set(row + i, col + j, r1c1ToA1(f, row + i, col + j));
          }),
        );
        return api;
      },
      getBackgrounds: () => {
        hooks.touch('range.getBackgrounds');
        return grid((r, c) => sd.backgrounds.get(r, c) ?? '#ffffff');
      },
      setBackgrounds(colors: (string | null)[][]) {
        record('range.setBackgrounds');
        if (colors.length !== nr || colors.some((r) => r.length !== nc)) {
          throw gasException(
            'The number of rows in the data does not match the number in the range.',
          );
        }
        colors.forEach((r, i) =>
          r.forEach((color, j) =>
            color === null || color === '#ffffff'
              ? sd.backgrounds.delete(row + i, col + j)
              : sd.backgrounds.set(row + i, col + j, color),
          ),
        );
        return api;
      },
      getFormula: () => {
        hooks.touch('range.getFormula');
        return sd.formulas.get(row, col) ?? '';
      },
      isBlank() {
        hooks.touch('range.isBlank');
        return grid(valueAt).every((r) => r.every((v) => v === '' || v === false));
      },
      setValues(values: unknown[][]) {
        record('range.setValues');
        if (
          !Array.isArray(values) ||
          values.length !== nr ||
          values.some((r) => !Array.isArray(r) || r.length !== nc)
        ) {
          throw gasException(
            'The number of rows in the data does not match the number in the range.',
          );
        }
        hooks.written({ tab: sd.name, row, col, values });
        values.forEach((r, i) => r.forEach((v, j) => writeOne(row + i, col + j, v)));
        return api;
      },
      setValue(value: unknown) {
        record('range.setValue');
        hooks.written({ tab: sd.name, row, col, values: [[value]] });
        each((r, c) => writeOne(r, c, value));
        return api;
      },
      setFormula(formula: string) {
        record('range.setFormula');
        each((r, c) => {
          sd.values.delete(r, c);
          sd.formulas.set(r, c, formula);
        });
        return api;
      },
      setFormulas(formulas: string[][]) {
        record('range.setFormulas');
        if (formulas.length !== nr || formulas.some((r) => r.length !== nc)) {
          throw gasException(
            'The number of rows in the data does not match the number in the range.',
          );
        }
        formulas.forEach((r, i) =>
          r.forEach((f, j) => {
            sd.values.delete(row + i, col + j);
            if (f === '') sd.formulas.delete(row + i, col + j);
            else sd.formulas.set(row + i, col + j, f);
          }),
        );
        return api;
      },
      clearContent() {
        record('range.clearContent');
        each((r, c) => {
          sd.values.delete(r, c);
          sd.formulas.delete(r, c);
        });
        return api;
      },
      clear() {
        record('range.clear');
        each((r, c) => {
          sd.values.delete(r, c);
          sd.formulas.delete(r, c);
          sd.formats.delete(r, c);
          sd.backgrounds.delete(r, c);
          sd.validations.delete(r, c);
        });
        return api;
      },
      setNumberFormat(format: string) {
        record('range.setNumberFormat');
        each((r, c) => sd.formats.set(r, c, format));
        return api;
      },
      getNumberFormat: () => sd.formats.get(row, col) ?? 'General',
      setBackground(color: string | null) {
        record('range.setBackground');
        each((r, c) =>
          color === null ? sd.backgrounds.delete(r, c) : sd.backgrounds.set(r, c, color),
        );
        return api;
      },
      getBackground: () => sd.backgrounds.get(row, col) ?? '#ffffff',
      setFontWeight() {
        record('range.setFontWeight');
        return api;
      },
      setDataValidation(rule: { data?: RuleData } | null) {
        record('range.setDataValidation');
        each((r, c) =>
          rule === null ? sd.validations.delete(r, c) : sd.validations.set(r, c, rule.data!),
        );
        return api;
      },
      clearDataValidations() {
        record('range.clearDataValidations');
        each((r, c) => sd.validations.delete(r, c));
        return api;
      },
      getDataValidation() {
        hooks.touch('range.getDataValidation');
        const d = sd.validations.get(row, col);
        return d ? ruleObject(d) : null;
      },
      protect() {
        record('range.protect');
        const p: ProtectionData = {
          scope: 'range',
          area: { ...area },
          warningOnly: false,
          description: '',
        };
        sd.protections.push(p);
        return protectionObject(sd, p);
      },
    };
    return api;
  };

  const ruleObject = (d: RuleData) => ({
    data: d,
    getCriteriaType: () => d.type,
    getCriteriaValues: () => d.values,
    getAllowInvalid: () => d.allowInvalid,
  });

  const protectionObject = (sd: SheetData, p: ProtectionData) => {
    const api: any = {
      setWarningOnly(b: boolean) {
        hooks.write('protection.setWarningOnly');
        p.warningOnly = b;
        return api;
      },
      isWarningOnly: () => p.warningOnly,
      setDescription(s: string) {
        hooks.write('protection.setDescription');
        p.description = s;
        return api;
      },
      getDescription: () => p.description,
      getProtectionType: () => (p.scope === 'sheet' ? 'SHEET' : 'RANGE'),
      getRange: () => (p.area ? rangeObject(sd, p.area) : null),
      remove() {
        hooks.write('protection.remove');
        sd.protections = sd.protections.filter((x) => x !== p);
      },
    };
    return api;
  };

  const chartObject = (sd: SheetData, c: ChartData) => ({
    chart: c,
    getChartId: () => c.id,
    getOptions: () => ({ get: (k: string) => (k === 'title' ? c.title : (c.options[k] ?? null)) }),
    getRanges: () => c.areas.map((a) => rangeObject(data(a.sheet) ?? sd, a)),
  });

  const chartBuilder = (sd: SheetData) => {
    const c: ChartData = { id: 0, title: null, type: '', areas: [], position: null, options: {} };
    const b: any = {
      setChartType(t: string) {
        c.type = t;
        return b;
      },
      asBarChart() {
        c.type = 'BAR';
        return b;
      },
      asColumnChart() {
        c.type = 'COLUMN';
        return b;
      },
      addRange(range: { area: Area & { sheet: string } }) {
        c.areas.push({ ...range.area });
        return b;
      },
      setNumHeaders(n: number) {
        c.options.numHeaders = n;
        return b;
      },
      setPosition(row: number, col: number) {
        c.position = { row, col };
        return b;
      },
      setOption(k: string, v: unknown) {
        if (k === 'title') c.title = String(v);
        else c.options[k] = v;
        return b;
      },
      build: () => ({ built: c, sheet: sd }),
    };
    return b;
  };

  const sheetObject = (sd: SheetData): any => {
    let s = sheetObjects.get(sd);
    if (s) return s;
    s = {
      getName: () => sd.name,
      setName(name: string) {
        hooks.write('sheet.setName');
        if (name !== sd.name && data(name))
          throw gasException(`A sheet with the name "${name}" already exists.`);
        sd.name = name;
        return s;
      },
      /** 別のスプレッドシートに写す。写す先がテストダブルの別のスプレッドシート（acceptCopy を持つ）のときだけ動く */
      copyTo(target: { acceptCopy?: (from: SheetData) => unknown }) {
        hooks.touch('sheet.copyTo');
        if (hooks.failures.copyToThrowsOn() === sd.name)
          throw gasException('Service error: Spreadsheets');
        if (typeof target?.acceptCopy !== 'function' || target.acceptCopy === acceptCopy) {
          throw gasException('The target spreadsheet is invalid.');
        }
        return target.acceptCopy(sd);
      },
      getIndex: () => sheets.indexOf(sd) + 1,
      getMaxRows: () => sd.maxRows,
      getMaxColumns: () => sd.maxCols,
      getLastRow() {
        hooks.touch('sheet.getLastRow');
        return sd.lastRow();
      },
      getLastColumn() {
        hooks.touch('sheet.getLastColumn');
        return sd.lastColumn();
      },
      createTextFinder(text: string) {
        return textFinderOf(sd, { row: 1, col: 1, numRows: sd.maxRows, numCols: sd.maxCols }, text);
      },
      getRange(a: number | string, b?: number, numRows = 1, numCols = 1) {
        hooks.touch('sheet.getRange');
        if (hooks.failures.throwOnTab() === sd.name)
          throw gasException('Service error: Spreadsheets');
        let area: Area;
        if (typeof a === 'string') area = parseA1(a);
        else {
          area = { row: a, col: b as number, numRows, numCols };
          if (
            !Number.isInteger(a) ||
            !Number.isInteger(b) ||
            a < 1 ||
            (b as number) < 1 ||
            numRows < 1 ||
            numCols < 1
          ) {
            throw gasException('The coordinates or dimensions of the range are invalid.');
          }
        }
        if (
          (!area.wholeColumn && area.row + area.numRows - 1 > sd.maxRows) ||
          area.col + area.numCols - 1 > sd.maxCols
        ) {
          throw gasException('The coordinates or dimensions of the range are invalid.');
        }
        if (hooks.failures.rangeThrowsColumn() === area.col)
          throw gasException('Service error: Spreadsheets');
        return rangeObject(sd, area);
      },
      hideSheet() {
        hooks.write('sheet.hideSheet');
        sd.hidden = true;
        return s;
      },
      showSheet() {
        hooks.write('sheet.showSheet');
        sd.hidden = false;
        return s;
      },
      isSheetHidden: () => sd.hidden,
      setTabColor(color: string | null) {
        hooks.write('sheet.setTabColor');
        sd.tabColor = color;
        return s;
      },
      getTabColor: () => sd.tabColor,
      hideColumns(col: number, n = 1) {
        hooks.write('sheet.hideColumns');
        for (let c = col; c < col + n; c++) sd.hiddenColumns.add(c);
      },
      isColumnHiddenByUser: (col: number) => sd.hiddenColumns.has(col),
      setFrozenRows() {
        hooks.write('sheet.setFrozenRows');
      },
      deleteRow(row: number) {
        hooks.write('sheet.deleteRow');
        sd.maxRows -= 1;
        for (const m of [
          sd.values,
          sd.formulas,
          sd.formats,
          sd.backgrounds,
          sd.notes,
          sd.validations,
        ])
          m.shiftRows(row, 1);
      },
      deleteRows(row: number, howMany: number) {
        hooks.write('sheet.deleteRows');
        if (hooks.failures.throwOnTab() === sd.name)
          throw gasException('Service error: Spreadsheets');
        hooks.event(`sheet:${sd.name}:deleteRows:${row}:${howMany}`);
        if (!Number.isInteger(row) || !Number.isInteger(howMany) || row < 1 || howMany < 1) {
          throw gasException('The coordinates or dimensions of the range are invalid.');
        }
        sd.maxRows -= howMany;
        for (const m of [
          sd.values,
          sd.formulas,
          sd.formats,
          sd.backgrounds,
          sd.notes,
          sd.validations,
        ])
          m.shiftRows(row, howMany);
      },
      insertRowsAfter(after: number, howMany: number) {
        hooks.write('sheet.insertRowsAfter');
        if (hooks.failures.throwOnTab() === sd.name)
          throw gasException('Service error: Spreadsheets');
        hooks.event(`sheet:${sd.name}:insertRowsAfter:${after}:${howMany}`);
        if (!Number.isInteger(after) || !Number.isInteger(howMany) || after < 0 || howMany < 1) {
          throw gasException('The coordinates or dimensions of the range are invalid.');
        }
        sd.maxRows += howMany;
        for (const m of [
          sd.values,
          sd.formulas,
          sd.formats,
          sd.backgrounds,
          sd.notes,
          sd.validations,
        ])
          m.insertRowsAfter(after, howMany);
      },
      insertColumnsAfter(after: number, howMany: number) {
        hooks.write('sheet.insertColumnsAfter');
        if (hooks.failures.throwOnTab() === sd.name)
          throw gasException('Service error: Spreadsheets');
        hooks.event(`sheet:${sd.name}:insertColumnsAfter:${after}:${howMany}`);
        if (!Number.isInteger(after) || !Number.isInteger(howMany) || after < 0 || howMany < 1) {
          throw gasException('The coordinates or dimensions of the range are invalid.');
        }
        sd.maxCols += howMany;
        for (const m of [
          sd.values,
          sd.formulas,
          sd.formats,
          sd.backgrounds,
          sd.notes,
          sd.validations,
        ])
          m.insertColumnsAfter(after, howMany);
      },
      deleteColumn(col: number) {
        hooks.write('sheet.deleteColumn');
        hooks.event(`sheet:${sd.name}:deleteColumn:${col}`);
        for (const m of [
          sd.values,
          sd.formulas,
          sd.formats,
          sd.backgrounds,
          sd.notes,
          sd.validations,
        ])
          m.shiftCols(col, 1);
      },
      /** 列 col から数だけの列を消し、右の列を左へ詰め、列数を減らす（T4-7。#32。「_コード の列を消した」状態を作る）。すべての列を消すと例外 */
      deleteColumns(col: number, howMany: number) {
        hooks.write('sheet.deleteColumns');
        if (!Number.isInteger(col) || !Number.isInteger(howMany) || col < 1 || howMany < 1) {
          throw gasException('The coordinates or dimensions of the range are invalid.');
        }
        if (col + howMany - 1 > sd.maxCols) {
          throw gasException('The coordinates or dimensions of the range are invalid.');
        }
        if (howMany >= sd.maxCols) {
          throw gasException("You can't delete all the columns on the sheet.");
        }
        for (const m of [
          sd.values,
          sd.formulas,
          sd.formats,
          sd.backgrounds,
          sd.notes,
          sd.validations,
        ])
          m.shiftCols(col, howMany);
        sd.maxCols -= howMany;
      },
      protect() {
        hooks.write('sheet.protect');
        const p: ProtectionData = {
          scope: 'sheet',
          area: null,
          warningOnly: false,
          description: '',
        };
        sd.protections.push(p);
        return protectionObject(sd, p);
      },
      getProtections(type: string) {
        hooks.touch('sheet.getProtections');
        return sd.protections
          .filter((p) => (p.scope === 'sheet' ? 'SHEET' : 'RANGE') === type)
          .map((p) => protectionObject(sd, p));
      },
      getConditionalFormatRules() {
        hooks.touch('sheet.getConditionalFormatRules');
        return sd.rules.map((r) => ({ rule: r }));
      },
      setConditionalFormatRules(rules: { rule: ConditionalRuleData }[]) {
        hooks.write('sheet.setConditionalFormatRules');
        sd.rules = rules.map((r) => r.rule);
      },
      newChart: () => chartBuilder(sd),
      insertChart(built: { built: ChartData }) {
        hooks.write('sheet.insertChart');
        sd.charts.push({ ...built.built, id: nextChartId++ });
      },
      getCharts() {
        hooks.touch('sheet.getCharts');
        return sd.charts.map((c) => chartObject(sd, c));
      },
      removeChart(chart: { chart: ChartData }) {
        hooks.write('sheet.removeChart');
        sd.charts = sd.charts.filter((c) => c !== chart.chart);
      },
    };
    sheetObjects.set(sd, s);
    return s;
  };

  const ruleBuilder = () => {
    const d: RuleData = { type: 'CHECKBOX', values: [], allowInvalid: true };
    const b: any = {
      requireCheckbox() {
        d.type = 'CHECKBOX';
        return b;
      },
      requireValueInList(values: unknown[]) {
        d.type = 'VALUE_IN_LIST';
        d.values = [...values];
        return b;
      },
      requireValueInRange(range: { area: Area & { sheet: string } }) {
        d.type = 'VALUE_IN_RANGE';
        d.values = [{ ...range.area }];
        return b;
      },
      requireNumberBetween(from: number, to: number) {
        d.type = 'NUMBER_BETWEEN';
        d.values = [from, to];
        return b;
      },
      setAllowInvalid(v: boolean) {
        d.allowInvalid = v;
        return b;
      },
      setHelpText: () => b,
      build: () => ruleObject({ ...d, values: [...d.values] }),
    };
    return b;
  };

  const conditionalRuleBuilder = () => {
    const d: ConditionalRuleData = { kind: 'EMPTY', formula: null, background: '', areas: [] };
    const b: any = {
      whenFormulaSatisfied(f: string) {
        d.kind = 'FORMULA';
        d.formula = f;
        return b;
      },
      whenCellEmpty() {
        d.kind = 'EMPTY';
        return b;
      },
      setBackground(color: string) {
        d.background = color;
        return b;
      },
      setRanges(ranges: { area: Area & { sheet: string } }[]) {
        d.areas = ranges.map((r) => ({ ...r.area }));
        return b;
      },
      build: () => ({ rule: { ...d, areas: [...d.areas] } }),
    };
    return b;
  };

  /** 別のスプレッドシートのタブを、「Copy of 元の名前」のタブとして写す（テストダブルだけの入口。copyTo が呼ぶ） */
  const acceptCopy = (from: SheetData) => {
    const name = `Copy of ${from.name}`;
    hooks.write(`copySheet:${name}`);
    hooks.event(`copySheet:${name}`);
    if (data(name)) throw gasException(`A sheet with the name "${name}" already exists.`);
    const sd = new SheetData(name);
    sd.maxRows = from.maxRows;
    sd.maxCols = from.maxCols;
    for (const [k, v] of from.values.map) sd.values.map.set(k, v);
    for (const [k, v] of from.formulas.map) sd.formulas.map.set(k, v);
    for (const [k, v] of from.formats.map) sd.formats.map.set(k, v);
    for (const [k, v] of from.backgrounds.map) sd.backgrounds.map.set(k, v);
    for (const [k, v] of from.notes.map) sd.notes.map.set(k, v);
    for (const [k, v] of from.validations.map) sd.validations.map.set(k, v);
    sd.hiddenColumns = new Set(from.hiddenColumns);
    sheets.push(sd);
    return sheetObject(sd);
  };

  const spreadsheetApi = (extra: Record<string, unknown>) => ({
    ...extra,
    acceptCopy,
    getId: () => spreadsheetId,
    getSheetByName(name: string) {
      hooks.touch(`getSheetByName:${name}`);
      if (hooks.failures.getSheetByNameThrows()) throw gasException('Service error: Spreadsheets');
      const sd = data(name);
      return sd ? sheetObject(sd) : null;
    },
    getSheets() {
      hooks.touch('getSheets');
      return sheets.map(sheetObject);
    },
    insertSheet(name: string, index?: number) {
      hooks.write(`insertSheet:${name}`);
      hooks.event(`insertSheet:${name}`);
      if (data(name)) throw gasException(`A sheet with the name "${name}" already exists.`);
      if (!Number.isInteger(index) || (index as number) < 0 || (index as number) > sheets.length) {
        throw gasException('The sheet position is required, from 0 to the number of sheets.');
      }
      const sd = new SheetData(name);
      sheets.splice(index as number, 0, sd);
      return sheetObject(sd);
    },
    deleteSheet(sheet: { getName(): string }) {
      hooks.write(`deleteSheet:${sheet.getName()}`);
      hooks.event(`deleteSheet:${sheet.getName()}`);
      const sd = data(sheet.getName());
      if (!sd) throw gasException('The sheet does not exist.');
      if (sheets.length === 1)
        throw gasException('Those sheets cannot be deleted as at least one sheet must remain.');
      sheets.splice(sheets.indexOf(sd), 1);
    },
  });

  // ---- 準備の補助と、テストが見る取り出し口（テストダブルだけ。記録に残らない） ----
  const view = (name: string) => {
    const sd = data(name);
    if (!sd) return null;
    const cellValue = (r: number, c: number) => sd.values.get(r, c);
    const display = (r: number, c: number) => {
      if (sd.formulas.get(r, c) !== undefined) return '#FORMULA';
      const v = sd.values.get(r, c);
      return displayOf(v ?? (sd.validations.get(r, c)?.type === 'CHECKBOX' ? false : ''));
    };
    return {
      name,
      hidden: sd.hidden,
      tabColor: sd.tabColor,
      hiddenColumns: [...sd.hiddenColumns].sort((a, b) => a - b),
      protections: sd.protections.map((p) => ({ ...p, area: p.area && { ...p.area } })),
      rules: sd.rules.map((r) => ({ ...r, areas: r.areas.map((a) => ({ ...a })) })),
      charts: sd.charts.map((c) => ({ ...c, areas: c.areas.map((a) => ({ ...a })) })),
      lastRow: () => sd.lastRow(),
      value: cellValue,
      display,
      formula: (r: number, c: number) => sd.formulas.get(r, c) ?? '',
      numberFormat: (r: number, c: number) => sd.formats.get(r, c) ?? '',
      background: (r: number, c: number) => sd.backgrounds.get(r, c) ?? '',
      note: (r: number, c: number) => sd.notes.get(r, c) ?? '',
      /** 行 r の表示の文字を、1列目から n 列 */
      displayRow: (r: number, n: number) => Array.from({ length: n }, (_, i) => display(r, i + 1)),
      /** 列 c の表示の文字を、1行目から n 行 */
      displayColumn: (c: number, n: number) =>
        Array.from({ length: n }, (_, i) => display(i + 1, c)),
      validation(r: number, c: number) {
        const d = sd.validations.get(r, c);
        if (!d) return null;
        const first = d.values[0] as (Area & { sheet: string }) | undefined;
        return {
          type: d.type,
          allowInvalid: d.allowInvalid,
          values: d.values,
          listColumn:
            d.type === 'VALUE_IN_RANGE' && first ? { sheet: first.sheet, column: first.col } : null,
        };
      },
      /** 警告つきの保護が (r, c) を覆うか */
      isProtected: (r: number, c: number, warningOnly = true) =>
        sd.protections.some(
          (p) =>
            p.warningOnly === warningOnly &&
            (p.scope === 'sheet' ||
              (p.area !== null &&
                r >= p.area.row &&
                r < p.area.row + p.area.numRows &&
                c >= p.area.col &&
                c < p.area.col + p.area.numCols)),
        ),
    };
  };

  const snapshot = (exclude: readonly string[] = []) =>
    JSON.parse(
      JSON.stringify(
        sheets
          .filter((s) => !exclude.includes(s.name))
          .map((s) => ({
            name: s.name,
            hidden: s.hidden,
            tabColor: s.tabColor,
            values: s.values.runs(),
            formulas: s.formulas.runs(),
            formats: s.formats.runs(),
            backgrounds: s.backgrounds.runs(),
            notes: s.notes.runs(),
            validations: s.validations.runs(),
            hiddenColumns: [...s.hiddenColumns].sort((a, b) => a - b),
            protections: s.protections,
            rules: s.rules,
            charts: s.charts,
          })),
      ),
    ) as unknown[];

  return {
    spreadsheetApi,
    sheetNames: () => sheets.map((s) => s.name),
    has: (name: string) => data(name) !== null,
    sheetObjectOf: (name: string) => {
      const sd = data(name);
      return sd ? sheetObject(sd) : null;
    },
    /** 準備の補助。記録に残らない */
    addTab(name: string, rows: unknown[][] = []) {
      if (data(name)) throw new Error(`tab exists: ${name}`);
      const sd = new SheetData(name);
      sheets.push(sd);
      rows.forEach((r, i) => r.forEach((v, j) => v !== '' && sd.values.set(i + 1, j + 1, v)));
    },
    removeTab(name: string) {
      const sd = data(name);
      if (sd) sheets.splice(sheets.indexOf(sd), 1);
    },
    /** 直接置く（_コード の準備の補助用）。数式にも ' にも解釈しない */
    putCell(name: string, r: number, c: number, v: unknown) {
      const sd = data(name)!;
      if (v === '' || v === undefined) sd.values.delete(r, c);
      else sd.values.set(r, c, v);
    },
    cellOf: (name: string, r: number, c: number): unknown => data(name)?.values.get(r, c) ?? '',
    rowCount: (name: string) => data(name)?.lastRow() ?? 0,
    view,
    snapshot,
    newValidationRule: ruleBuilder,
    newConditionalFormatRule: conditionalRuleBuilder,
  };
}
