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
import type { DisplayLabel, ItemKindLabel, ValidationError } from '../types';
import { parseItemValues } from './item-values';
import { settingRowsByName } from './settings';
import type { ItemSheetRow, MenuSheets, SheetRows } from './types';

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

const MAX_NAME_CHARS = 8;

/** 文字の欄の前後の空白（全角を含む）を取り除く。文字でない値は文字に直す。 */
function str(v: unknown): string {
  if (v === null || v === undefined) return '';
  try {
    return normalizeHeader(typeof v === 'string' ? v : String(v));
  } catch {
    return '';
  }
}

/** 文言の中の行の名前。前後の空白を取り除き、改行は空白1つにし、9字以上は先頭の8字に「…」を付ける。 */
function shortName(v: unknown): string {
  const chars = Array.from(str(v).replace(/[\r\n]+/g, ' '));
  return chars.length > MAX_NAME_CHARS
    ? `${chars.slice(0, MAX_NAME_CHARS).join('')}…`
    : chars.join('');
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

class Collector {
  private entries: Entry[] = [];

  add(
    key: Key,
    places: readonly (readonly [number, string | null])[],
    column: string | null,
    message: string,
    itemId?: string,
  ): void {
    const sorted = [...places].sort((a, b) => a[0] - b[0]);
    const error: ValidationError = {
      tab: MENU_TABS[key],
      places: sorted.map(([row, rowId]) => ({ row, rowId })),
      column,
      ...(itemId === undefined ? {} : { itemId }),
      message,
    } as ValidationError;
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

/** `{タブ} {行}行目『{行の名前}』`。行の名前が空なら『』ごと省く。 */
const at = (key: Key, row: number, name: unknown): string => {
  const n = shortName(name);
  return n === '' ? `${MENU_TABS[key]} ${row}行目 ` : `${MENU_TABS[key]} ${row}行目『${n}』`;
};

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
  /** 種類が空か候補にない、ID が重なる、項目名が重なるとき、その項目に依存する規則を判定しない。 */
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

  const categoryNames = new Set<string>();
  const discontinuedCategories = new Set<string>();
  const liveCategories = new Set<string>();
  each(sheets.categories, (c) => {
    const n = str(c.name);
    categoryNames.add(n);
    (c.discontinued ? discontinuedCategories : liveCategories).add(n);
  });

  const iconCandidates = [
    ...(sheets.iconCandidates ?? []),
    ...sheets.addedIcons.rows.map((r) => str(r.name)).filter((n) => n !== ''),
  ];
  checkCategoriesAndDeliveries(out, sheets, iconCandidates);
  checkOrderChoices(out, sheets);
  checkAddedIcons(out, sheets);
  checkProducts(
    out,
    sheets,
    items,
    categoryNames,
    discontinuedCategories,
    liveCategories,
    iconCandidates,
  );
  checkItems(out, items);
  checkBands(out, sheets, resolve);
  checkFiltersAndSorts(out, sheets, items, resolve);
  checkOptions(out, sheets);
  checkTexts(out, sheets);
  checkSettings(out, sheets);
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
    const place = [[row, idOf(c.id)]] as const;
    const pre = at('categories', row, c.name);
    if (isBlank(c.name))
      out.add(
        'categories',
        place,
        head('categories', 'name'),
        `${pre}${head('categories', 'name')}が空です`,
      );
    const price = head('categories', 'price100g');
    if (isBlank(c.price100g)) out.add('categories', place, price, `${pre}${price}が空です`);
    else if (!isInt(c.price100g, 0))
      out.add('categories', place, price, `${pre}${price}が0以上の整数ではありません`);
    checkIcon(out, iconCandidates, 'categories', place, pre, c.icon);
  });
  each(sheets.deliveries, (d, row) => {
    const place = [[row, idOf(d.id)]] as const;
    const pre = at('deliveries', row, d.name);
    const name = head('deliveries', 'name');
    if (isBlank(d.name)) out.add('deliveries', place, name, `${pre}${name}が空です`);
    const fee = head('deliveries', 'fee');
    if (isBlank(d.fee)) out.add('deliveries', place, fee, `${pre}${fee}が空です`);
    else if (!isInt(d.fee, 0))
      out.add('deliveries', place, fee, `${pre}${fee}が0以上の整数ではありません`);
    // 空は条件なし、0 は常に送料無料
    const free = head('deliveries', 'freeShippingFrom');
    if (!isBlank(d.freeShippingFrom) && !isInt(d.freeShippingFrom, 0))
      out.add('deliveries', place, free, `${pre}${free}が0以上の整数ではありません`);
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
    const place = [[row, idOf(c.id)]] as const;
    const pre = at(key, row, c.name);
    if (isBlank(c.name)) out.add(key, place, nameH, `${pre}${nameH}が空です`);
    if (isBlank(c.value)) out.add(key, place, valueH, `${pre}${valueH}が空です`);
    if (!isBlank(c.fee) && !isInt(c.fee, 0))
      out.add(key, place, feeH, `${pre}${feeH}が0以上の整数ではありません`);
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
    out.add(
      key,
      group.map((g): [number, string | null] => [g.row, g.id]),
      valueH,
      `${MENU_TABS[key]} ${joinRows(group.map((g) => g.row))}の『${nameOf.get(first)}』の${valueH}『${valueOf.get(first)}』が重なっています`,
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
    const place = [[row, idOf(r.id)]] as const;
    const pre = at(key, row, r.name);
    if (name === '' || name === ADDED_ICON_PREFIX)
      out.add(key, place, nameH, `${pre}${nameH}が空です`);
    else if (!name.startsWith(ADDED_ICON_PREFIX))
      out.add(
        key,
        place,
        nameH,
        `${pre}${nameH}の頭が『${ADDED_ICON_PREFIX}』ではありません。${nameH}を『${ADDED_ICON_PREFIX}』から始めてください`,
      );
    if (image === '') out.add(key, place, imageH, `${pre}${imageH}が空です`);
    else {
      const check = checkIconImage(image);
      if (check === 'badFormat')
        out.add(
          key,
          place,
          imageH,
          `${pre}${imageH}の形が正しくありません。管理画面でアイコンを追加し直してください`,
        );
      else if (check === 'tooLong')
        out.add(
          key,
          place,
          imageH,
          `${pre}${imageH}のデータが大きすぎます。もっと小さい画像で、追加し直してください`,
        );
    }
  });
  // 数の上限。上限を超えた行を1行ずつ知らせる
  rows.slice(ADDED_ICON_LIMITS.count).forEach((r) => {
    out.add(
      key,
      [[r.row, r.id]],
      nameH,
      `${at(key, r.row, r.name)}足したアイコンの上限（${ADDED_ICON_LIMITS.count}個）を超えています。使っていないアイコンを消してください`,
    );
  });
  // Catalog に入る足したアイコンの字数の合計。形か字数の誤りがある画像と、名前が重なる画像は数えない
  const used = new Set<string>();
  each(sheets.products, (p) => {
    if (p.visible && !p.discontinued) used.add(str(p.icon));
  });
  each(sheets.categories, (c) => {
    if (!c.discontinued) used.add(str(c.icon));
  });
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
    out.add(
      key,
      [],
      null,
      `使っている足したアイコンの画像の合計が大きすぎます（大きい順に${biggest}）。豆とカテゴリで使うアイコンを減らすか、画像を小さいものに差し替えてください`,
    );
  }
}

function checkIcon(
  out: Collector,
  candidates: readonly string[],
  key: Key,
  place: readonly (readonly [number, string | null])[],
  pre: string,
  icon: unknown,
): void {
  if (isBlank(icon) || candidates.includes(str(icon))) return;
  const h = head(key, 'icon');
  out.add(key, place, h, `${pre}${h}『${str(icon)}』が一覧にありません`);
}

// --- 豆 ---

function checkProducts(
  out: Collector,
  sheets: MenuSheets,
  items: ItemInfo[],
  categoryNames: Set<string>,
  discontinuedCategories: Set<string>,
  liveCategories: Set<string>,
  iconCandidates: readonly string[],
): void {
  const key: Key = 'products';
  const valuesColumn = head(key, 'values');
  each(sheets.products, (p, row) => {
    const place = [[row, idOf(p.id)]] as const;
    const pre = at(key, row, p.name);
    if (p.discontinued) {
      // 取扱終了の豆に当てるのは、ID と名前の重なり（checkIdsAndNames）と、表示になっている誤りだけ
      if (p.visible) {
        out.add(key, place, head(key, 'visible'), `${pre}は取扱終了なのに、表示になっています`);
      }
      return;
    }
    const nameH = head(key, 'name');
    if (isBlank(p.name)) out.add(key, place, nameH, `${pre}${nameH}が空です`);
    const catH = head(key, 'category');
    const category = str(p.category);
    if (category === '') out.add(key, place, catH, `${pre}${catH}が空です`);
    else if (!categoryNames.has(category)) {
      out.add(
        key,
        place,
        catH,
        `${pre}${catH}『${category}』が${MENU_TABS.categories}タブにありません`,
      );
    } else if (discontinuedCategories.has(category) && !liveCategories.has(category)) {
      out.add(key, place, catH, `${pre}${catH}『${category}』は取扱終了です`);
    }
    checkIcon(out, iconCandidates, key, place, pre, p.icon);
    const priceH = head(key, 'price100g');
    if (!isBlank(p.price100g) && !isInt(p.price100g, 0)) {
      out.add(key, place, priceH, `${pre}${priceH}が0以上の整数ではありません`);
    }
    checkItemValues(out, sheets, items, place, pre, valuesColumn, p.valuesText);
  });
}

function checkItemValues(
  out: Collector,
  sheets: MenuSheets,
  items: ItemInfo[],
  place: readonly (readonly [number, string | null])[],
  pre: string,
  column: string,
  valuesText: unknown,
): void {
  const parsed = parseItemValues(typeof valuesText === 'string' ? valuesText : '');
  if (!parsed.ok) {
    out.add('products', place, column, `${pre}${column}が JSON の形になっていません`);
    return;
  }
  const values = parsed.values;
  for (const info of items) {
    if (info.ambiguous) continue;
    const name = info.name;
    if (info.id === '') {
      // ID を振っていない段階評価の項目は、どの豆にもキーがないので、値がないとして誤りにする（itemId はない）
      if (info.kind === SCALE) out.add('products', place, column, `${pre}${name}が空です`);
      continue;
    }
    const value = Object.prototype.hasOwnProperty.call(values, info.id)
      ? values[info.id]
      : undefined;
    const empty = value === undefined || value === null;
    const add = (message: string) =>
      out.add('products', place, column, `${pre}${message}`, info.id);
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
    const place = [[row, idOf(item.id)]] as const;
    const pre = at(key, row, item.name);
    const nameH = head(key, 'name');
    if (info.name === '') out.add(key, place, nameH, `${pre}${nameH}が空です`);
    else if (builtins.includes(info.name)) {
      out.add(key, place, nameH, `${pre}${nameH}が、組み込みの候補と同じです`);
    }
    const kindH = head(key, 'kind');
    if (info.kind === '') {
      out.add(key, place, kindH, `${pre}${kindH}が空です`);
      continue;
    }
    if (!ITEM_KINDS.includes(info.kind)) {
      out.add(key, place, kindH, `${pre}${kindH}『${info.kind}』は選べません`);
      continue;
    }
    const levelsH = head(key, 'levels');
    const displayH = head(key, 'display');
    const groupH = head(key, 'group');
    const display = str(item.display);
    if (info.kind === SCALE) {
      if (isBlank(item.levels)) out.add(key, place, levelsH, `${pre}${levelsH}が空です`);
      else if (info.levels === null) {
        out.add(key, place, levelsH, `${pre}${levelsH}が3〜10の整数ではありません`);
      }
    }
    if (info.kind === SCALE || info.kind === SINGLE || info.kind === MULTI) {
      const allowed: readonly string[] = info.kind === SCALE ? SCALE_DISPLAYS : CHOICE_DISPLAYS;
      if (display === '') out.add(key, place, displayH, `${pre}${displayH}が空です`);
      else if (!allowed.includes(display)) {
        out.add(key, place, displayH, `${pre}${displayH}『${display}』は種類に使えません`);
      }
    }
    const group = str(item.group);
    if (group !== '') {
      if (info.kind !== SCALE) {
        out.add(key, place, groupH, `${pre}段階評価でない項目に${groupH}『${group}』があります`);
      } else if (names.has(group)) {
        out.add(key, place, groupH, `${pre}${groupH}『${group}』が、項目名と同じです`);
      } else if (builtins.includes(group)) {
        out.add(key, place, groupH, `${pre}${groupH}『${group}』が、組み込みの候補と同じです`);
      }
    }
  }
}

// --- 区分け ---

function checkBands(out: Collector, sheets: MenuSheets, resolve: (name: string) => Resolved): void {
  const key: Key = 'bands';
  each(sheets.bands, (b, row) => {
    const place = [[row, idOf(b.id)]] as const;
    const pre = at(key, row, b.name);
    const itemH = head(key, 'item');
    const fromH = head(key, 'from');
    const toH = head(key, 'to');
    const itemName = str(b.item);
    if (itemName === '') out.add(key, place, itemH, `${pre}${itemH}が空です`);
    if (isBlank(b.name))
      out.add(key, place, head(key, 'name'), `${pre}${head(key, 'name')}が空です`);
    if (isBlank(b.from)) out.add(key, place, fromH, `${pre}の「${fromH}」が空です`);
    if (isBlank(b.to)) out.add(key, place, toH, `${pre}の「${toH}」が空です`);
    if (itemName === '') return;
    const r = resolve(itemName);
    if (r.state === 'ambiguous') return;
    if (r.state === 'absent' || r.info.kind !== SCALE) {
      out.add(key, place, itemH, `${pre}${itemH}『${itemName}』は段階評価の項目ではありません`);
      return;
    }
    const levels = r.info.levels;
    if (levels === null) return;
    const rangeOk = (v: unknown) => isInt(v, 1, levels);
    if (!isBlank(b.from) && !rangeOk(b.from)) {
      out.add(key, place, fromH, `${pre}の「${fromH}」が1〜${levels}の整数ではありません`);
    }
    if (!isBlank(b.to) && !rangeOk(b.to)) {
      out.add(key, place, toH, `${pre}の「${toH}」が1〜${levels}の整数ではありません`);
    }
    if (rangeOk(b.from) && rangeOk(b.to) && (b.from as number) > (b.to as number)) {
      out.add(key, place, fromH, `${pre}の「${fromH}」が「${toH}」より大きいです`);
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
    const place = [[row, idOf(f.id)]] as const;
    const pre = at(fKey, row, f.label);
    const labelH = head(fKey, 'label');
    const targetH = head(fKey, 'target');
    const target = str(f.target);
    if (isBlank(f.label)) out.add(fKey, place, labelH, `${pre}${labelH}が空です`);
    if (target === '') {
      out.add(fKey, place, targetH, `${pre}${targetH}が空です`);
      return;
    }
    const builtin = filterBuiltins.includes(target);
    if (!builtin && !itemNames.has(target) && !groups.has(target)) {
      out.add(fKey, place, targetH, `${pre}${targetH}『${target}』が見つかりません`);
      return;
    }
    if (builtin || !f.enabled) return;
    const r = resolve(target);
    if (r.state === 'item' && r.info.kind === SCALE && !bandItems.has(target)) {
      out.add(
        fKey,
        place,
        targetH,
        `${pre}${targetH}『${target}』に${MENU_TABS.bands}がありません`,
      );
    }
  });

  const sKey: Key = 'sorts';
  each(sheets.sorts, (s, row) => {
    const place = [[row, idOf(s.id)]] as const;
    const pre = at(sKey, row, s.label);
    const labelH = head(sKey, 'label');
    const targetH = head(sKey, 'target');
    const dirH = head(sKey, 'direction');
    const target = str(s.target);
    if (isBlank(s.label)) out.add(sKey, place, labelH, `${pre}${labelH}が空です`);
    if (target === '') out.add(sKey, place, targetH, `${pre}${targetH}が空です`);
    else if (!sortBuiltins.includes(target)) {
      const r = resolve(target);
      if (r.state === 'absent' || (r.state === 'item' && r.info.kind !== SCALE)) {
        out.add(
          sKey,
          place,
          targetH,
          `${pre}${targetH}『${target}』が、${sortBuiltins.join('、')}、段階評価の項目のどれでもありません`,
        );
      }
    }
    if (target === RECOMMENDED) return;
    const dir = str(s.direction);
    if (dir === '') out.add(sKey, place, dirH, `${pre}${dirH}が空です`);
    else if (!SORT_DIRECTIONS.includes(dir)) {
      out.add(sKey, place, dirH, `${pre}${dirH}『${dir}』は選べません`);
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
    if ((byName.get(name) ?? 0) > 1 && !reported.has(name)) {
      reported.add(name);
      const places = columns
        .filter((x) => str(x.item) === name)
        .map((): [number, null] => [1, null]);
      out.add(key, places, name, `${MENU_TABS.options} 1行目の項目名『${name}』が重なっています`);
    }
    if (c.revisionNotNumber) {
      out.add(key, [[2, null]], name, `${at(key, 2, name)}の更新番号が数ではありません`);
    }
    const rowsByValue = new Map<string, number[]>();
    for (const o of c.options ?? []) {
      const v = str(o.value);
      if (v !== '') rowsByValue.set(v, [...(rowsByValue.get(v) ?? []), o.row]);
    }
    for (const [v, rows] of rowsByValue) {
      if (rows.length < 2) continue;
      out.add(
        key,
        rows.map((r): [number, null] => [r, null]),
        name,
        `${MENU_TABS.options} ${joinRows(rows)}の『${name}』の候補『${v}』が重なっています`,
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
    out.add(
      key,
      rows.map((r): [number, null] => [r, null]),
      column,
      `${MENU_TABS.texts} ${joinRows(rows)}の${column}『${p}』が重なっています`,
    );
  }
}

// --- 設定 ---

function checkSettings(out: Collector, sheets: MenuSheets): void {
  const key: Key = 'settings';
  const nameH = head(key, 'name');
  const rowsOf = (name: string) => settingRowsByName(sheets.settings, name);
  const rowOf = new Map<string, { row: number; value: unknown }>();
  for (const def of SETTING_ROWS) {
    const found = rowsOf(def.name);
    const first = found[0];
    if (!first) {
      out.add(key, [], null, `${MENU_TABS.settings}『${def.name}』の行がありません`);
      continue;
    }
    rowOf.set(def.field, first);
    const pre = at(key, first.row, def.name);
    const place = [[first.row, null]] as const;
    if (def.input === 'integer') {
      if (isBlank(first.value)) out.add(key, place, def.name, `${pre}の値が空です`);
      else if (!isInt(first.value, 1))
        out.add(key, place, def.name, `${pre}の値が1以上の整数ではありません`);
    } else if (def.field === 'aggregationPeriod') {
      const v = str(first.value);
      if (v !== '' && !(def.options ?? []).includes(v)) {
        out.add(key, place, def.name, `${pre}の値『${v}』は選べません`);
      }
    } else if (def.field === 'notifyEmail') {
      const v = str(first.value);
      if (v !== '' && !v.includes('@'))
        out.add(key, place, def.name, `${pre}の値『${v}』に @ がありません`);
    }
  }
  // 設定名の重なり
  const byName = new Map<string, number[]>();
  each(sheets.settings, (s, row) => {
    const n = str(s.name);
    if (n !== '') byName.set(n, [...(byName.get(n) ?? []), row]);
  });
  for (const [n, rows] of byName) {
    if (rows.length < 2) continue;
    out.add(
      key,
      rows.map((r): [number, null] => [r, null]),
      nameH,
      `${MENU_TABS.settings} ${joinRows(rows)}の${nameH}『${n}』が重なっています`,
    );
  }
  // 数の矛盾
  const num = (field: string) => {
    const r = rowOf.get(field);
    return r && isInt(r.value, 1) ? { row: r.row, value: r.value } : null;
  };
  const nameOf = (field: string) => SETTING_ROWS.find((s) => s.field === field)?.name ?? field;
  const min = num('minGrams');
  const max = num('maxGramsPerItem');
  const total = num('maxTotalGrams');
  if (min && max && min.value > max.value) {
    out.add(
      key,
      [
        [min.row, null],
        [max.row, null],
      ],
      nameOf('minGrams'),
      `${MENU_TABS.settings} ${min.row}行目『${nameOf('minGrams')}』が、${max.row}行目『${nameOf('maxGramsPerItem')}』より大きいです`,
    );
  }
  if (total && min && total.value < min.value) {
    out.add(
      key,
      [
        [total.row, null],
        [min.row, null],
      ],
      nameOf('maxTotalGrams'),
      `${MENU_TABS.settings} ${total.row}行目『${nameOf('maxTotalGrams')}』が、${min.row}行目『${nameOf('minGrams')}』より小さいです`,
    );
  }
}

// --- 0件 ---

function checkZero(out: Collector, sheets: MenuSheets): void {
  const count = <R>(sheet: SheetRows<R>, ok: (r: R) => boolean) =>
    (sheet?.rows ?? []).filter(ok).length;
  if (count(sheets.products, (p) => p.visible && !p.discontinued) === 0) {
    out.add('products', [], null, '表示中の豆が0件です');
  }
  if (count(sheets.deliveries, (d) => d.enabled) === 0) {
    out.add('deliveries', [], null, '有効な受け取り方法が0件です');
  }
  if (count(sheets.sorts, (s) => s.enabled) === 0) {
    out.add('sorts', [], null, '使う並べ替えが0件です');
  }
}

// --- ID の形と重なり、名前の重複（取扱終了の豆も対象） ---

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
        out.add(
          key,
          [[r.row, r.id]],
          idH,
          `${at(key, r.row, r.name)}${idH}『${r.id}』の形が正しくありません。${idH} を消してから、管理画面を開き直してください（空の ${idH} は管理画面が振り直します）`,
        );
      }
    }
    const byId = new Map<string, Row[]>();
    for (const r of rows) if (r.id !== null) byId.set(r.id, [...(byId.get(r.id) ?? []), r]);
    for (const group of byId.values()) {
      if (group.length < 2) continue;
      out.add(
        key,
        group.map((r): [number, string | null] => [r.row, r.id]),
        idH,
        `${MENU_TABS[key]} ${joinRows(group.map((r) => r.row))}の ${idH} が重なっています`,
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
      out.add(
        key,
        group.map((r): [number, string | null] => [r.row, r.id]),
        nameH,
        `${MENU_TABS[key]} ${joinRows(group.map((r) => r.row))}の${nameH}『${str(group[0]?.name)}』が重なっています`,
      );
    }
  }
}
