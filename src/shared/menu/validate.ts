// 公開時の検証と管理画面の保存前の検証（T3-3。#18。docs/to-be/spec/validation.md §1、§2）。
// どんな入力でも例外を出さず、誤りの一覧を返す。タブの名前、列の見出し、設定名は schema.ts の定義から取る。
import {
  FILTER_BUILTIN_TARGETS,
  ID_FORMAT,
  ID_PREFIXES,
  MENU_TABS,
  SETTING_ROWS,
  SORT_BUILTIN_TARGETS,
  TABS,
  VALIDATED_TABS,
  normalizeHeader,
  type IdTab,
  type MenuTabKey,
} from '../../server/sheets/schema';
import { ADDED_ICON_LIMITS, ADDED_ICON_PREFIX, checkIconImage } from '../added-icons';
import { receptionFits, receptionTooLongError } from '../reception';
import type { DisplayLabel, ItemKindLabel, Reception, ValidationError } from '../types';
import { calledOf, isDisplayRow, rowHead, rowTarget, screenTarget, settingOf } from './error-texts';
import { parseItemValues } from './item-values';
import { settingRowsByName } from './settings';
import type { ItemSheetRow, MenuSheets, ProductSheetRow, SheetRows } from './types';

// ---------------------------------------------------------------------------
// 定義の引き当て
// ---------------------------------------------------------------------------

type Key = Exclude<MenuTabKey, 'customers'>;

const tabDef = (key: MenuTabKey) => {
  const def = TABS.find((t) => t.name === MENU_TABS[key]);
  if (!def) throw new Error(`構成の定義にタブ ${key} がない`);
  return def;
};

/** 列の見出し。行の型の欄名（field）から定義を引く。 */
const head = (key: MenuTabKey, field: string): string => {
  const c = tabDef(key).columns.find((x) => x.field === field);
  if (!c) throw new Error(`タブ ${key} に欄 ${field} の列がない`);
  return c.header;
};

/** プルダウンの値の候補（定義の入力規則から）。 */
const dropdownValues = (key: MenuTabKey, field: string): readonly string[] => {
  const c = tabDef(key).columns.find((x) => x.field === field);
  const v = c?.validation;
  if (v?.type === 'dropdown' && v.source.kind === 'values') return v.source.values;
  return [];
};

const SCALE: ItemKindLabel = '段階評価';
const SINGLE: ItemKindLabel = '選択式（単一選択）';
const MULTI: ItemKindLabel = '選択式（複数選択）';
const FLAG: ItemKindLabel = '有無';
const SCALE_DISPLAYS: readonly DisplayLabel[] = ['ドット', '豆アイコン', 'バー'];
const CHOICE_DISPLAYS: readonly DisplayLabel[] = ['チップ'];

const ITEM_KINDS = dropdownValues('items', 'kind');
const SORT_DIRECTIONS = dropdownValues('sorts', 'direction');
/** 並べ替えの組み込みの対象の先頭（おすすめ順。向きを判定しない）。 */
const RECOMMENDED = SORT_BUILTIN_TARGETS[0];
const ID_TABS: readonly (readonly [Key, IdTab])[] = (
  [
    'products',
    'categories',
    'deliveries',
    'orderChoices',
    'addedIcons',
    'items',
    'bands',
    'filters',
    'sorts',
  ] as const
).map((k) => [k, MENU_TABS[k] as IdTab] as const);

// ---------------------------------------------------------------------------
// 値の読み方
// ---------------------------------------------------------------------------

/** 文字の欄の前後の空白（全角を含む）を取り除く。文字でない値は文字に直す。 */
function str(v: unknown): string {
  if (v === null || v === undefined) return '';
  try {
    return normalizeHeader(typeof v === 'string' ? v : String(v));
  } catch {
    return '';
  }
}

const isBlank = (v: unknown): boolean => v === null || v === undefined || str(v) === '';
const isInt = (v: unknown, min: number, max = Number.POSITIVE_INFINITY): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** 行の番号の昇順の読み方。 */
function each<R>(sheet: SheetRows<R> | undefined, cb: (row: R, n: number) => void): void {
  const rows = sheet?.rows ?? [];
  rows.forEach((r, i) => cb(r, sheet?.rowNumbers[i] ?? i + 2));
}

/** 重なる行の番号を「3行目と5行目」「2行目、3行目と5行目」の形にする。 */
function joinRows(rows: readonly number[]): string {
  const t = rows.map((r) => `${r}行目`);
  const last = t[t.length - 1] ?? '';
  return t.length <= 1 ? last : `${t.slice(0, -1).join('、')}と${last}`;
}

// ---------------------------------------------------------------------------
// 誤りの集め方と並び（validation.md §1.3）
// ---------------------------------------------------------------------------

type Entry = { error: ValidationError; tab: number; first: number; col: number; seq: number };
type Place = readonly [row: number, rowId: string | null];
/** 管理画面に出す文言（validation.md §1.4）。 */
type ScreenTexts = Pick<ValidationError, 'setting' | 'target' | 'content'>;
/** 1行の誤りの行。 */
type RowSubject = {
  key: Key;
  row: number;
  id: string | null;
  name: unknown;
  /** 区分けの行の項目名。 */
  item?: unknown;
};

/** 表示設定のタブの行の content。message から行の番号を除き、区分けには項目名を添える。 */
function displayContent(at: RowSubject, body: string): string {
  const head = rowHead(MENU_TABS[at.key], at.row, str(at.name)).replace(` ${at.row}行目`, '');
  const item = str(at.item) === '' ? '' : `（${str(at.item)}）`;
  const joint = str(at.name) === '' && !body.startsWith('の') ? 'の' : '';
  return `${head}${item}${joint}${body}`;
}

class Collector {
  private entries: Entry[] = [];

  /**
   * 1行の誤り。文言は `{タブ} {行}行目『{行の名前}』{body}`（行の名前が空なら `{タブ} {行}行目 {body}`）。
   * content は、管理画面に出す内容の文が body と違うときだけ渡す。sheetOnly は、シートで直す誤り（content を message と同じにして、行の番号を残す）。
   */
  row(
    at: RowSubject,
    column: string,
    body: string,
    options: { itemId?: string; content?: string; sheetOnly?: boolean } = {},
  ): void {
    const tab = MENU_TABS[at.key];
    const name = str(at.name);
    const message = `${rowHead(tab, at.row, name)}${name === '' ? ' ' : ''}${body}`;
    // 助詞の「の」で始まる文は設定だけ。ほかのタブの「の」は、オーナーが付けた項目名の1文字目であり得る
    const plain = at.key === 'settings' ? body.replace(/^の/, '') : body;
    const content = isDisplayRow(tab, column) ? displayContent(at, body) : plain;
    this.push(
      at.key,
      [[at.row, at.id]],
      column,
      message,
      {
        ...(at.key === 'settings' ? settingOf(name) : {}),
        target: rowTarget(tab, name, column),
        content: options.sheetOnly ? message : (options.content ?? content),
      },
      options.itemId,
    );
  }

  /** 複数の行にまたがる誤り。 */
  rows(
    key: Key,
    places: readonly Place[],
    column: string,
    message: string,
    screen: ScreenTexts,
  ): void {
    this.push(key, places, column, message, screen);
  }

  /** タブ全体の誤り。content は message と同じ。 */
  tab(key: Key, message: string, settingName?: string): void {
    this.push(key, [], null, message, {
      ...(settingName === undefined ? {} : settingOf(settingName)),
      target: screenTarget(MENU_TABS[key], settingName),
      content: message,
    });
  }

  private push(
    key: Key,
    places: readonly Place[],
    column: string | null,
    message: string,
    screen: ScreenTexts,
    itemId?: string,
  ): void {
    const sorted = [...places].sort((a, b) => a[0] - b[0]);
    const error: ValidationError = {
      tab: MENU_TABS[key],
      places: sorted.map(([row, rowId]) => ({ row, rowId })),
      column,
      ...(itemId === undefined ? {} : { itemId }),
      message,
      ...screen,
    };
    const col =
      column === null
        ? 0
        : Math.max(
            0,
            tabDef(key).columns.findIndex((c) => c.header === column),
          );
    this.entries.push({
      error,
      tab: VALIDATED_TABS.indexOf(MENU_TABS[key]),
      first: sorted[0]?.[0] ?? -1,
      col,
      seq: this.entries.length,
    });
  }

  result(): ValidationError[] {
    return [...this.entries]
      .sort((a, b) => a.tab - b.tab || a.first - b.first || a.col - b.col || a.seq - b.seq)
      .map((e) => e.error);
  }
}

const idOf = (v: unknown): string | null => (isBlank(v) ? null : str(v));

// ---------------------------------------------------------------------------
// 項目タブの読み解き（参照先の項目を1つに決められるか）
// ---------------------------------------------------------------------------

type ItemInfo = {
  row: number;
  item: ItemSheetRow;
  id: string;
  name: string;
  kind: string;
  /** 種類が空か候補にない、項目名が空、ID が重なる、項目名が重なるとき、その項目に依存する規則を判定しない。 */
  ambiguous: boolean;
  /** 段階の数が3〜10の整数のとき、その数。 */
  levels: number | null;
};

function readItems(sheets: MenuSheets): ItemInfo[] {
  const infos: ItemInfo[] = [];
  each(sheets.items, (item, row) =>
    infos.push({
      row,
      item,
      id: str(item.id),
      name: str(item.name),
      kind: str(item.kind),
      ambiguous: false,
      levels: isInt(item.levels, 3, 10) ? item.levels : null,
    }),
  );
  const count = (pick: (i: ItemInfo) => string, v: string) =>
    v === '' ? 0 : infos.filter((i) => pick(i) === v).length;
  for (const i of infos) {
    i.ambiguous =
      i.name === '' ||
      !ITEM_KINDS.includes(i.kind) ||
      count((x) => x.id, i.id) > 1 ||
      count((x) => x.name, i.name) > 1;
  }
  return infos.sort((a, b) => a.row - b.row);
}

type Resolved = { state: 'absent' } | { state: 'ambiguous' } | { state: 'item'; info: ItemInfo };

// ---------------------------------------------------------------------------
// 検証
// ---------------------------------------------------------------------------

export function validateMenu(sheets: MenuSheets): ValidationError[] {
  const out = new Collector();
  const items = readItems(sheets);

  const resolve = (name: string): Resolved => {
    const found = items.filter((i) => i.name === name);
    const first = found[0];
    if (!first) return { state: 'absent' };
    if (found.length > 1 || first.ambiguous) return { state: 'ambiguous' };
    return { state: 'item', info: first };
  };

  const iconCandidates = [
    ...(sheets.iconCandidates ?? []),
    ...sheets.addedIcons.rows.map((r) => str(r.name)).filter((n) => n !== ''),
  ];
  checkCategoriesAndDeliveries(out, sheets, iconCandidates);
  checkOrderChoices(out, sheets);
  checkAddedIcons(out, sheets);
  checkProducts(out, sheets, items, iconCandidates);
  checkItems(out, items);
  checkBands(out, sheets, resolve);
  checkFiltersAndSorts(out, sheets, items, resolve);
  checkOptions(out, sheets);
  checkTexts(out, sheets);
  checkSettings(out, sheets);
  checkReceptionLength(out, sheets);
  checkZero(out, sheets);
  checkIdsAndNames(out, sheets);
  return out.result();
}

// --- カテゴリと受け取り方法 ---

function checkCategoriesAndDeliveries(
  out: Collector,
  sheets: MenuSheets,
  iconCandidates: readonly string[],
): void {
  each(sheets.categories, (c, row) => {
    const at: RowSubject = { key: 'categories', row, id: idOf(c.id), name: c.name };
    if (isBlank(c.name))
      out.row(at, head('categories', 'name'), `${head('categories', 'name')}が空です`);
    const price = head('categories', 'price100g');
    if (isBlank(c.price100g)) out.row(at, price, `${price}が空です`);
    else if (!isInt(c.price100g, 0)) out.row(at, price, `${price}が0以上の整数ではありません`);
    checkIcon(out, iconCandidates, at, c.icon);
  });
  each(sheets.deliveries, (d, row) => {
    const at: RowSubject = { key: 'deliveries', row, id: idOf(d.id), name: d.name };
    const name = head('deliveries', 'name');
    if (isBlank(d.name)) out.row(at, name, `${name}が空です`);
    const fee = head('deliveries', 'fee');
    if (isBlank(d.fee)) out.row(at, fee, `${fee}が空です`);
    else if (!isInt(d.fee, 0)) out.row(at, fee, `${fee}が0以上の整数ではありません`);
    // 空は条件なし、0 は常に送料無料
    const free = head('deliveries', 'freeShippingFrom');
    if (!isBlank(d.freeShippingFrom) && !isInt(d.freeShippingFrom, 0))
      out.row(at, free, `${free}が0以上の整数ではありません`);
  });
}

// --- 注文時の選択肢 ---

function checkOrderChoices(out: Collector, sheets: MenuSheets): void {
  const key: Key = 'orderChoices';
  const nameH = head(key, 'name');
  const valueH = head(key, 'value');
  const feeH = head(key, 'fee');
  const byCandidate = new Map<string, { row: number; id: string | null }[]>();
  each(sheets.orderChoices, (c, row) => {
    const at: RowSubject = { key, row, id: idOf(c.id), name: c.name };
    if (isBlank(c.name)) out.row(at, nameH, `${nameH}が空です`);
    if (isBlank(c.value)) out.row(at, valueH, `${valueH}が空です`);
    if (!isBlank(c.fee) && !isInt(c.fee, 0))
      out.row(at, feeH, `${feeH}が0以上の整数ではありません`);
    if (!isBlank(c.name) && !isBlank(c.value)) {
      const k = `${str(c.name)}\u0000${str(c.value)}`;
      byCandidate.set(k, [...(byCandidate.get(k) ?? []), { row, id: idOf(c.id) }]);
    }
  });
  const nameOf = new Map<number, string>();
  each(sheets.orderChoices, (c, row) => nameOf.set(row, str(c.name)));
  const valueOf = new Map<number, string>();
  each(sheets.orderChoices, (c, row) => valueOf.set(row, str(c.value)));
  for (const group of byCandidate.values()) {
    if (group.length < 2) continue;
    const first = group[0]?.row ?? 0;
    const name = nameOf.get(first) ?? '';
    const duplicated = `${valueH}『${valueOf.get(first)}』が重なっています`;
    out.rows(
      key,
      group.map((g): Place => [g.row, g.id]),
      valueH,
      `${MENU_TABS[key]} ${joinRows(group.map((g) => g.row))}の『${name}』の${duplicated}`,
      { target: rowTarget(MENU_TABS[key], name, valueH), content: duplicated },
    );
  }
}

// --- 足したアイコン ---

function checkAddedIcons(out: Collector, sheets: MenuSheets): void {
  const key: Key = 'addedIcons';
  const nameH = head(key, 'name');
  const imageH = head(key, 'image');
  const rows: { row: number; id: string | null; name: string; image: string }[] = [];
  each(sheets.addedIcons, (r, row) => {
    const name = str(r.name);
    const image = str(r.image);
    rows.push({ row, id: idOf(r.id), name, image });
    const at: RowSubject = { key, row, id: idOf(r.id), name: r.name };
    if (name === '' || name === ADDED_ICON_PREFIX) out.row(at, nameH, `${nameH}が空です`);
    else if (!name.startsWith(ADDED_ICON_PREFIX))
      out.row(
        at,
        nameH,
        `${nameH}の頭が『${ADDED_ICON_PREFIX}』ではありません。${nameH}を『${ADDED_ICON_PREFIX}』から始めてください`,
      );
    if (image === '') out.row(at, imageH, `${imageH}が空です`);
    else {
      const check = checkIconImage(image);
      if (check === 'badFormat')
        out.row(
          at,
          imageH,
          `${imageH}の形が正しくありません。管理画面でアイコンを追加し直してください`,
        );
      else if (check === 'tooLong')
        out.row(
          at,
          imageH,
          `${imageH}のデータが大きすぎます。もっと小さい画像で、追加し直してください`,
        );
    }
  });
  // 数の上限。上限を超えた行を1行ずつ知らせる
  rows.slice(ADDED_ICON_LIMITS.count).forEach((r) => {
    out.row(
      { key, ...r },
      nameH,
      `足したアイコンの上限（${ADDED_ICON_LIMITS.count}個）を超えています。使っていないアイコンを消してください`,
    );
  });
  // Catalog に入る足したアイコンの字数の合計。形か字数の誤りがある画像と、名前が重なる画像は数えない
  const used = new Set<string>();
  each(sheets.products, (p) => {
    if (p.visible) used.add(str(p.icon));
  });
  each(sheets.categories, (c) => used.add(str(c.icon)));
  const count = (n: string) => rows.filter((r) => r.name === n).length;
  const counted = rows.filter(
    (r) => used.has(r.name) && count(r.name) === 1 && checkIconImage(r.image) === 'ok',
  );
  const total = counted.reduce((sum, r) => sum + r.image.length, 0);
  if (total > ADDED_ICON_LIMITS.totalChars) {
    // 大きい順（同じ字数は行の順）に3つまで、オーナーが減らすアイコンを選べるよう名前を示す
    const biggest = [...counted]
      .sort((a, b) => b.image.length - a.image.length || a.row - b.row)
      .slice(0, 3)
      .map((r) => `『${r.name}』`)
      .join('');
    out.tab(
      key,
      `使っている足したアイコンの画像の合計が大きすぎます（大きい順に${biggest}）。豆とカテゴリで使うアイコンを減らすか、画像を小さいものに差し替えてください`,
    );
  }
}

function checkIcon(
  out: Collector,
  candidates: readonly string[],
  at: RowSubject,
  icon: unknown,
): void {
  if (isBlank(icon) || candidates.includes(str(icon))) return;
  const h = head(at.key, 'icon');
  out.row(at, h, `${h}『${str(icon)}』が一覧にありません`);
}

// --- 豆 ---

function checkProducts(
  out: Collector,
  sheets: MenuSheets,
  items: ItemInfo[],
  iconCandidates: readonly string[],
): void {
  const key: Key = 'products';
  const valuesColumn = head(key, 'values');
  const categoryNames = new Set(sheets.categories.rows.map((c) => str(c.name)));
  const called = calledOf(MENU_TABS.categories);
  each(sheets.products, (p, row) => {
    const at: RowSubject = { key, row, id: idOf(p.id), name: p.name };
    const nameH = head(key, 'name');
    if (isBlank(p.name)) out.row(at, nameH, `${nameH}が空です`);
    const catH = head(key, 'category');
    const category = str(p.category);
    if (category === '') out.row(at, catH, `${catH}が空です`, { content: `${called}が空です` });
    else if (!categoryNames.has(category)) {
      out.row(at, catH, `${catH}『${category}』が${MENU_TABS.categories}タブにありません`, {
        content: `${called}『${category}』がありません`,
      });
    }
    checkIcon(out, iconCandidates, at, p.icon);
    const priceH = head(key, 'price100g');
    if (!isBlank(p.price100g) && !isInt(p.price100g, 0)) {
      out.row(at, priceH, `${priceH}が0以上の整数ではありません`);
    }
    checkItemValues(out, sheets, items, at, valuesColumn, p);
  });
}

function checkItemValues(
  out: Collector,
  sheets: MenuSheets,
  items: ItemInfo[],
  at: RowSubject,
  column: string,
  product: ProductSheetRow,
): void {
  const text: unknown = product.valuesText;
  const parsed = parseItemValues(typeof text === 'string' ? text : '');
  if (!parsed.ok) {
    out.row(at, column, `${column}が JSON の形になっていません`, { sheetOnly: true });
    return;
  }
  // 非表示の豆は、項目の値の規則の対象外（validation.md §2.1）
  if (!product.visible) return;
  const values = parsed.values;
  for (const info of items) {
    if (info.ambiguous) continue;
    const name = info.name;
    if (info.id === '') {
      // ID を振っていない段階評価の項目は、どの豆にもキーがないので、値がないとして誤りにする（itemId はない）
      if (info.kind === SCALE) out.row(at, column, `${name}が空です`);
      continue;
    }
    const value = Object.prototype.hasOwnProperty.call(values, info.id)
      ? values[info.id]
      : undefined;
    const empty = value === undefined || value === null;
    const add = (body: string) => out.row(at, column, body, { itemId: info.id });
    if (info.kind === SCALE) {
      if (empty) add(`${name}が空です`);
      else if (info.levels !== null && !isInt(value, 1, info.levels)) {
        add(`${name}が1〜${info.levels}の整数ではありません`);
      }
    } else if (info.kind === SINGLE || info.kind === MULTI) {
      if (empty) continue;
      if (!Array.isArray(value) || !value.every((v) => typeof v === 'string')) {
        add(`${name}が文字の配列ではありません`);
        continue;
      }
      const candidates = new Set(
        sheets.options
          .filter((c) => str(c.item) === name)
          .flatMap((c) => c.options.map((o) => str(o.value))),
      );
      const unknown = [...new Set((value as string[]).map(str).filter((v) => !candidates.has(v)))];
      if (unknown.length > 0) {
        add(`${name}に候補にない値${unknown.map((v) => `『${v}』`).join('')}があります`);
      } else if (info.kind === SINGLE && value.length >= 2) {
        add(`${name}は1つしか選べません`);
      }
    } else if (info.kind === FLAG) {
      if (!empty && typeof value !== 'boolean') add(`${name}が true か false ではありません`);
    }
  }
}

// --- 項目 ---

function checkItems(out: Collector, items: ItemInfo[]): void {
  const key: Key = 'items';
  const names = new Set(items.map((i) => i.name).filter((n) => n !== ''));
  const builtins: readonly string[] = [...FILTER_BUILTIN_TARGETS, ...SORT_BUILTIN_TARGETS];
  for (const info of items) {
    const { item, row } = info;
    const at: RowSubject = { key, row, id: idOf(item.id), name: item.name };
    const nameH = head(key, 'name');
    if (info.name === '') out.row(at, nameH, `${nameH}が空です`);
    else if (builtins.includes(info.name)) {
      out.row(at, nameH, `${nameH}が、組み込みの候補と同じです`);
    }
    const kindH = head(key, 'kind');
    if (info.kind === '') {
      out.row(at, kindH, `${kindH}が空です`);
      continue;
    }
    if (!ITEM_KINDS.includes(info.kind)) {
      out.row(at, kindH, `${kindH}『${info.kind}』は選べません`);
      continue;
    }
    const levelsH = head(key, 'levels');
    const displayH = head(key, 'display');
    const groupH = head(key, 'group');
    const display = str(item.display);
    if (info.kind === SCALE) {
      if (isBlank(item.levels)) out.row(at, levelsH, `${levelsH}が空です`);
      else if (info.levels === null) {
        out.row(at, levelsH, `${levelsH}が3〜10の整数ではありません`);
      }
    }
    if (info.kind === SCALE || info.kind === SINGLE || info.kind === MULTI) {
      const allowed: readonly string[] = info.kind === SCALE ? SCALE_DISPLAYS : CHOICE_DISPLAYS;
      if (display === '') out.row(at, displayH, `${displayH}が空です`);
      else if (!allowed.includes(display)) {
        out.row(at, displayH, `${displayH}『${display}』は種類に使えません`);
      }
    }
    const group = str(item.group);
    if (group !== '') {
      if (info.kind !== SCALE) {
        out.row(at, groupH, `段階評価でない項目に${groupH}『${group}』があります`);
      } else if (names.has(group)) {
        out.row(at, groupH, `${groupH}『${group}』が、項目名と同じです`);
      } else if (builtins.includes(group)) {
        out.row(at, groupH, `${groupH}『${group}』が、組み込みの候補と同じです`);
      }
    }
  }
}

// --- 区分け ---

function checkBands(out: Collector, sheets: MenuSheets, resolve: (name: string) => Resolved): void {
  const key: Key = 'bands';
  each(sheets.bands, (b, row) => {
    const at: RowSubject = { key, row, id: idOf(b.id), name: b.name, item: b.item };
    const itemH = head(key, 'item');
    const fromH = head(key, 'from');
    const toH = head(key, 'to');
    const itemName = str(b.item);
    if (itemName === '') out.row(at, itemH, `${itemH}が空です`);
    if (isBlank(b.name)) out.row(at, head(key, 'name'), `${head(key, 'name')}が空です`);
    if (isBlank(b.from)) out.row(at, fromH, `の「${fromH}」が空です`);
    if (isBlank(b.to)) out.row(at, toH, `の「${toH}」が空です`);
    if (itemName === '') return;
    const r = resolve(itemName);
    if (r.state === 'ambiguous') return;
    if (r.state === 'absent' || r.info.kind !== SCALE) {
      out.row(at, itemH, `${itemH}『${itemName}』は段階評価の項目ではありません`);
      return;
    }
    const levels = r.info.levels;
    if (levels === null) return;
    const rangeOk = (v: unknown) => isInt(v, 1, levels);
    if (!isBlank(b.from) && !rangeOk(b.from)) {
      out.row(at, fromH, `の「${fromH}」が1〜${levels}の整数ではありません`);
    }
    if (!isBlank(b.to) && !rangeOk(b.to)) {
      out.row(at, toH, `の「${toH}」が1〜${levels}の整数ではありません`);
    }
    if (rangeOk(b.from) && rangeOk(b.to) && (b.from as number) > (b.to as number)) {
      out.row(at, fromH, `の「${fromH}」が「${toH}」より大きいです`);
    }
  });
}

// --- 絞り込みと並べ替え ---

function checkFiltersAndSorts(
  out: Collector,
  sheets: MenuSheets,
  items: ItemInfo[],
  resolve: (name: string) => Resolved,
): void {
  const itemNames = new Set(items.map((i) => i.name));
  const groups = new Set(items.filter((i) => i.kind === SCALE).map((i) => str(i.item.group)));
  const filterBuiltins: readonly string[] = FILTER_BUILTIN_TARGETS;
  const sortBuiltins: readonly string[] = SORT_BUILTIN_TARGETS;
  const bandItems = new Set<string>();
  each(sheets.bands, (b) => bandItems.add(str(b.item)));

  const fKey: Key = 'filters';
  each(sheets.filters, (f, row) => {
    const at: RowSubject = { key: fKey, row, id: idOf(f.id), name: f.label };
    const labelH = head(fKey, 'label');
    const targetH = head(fKey, 'target');
    const target = str(f.target);
    if (isBlank(f.label)) out.row(at, labelH, `${labelH}が空です`);
    if (target === '') {
      out.row(at, targetH, `${targetH}が空です`);
      return;
    }
    const builtin = filterBuiltins.includes(target);
    if (!builtin && !itemNames.has(target) && !groups.has(target)) {
      out.row(at, targetH, `${targetH}『${target}』が見つかりません`);
      return;
    }
    if (builtin || !f.enabled) return;
    const r = resolve(target);
    if (r.state === 'item' && r.info.kind === SCALE && !bandItems.has(target)) {
      out.row(at, targetH, `${targetH}『${target}』に${MENU_TABS.bands}がありません`);
    }
  });

  const sKey: Key = 'sorts';
  each(sheets.sorts, (s, row) => {
    const at: RowSubject = { key: sKey, row, id: idOf(s.id), name: s.label };
    const labelH = head(sKey, 'label');
    const targetH = head(sKey, 'target');
    const dirH = head(sKey, 'direction');
    const target = str(s.target);
    if (isBlank(s.label)) out.row(at, labelH, `${labelH}が空です`);
    if (target === '') out.row(at, targetH, `${targetH}が空です`);
    else if (!sortBuiltins.includes(target)) {
      const r = resolve(target);
      if (r.state === 'absent' || (r.state === 'item' && r.info.kind !== SCALE)) {
        out.row(
          at,
          targetH,
          `${targetH}『${target}』が、${sortBuiltins.join('、')}、段階評価の項目のどれでもありません`,
        );
      }
    }
    if (target === RECOMMENDED) return;
    const dir = str(s.direction);
    if (dir === '') out.row(at, dirH, `${dirH}が空です`);
    else if (!SORT_DIRECTIONS.includes(dir)) {
      out.row(at, dirH, `${dirH}『${dir}』は選べません`);
    }
  });
}

// --- 選択肢 ---

function checkOptions(out: Collector, sheets: MenuSheets): void {
  const key: Key = 'options';
  const columns = sheets.options ?? [];
  const byName = new Map<string, number>();
  for (const c of columns) {
    const n = str(c.item);
    if (n !== '') byName.set(n, (byName.get(n) ?? 0) + 1);
  }
  const reported = new Set<string>();
  for (const c of columns) {
    const name = str(c.item);
    if (name === '') continue;
    const target = rowTarget(MENU_TABS[key], name, name);
    if ((byName.get(name) ?? 0) > 1 && !reported.has(name)) {
      reported.add(name);
      const places = columns.filter((x) => str(x.item) === name).map((): Place => [1, null]);
      const message = `${MENU_TABS.options} 1行目の項目名『${name}』が重なっています`;
      out.rows(key, places, name, message, { target, content: message });
    }
    if (c.revisionNotNumber) {
      out.row({ key, row: 2, id: null, name }, name, 'の更新番号が数ではありません', {
        sheetOnly: true,
      });
    }
    const rowsByValue = new Map<string, number[]>();
    for (const o of c.options ?? []) {
      const v = str(o.value);
      if (v !== '') rowsByValue.set(v, [...(rowsByValue.get(v) ?? []), o.row]);
    }
    for (const [v, rows] of rowsByValue) {
      if (rows.length < 2) continue;
      const duplicated = `候補『${v}』が重なっています`;
      out.rows(
        key,
        rows.map((r): Place => [r, null]),
        name,
        `${MENU_TABS.options} ${joinRows(rows)}の『${name}』の${duplicated}`,
        { target, content: duplicated },
      );
    }
  }
}

// --- 文言 ---

function checkTexts(out: Collector, sheets: MenuSheets): void {
  const key: Key = 'texts';
  const column = head(key, 'place');
  const rowsByPlace = new Map<string, number[]>();
  each(sheets.texts, (t, row) => {
    const p = str(t.place);
    if (p !== '') rowsByPlace.set(p, [...(rowsByPlace.get(p) ?? []), row]);
  });
  for (const [p, rows] of rowsByPlace) {
    if (rows.length < 2) continue;
    const message = `${MENU_TABS.texts} ${joinRows(rows)}の${column}『${p}』が重なっています`;
    out.rows(
      key,
      rows.map((r): Place => [r, null]),
      column,
      message,
      { target: rowTarget(MENU_TABS[key], p, column), content: message },
    );
  }
}

// --- 設定 ---

/** 通知先メールは公開の対象でないので、公開を止めないように見ない。形式は、設定の保存の操作が確認する（validation.md §3） */
const CHECKED_SETTINGS = SETTING_ROWS.filter((s) => s.field !== 'notifyEmail');

/** 受付停止の文言とお知らせが、D1 の1セルに入るか。行がないときは、別の誤りで公開を止める */
function checkReceptionLength(out: Collector, sheets: MenuSheets): void {
  const rowOf = (field: keyof Reception) =>
    settingRowsByName(sheets.settings, SETTING_ROWS.find((s) => s.field === field)!.name)[0];
  const accepting = rowOf('accepting');
  const closed = rowOf('closedMessage');
  const notice = rowOf('notice');
  if (!closed || !notice) return;
  const fits = receptionFits({
    accepting: accepting?.value === true,
    closedMessage: str(closed.value),
    notice: str(notice.value),
  });
  if (fits) return;
  const { places, column, setting, message, target, content } = receptionTooLongError(
    closed.row,
    notice.row,
  );
  out.rows(
    'settings',
    places.map((p): Place => [p.row, p.rowId]),
    column!,
    message,
    { setting, target, content },
  );
}

function checkSettings(out: Collector, sheets: MenuSheets): void {
  const key: Key = 'settings';
  const nameH = head(key, 'name');
  const rowsOf = (name: string) => settingRowsByName(sheets.settings, name);
  const rowOf = new Map<string, { row: number; value: unknown }>();
  for (const def of CHECKED_SETTINGS) {
    const found = rowsOf(def.name);
    const first = found[0];
    if (!first) {
      out.tab(key, `${MENU_TABS.settings}『${def.name}』の行がありません`, def.name);
      continue;
    }
    rowOf.set(def.field, first);
    const at: RowSubject = { key, row: first.row, id: null, name: def.name };
    if (def.input === 'integer') {
      if (isBlank(first.value)) out.row(at, def.name, `の値が空です`);
      else if (!isInt(first.value, 1)) out.row(at, def.name, `の値が1以上の整数ではありません`);
    } else if (def.field === 'aggregationPeriod') {
      const v = str(first.value);
      if (v !== '' && !(def.options ?? []).includes(v)) {
        out.row(at, def.name, `の値『${v}』は選べません`);
      }
    }
  }
  // 設定名の重なり
  const byName = new Map<string, number[]>();
  each(sheets.settings, (s, row) => {
    const n = str(s.name);
    if (CHECKED_SETTINGS.some((d) => d.name === n)) byName.set(n, [...(byName.get(n) ?? []), row]);
  });
  for (const [n, rows] of byName) {
    if (rows.length < 2) continue;
    const message = `${MENU_TABS.settings} ${joinRows(rows)}の${nameH}『${n}』が重なっています`;
    out.rows(
      key,
      rows.map((r): Place => [r, null]),
      nameH,
      message,
      { ...settingOf(n), target: rowTarget(MENU_TABS[key], n, nameH), content: message },
    );
  }
  // 数の矛盾
  const num = (field: string) => {
    const r = rowOf.get(field);
    return r && isInt(r.value, 1) ? { field, row: r.row, value: r.value } : null;
  };
  const nameOf = (field: string) => SETTING_ROWS.find((s) => s.field === field)?.name ?? field;
  const min = num('minGrams');
  const max = num('maxGramsPerItem');
  const total = num('maxTotalGrams');
  /** a と b の矛盾。管理画面の文は、先にある行を対象にして、もう1つの設定と比べる（validation.md §1.4）。 */
  const contradict = (
    a: { field: string; row: number },
    b: { field: string; row: number },
    relation: string,
    reversed: string,
  ) => {
    const [an, bn] = [nameOf(a.field), nameOf(b.field)];
    out.rows(
      key,
      [
        [a.row, null],
        [b.row, null],
      ],
      an,
      `${MENU_TABS.settings} ${a.row}行目『${an}』が、${b.row}行目『${bn}』より${relation}です`,
      {
        ...settingOf(an),
        ...(a.row < b.row
          ? { target: rowTarget(MENU_TABS[key], an, an), content: `『${bn}』より${relation}です` }
          : { target: rowTarget(MENU_TABS[key], bn, an), content: `『${an}』より${reversed}です` }),
      },
    );
  };
  if (min && max && min.value > max.value) contradict(min, max, '大きい', '小さい');
  if (total && min && total.value < min.value) contradict(total, min, '小さい', '大きい');
}

// --- 0件 ---

function checkZero(out: Collector, sheets: MenuSheets): void {
  const count = <R>(sheet: SheetRows<R>, ok: (r: R) => boolean) =>
    (sheet?.rows ?? []).filter(ok).length;
  if (count(sheets.products, (p) => p.visible) === 0) {
    out.tab('products', '表示中の豆が0件です');
  }
  if (count(sheets.deliveries, (d) => d.enabled) === 0) {
    out.tab('deliveries', '有効な受け取り方法が0件です');
  }
  if (count(sheets.sorts, (s) => s.enabled) === 0) {
    out.tab('sorts', '使う並べ替えが0件です');
  }
}

// --- ID の形と重なり、名前の重複（非表示の豆も対象） ---

function checkIdsAndNames(out: Collector, sheets: MenuSheets): void {
  type Row = { row: number; id: string | null; name: unknown };
  const rowsOf = (key: Key): Row[] => {
    const sheet = sheets[key as 'products'] as SheetRows<Record<string, unknown>> | undefined;
    const nameField = key === 'filters' || key === 'sorts' ? 'label' : 'name';
    const rows: Row[] = [];
    each(sheet, (r, row) => rows.push({ row, id: idOf(r.id), name: r[nameField] }));
    return rows;
  };
  const idPattern = (tab: IdTab) =>
    new RegExp(`^${ID_PREFIXES[tab]}[${ID_FORMAT.bodyChars}]{${ID_FORMAT.bodyLength}}$`);

  for (const [key, tab] of ID_TABS) {
    const rows = rowsOf(key);
    const idH = head(key, 'id');
    const pattern = idPattern(tab);
    for (const r of rows) {
      if (r.id !== null && !pattern.test(r.id)) {
        out.row(
          { key, ...r },
          idH,
          `${idH}『${r.id}』の形が正しくありません。${idH} を消してから、管理画面を開き直してください（空の ${idH} は管理画面が振り直します）`,
          { sheetOnly: true },
        );
      }
    }
    const byId = new Map<string, Row[]>();
    for (const r of rows) if (r.id !== null) byId.set(r.id, [...(byId.get(r.id) ?? []), r]);
    for (const group of byId.values()) {
      if (group.length < 2) continue;
      const message = `${tab} ${joinRows(group.map((r) => r.row))}の ${idH} が重なっています`;
      out.rows(
        key,
        group.map((r): Place => [r.row, r.id]),
        idH,
        message,
        { target: rowTarget(tab, str(group[0]?.name), idH), content: message },
      );
    }
    if (key === 'orderChoices') continue; // 同じ選択肢の名前の行は、候補を並べるために重ねて書く
    // 名前の重複。区分けは同じ項目の中で、ほかは同じタブの中で比べる
    const nameField = key === 'filters' || key === 'sorts' ? 'label' : 'name';
    const nameH = head(key, nameField);
    const groupsByName = new Map<string, Row[]>();
    const sheet = sheets[key as 'products'] as SheetRows<Record<string, unknown>> | undefined;
    const itemOf = new Map<number, string>();
    if (key === 'bands') each(sheet, (r, row) => itemOf.set(row, str(r.item)));
    for (const r of rows) {
      const n = str(r.name);
      if (n === '') continue;
      const k = key === 'bands' ? `${itemOf.get(r.row) ?? ''}\u0000${n}` : n;
      groupsByName.set(k, [...(groupsByName.get(k) ?? []), r]);
    }
    for (const group of groupsByName.values()) {
      if (group.length < 2) continue;
      const name = str(group[0]?.name);
      out.rows(
        key,
        group.map((r): Place => [r.row, r.id]),
        nameH,
        `${tab} ${joinRows(group.map((r) => r.row))}の${nameH}『${name}』が重なっています`,
        {
          target: rowTarget(tab, name, nameH),
          content: `${nameH}『${name}』が、ほかの${calledOf(tab)}と重なっています`,
        },
      );
    }
  }
}
