// 公開用のメニューの作成（T3-3 後半。#18。docs/to-be/spec/data-model.md §3、§4.2）。
// 検証を通った入力から作る。中で validateMenu を動かし、誤りがあれば例外を出す。
// 検証を通った後の写し方では、型を推し量って直さない。前提（検証が保証する型）が崩れていたら、崩れた前提を示す例外を出す。
import {
  FILTER_BUILTIN_TARGETS,
  MENU_TABS,
  SORT_BUILTIN_TARGETS,
  normalizeHeader,
} from '../../server/sheets/schema';
import {
  SCHEMA_VERSION,
  type Catalog,
  type CatalogCategory,
  type CatalogDelivery,
  type CatalogOrderChoice,
  type CatalogFilter,
  type CatalogProduct,
  type CatalogSettings,
  type CatalogSort,
  type FilterTarget,
  type IsoDateTime,
  type Item,
  type ItemValue,
  type PublishedServerSettings,
  type SortKey,
} from '../types';
import { parseItemValues } from './item-values';
import { settingValue } from './settings';
import type { ItemSheetRow, MenuSheets, SheetRows } from './types';
import { validateMenu } from './validate';

export type BuildCatalogMeta = { version: string; publishedAt: IsoDateTime };

export type BuiltCatalog = { catalog: Catalog; serverSettings: PublishedServerSettings };

const SCALE_DISPLAYS: Record<string, 'dots' | 'beans' | 'bar'> = {
  ドット: 'dots',
  豆アイコン: 'beans',
  バー: 'bar',
};
const CHOICE_DISPLAY = 'チップ';
const SMALL_FIRST = '小さい順';
const LARGE_FIRST = '大きい順';
const FILTER_TYPES = ['category', 'decaf', 'favorite'] as const; // FILTER_BUILTIN_TARGETS の順
const SORT_KEYS = ['recommended', 'price', 'new'] as const; // SORT_BUILTIN_TARGETS の順

const fail = (what: string): never => {
  throw new Error(`公開用のメニューを作れません。検証を通った入力の前提が崩れています: ${what}`);
};
const norm = (v: unknown): string => normalizeHeader(typeof v === 'string' ? v : '');
const num = (v: unknown, what: string): number =>
  typeof v === 'number' ? v : fail(`${what}が数ではありません`);
const bool = (v: unknown, what: string): boolean =>
  typeof v === 'boolean' ? v : fail(`${what}が真偽ではありません`);
const string = (v: unknown, what: string): string =>
  typeof v === 'string' ? v : fail(`${what}が文字ではありません`);
const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

function buildSettings(sheets: MenuSheets): CatalogSettings {
  const get = (field: string) => settingValue(sheets.settings, field);
  return {
    accepting: bool(get('accepting'), '受付中'),
    closedMessage: string(get('closedMessage'), '受付停止の文言'),
    notice: string(get('notice'), 'お知らせ'),
    guide: string(get('guide'), '案内文'),
    limits: {
      maxTypes: num(get('maxTypes'), '種類数の上限'),
      maxTotalGrams: num(get('maxTotalGrams'), '合計の上限g'),
      minGrams: num(get('minGrams'), '1種類の最小g'),
      maxGramsPerItem: num(get('maxGramsPerItem'), '1種類の上限g'),
      stepGrams: num(get('stepGrams'), '刻みg'),
    },
    gramsPerCup: num(get('gramsPerCup'), '1杯あたりg'),
    favoritesEnabled: bool(get('favoritesEnabled'), 'お気に入りを使う'),
  };
}

function buildItem(sheets: MenuSheets, row: ItemSheetRow): Item {
  const name = row.name;
  const base = { id: row.id, name, onCard: row.onCard, onDetail: row.onDetail };
  const key = norm(name);
  if (row.kind === '段階評価') {
    const display = SCALE_DISPLAYS[row.display] ?? fail(`項目『${name}』の表示のしかた`);
    const bands = sheets.bands.rows
      .filter((b) => norm(b.item) === key)
      .map((b) => ({
        name: b.name,
        from: num(b.from, `区分け『${b.name}』のから`),
        to: num(b.to, `区分け『${b.name}』のまで`),
      }));
    return {
      ...base,
      kind: 'scale',
      levels: num(row.levels, `項目『${name}』の段階の数`),
      ends: [row.endLow, row.endHigh],
      display,
      ...(row.group === '' ? {} : { group: row.group }),
      bands,
    };
  }
  if (row.kind === '選択式（単一選択）' || row.kind === '選択式（複数選択）') {
    if (row.display !== CHOICE_DISPLAY) fail(`項目『${name}』の表示のしかた`);
    return {
      ...base,
      kind: row.kind === '選択式（単一選択）' ? 'single' : 'multi',
      options: sheets.options
        .filter((c) => norm(c.item) === key)
        .flatMap((c) => c.options.map((o) => normalizeHeader(o.value))),
      display: 'chips',
    };
  }
  if (row.kind === '有無') return { ...base, kind: 'flag' };
  return fail(`項目『${name}』の種類`);
}

/** 豆の項目の値を、項目名のキーにする。項目タブにない ID のキーは含めない。 */
function buildValues(
  valuesText: string,
  itemRows: ItemSheetRow[],
  items: Item[],
): Record<string, ItemValue> {
  const parsed = parseItemValues(valuesText);
  if (!parsed.ok) return fail('豆の項目の値が JSON の形になっていません');
  const out: Record<string, ItemValue> = {};
  itemRows.forEach((row, i) => {
    const item = items[i] as Item;
    const value = row.id !== '' && has(parsed.values, row.id) ? parsed.values[row.id] : undefined;
    const empty = value === undefined || value === null;
    if (item.kind === 'scale') {
      out[item.name] = empty ? null : num(value, `項目『${item.name}』の値`);
    } else if (item.kind === 'flag') {
      out[item.name] = empty ? false : bool(value, `項目『${item.name}』の値`);
    } else if (empty) {
      out[item.name] = [];
    } else if (Array.isArray(value)) {
      out[item.name] = value.map((v) => normalizeHeader(string(v, `項目『${item.name}』の値`)));
    } else fail(`項目『${item.name}』の値が配列ではありません`);
  });
  return out;
}

/** メニューに ID が入る行の ID が空なら、例外を出す。 */
function requireIds<R extends { id: string }>(
  sheet: SheetRows<R>,
  tab: string,
  inMenu: (row: R) => boolean = () => true,
): void {
  const at = sheet.rows.findIndex((r) => r.id === '' && inMenu(r));
  if (at < 0) return;
  throw new Error(
    `公開用のメニューを作れません。メニューに入る${tab}の ID が空です（${sheet.rowNumbers[at]}行目）。ID を振ってから呼んでください`,
  );
}

/**
 * 検証を通った入力から、公開用のメニューと、サーバーだけが読む設定を作る。入力は変えない。
 * 検証の誤りがある入力、メニューに ID が入る行（表示の豆、カテゴリと項目のすべての行、有効な受け取り方法と注文時の選択肢の候補）の ID が空の入力では例外を出す。
 */
export function buildCatalog(sheets: MenuSheets, meta: BuildCatalogMeta): BuiltCatalog {
  const errors = validateMenu(sheets);
  const first = errors[0];
  if (first) {
    throw new Error(
      `公開用のメニューを作れません。検証の誤りが${errors.length}件あります。最初の誤り: ${first.message}`,
    );
  }
  requireIds(sheets.products, MENU_TABS.products, (p) => p.visible);
  requireIds(sheets.categories, MENU_TABS.categories);
  requireIds(sheets.deliveries, MENU_TABS.deliveries, (d) => d.enabled);
  requireIds(sheets.orderChoices, MENU_TABS.orderChoices, (c) => c.enabled);
  requireIds(sheets.items, MENU_TABS.items);

  const categories: CatalogCategory[] = sheets.categories.rows.map((c) => ({
    id: c.id,
    name: c.name,
    price100g: num(c.price100g, `カテゴリ『${c.name}』の100g価格`),
    decaf: c.decaf,
    icon: c.icon === '' ? null : c.icon,
    description: c.description,
  }));
  const priceOf = new Map(categories.map((c) => [norm(c.name), c.price100g]));

  const deliveries: CatalogDelivery[] = sheets.deliveries.rows
    .filter((d) => d.enabled)
    .map((d) => ({
      id: d.id,
      name: d.name,
      fee: num(d.fee, `受け取り方法『${d.name}』の料金`),
      freeShippingFrom:
        d.freeShippingFrom === null
          ? null
          : num(d.freeShippingFrom, `受け取り方法『${d.name}』の送料無料になる豆代`),
      description: d.description,
    }));

  const items = sheets.items.rows.map((r) => buildItem(sheets, r));
  const itemNames = new Set(items.map((i) => norm(i.name)));
  const groups = new Set(
    sheets.items.rows
      .filter((r) => r.kind === '段階評価' && r.group !== '')
      .map((r) => norm(r.group)),
  );

  const filters: CatalogFilter[] = sheets.filters.rows
    .filter((f) => f.enabled)
    .map((f) => {
      const t = norm(f.target);
      const builtin = FILTER_BUILTIN_TARGETS.findIndex((b) => b === t);
      let target: FilterTarget;
      if (builtin >= 0) target = { type: FILTER_TYPES[builtin] as (typeof FILTER_TYPES)[number] };
      else if (itemNames.has(t)) target = { type: 'item', item: f.target };
      else if (groups.has(t)) target = { type: 'group', group: f.target };
      else return fail(`絞り込み『${f.label}』の対象`);
      return { label: f.label, target };
    });

  const sorts: CatalogSort[] = sheets.sorts.rows
    .filter((s) => s.enabled)
    .map((s) => {
      const t = norm(s.target);
      const builtin = SORT_BUILTIN_TARGETS.findIndex((b) => b === t);
      const key: SortKey =
        builtin >= 0 ? (SORT_KEYS[builtin] as (typeof SORT_KEYS)[number]) : `item:${s.target}`;
      // おすすめ順は、向きの欄が空でも「大きい順」でも、向きを無視して asc
      if (key === 'recommended') return { label: s.label, key, dir: 'asc' };
      if (s.direction === SMALL_FIRST) return { label: s.label, key, dir: 'asc' };
      if (s.direction === LARGE_FIRST) return { label: s.label, key, dir: 'desc' };
      return fail(`並べ替え『${s.label}』の向き`);
    });

  const products: CatalogProduct[] = sheets.products.rows
    .filter((p) => p.visible)
    .map((p) => ({
      id: p.id,
      category: p.category,
      name: p.name,
      icon: p.icon === '' ? null : p.icon,
      isNew: p.isNew,
      soldOut: p.soldOut,
      description: p.description,
      price100g:
        p.price100g === null
          ? (priceOf.get(norm(p.category)) ?? fail(`豆『${p.name}』のカテゴリの価格`))
          : num(p.price100g, `豆『${p.name}』の100g価格`),
      values: buildValues(p.valuesText, sheets.items.rows, items),
    }));

  // 注文時の選択肢。名前の並びは最初に出てくる行の順（有効でない行も数える）。有効な候補がない名前は入れない
  const choiceGroups = new Map<string, CatalogOrderChoice>();
  for (const c of sheets.orderChoices.rows) {
    const group = choiceGroups.get(c.name) ?? { name: c.name, values: [] };
    choiceGroups.set(c.name, group);
    if (c.enabled)
      group.values.push({
        id: c.id,
        value: c.value,
        fee: c.fee === null ? 0 : num(c.fee, `注文時の選択肢『${c.name}』の料金`),
      });
  }
  const orderChoices = [...choiceGroups.values()].filter((g) => g.values.length > 0);

  // 足したアイコン。Catalog に入る豆とカテゴリが使うものだけを、アイコンタブの行の順に入れる
  const usedIcons = new Set(
    [...products.map((p) => p.icon), ...categories.map((c) => c.icon)].filter(
      (i): i is string => i !== null,
    ),
  );
  const addedIcons: Record<string, string> = {};
  for (const r of sheets.addedIcons.rows) if (usedIcons.has(r.name)) addedIcons[r.name] = r.image;

  const texts: Record<string, string> = {};
  for (const t of sheets.texts.rows) if (t.text !== '') texts[t.place] = t.text;

  return {
    catalog: {
      schemaVersion: SCHEMA_VERSION,
      version: meta.version,
      publishedAt: meta.publishedAt,
      settings: buildSettings(sheets),
      texts,
      categories,
      deliveries,
      items,
      filters,
      sorts,
      products,
      orderChoices,
      addedIcons,
    },
    serverSettings: {
      notifyEmail: string(settingValue(sheets.settings, 'notifyEmail'), '通知先メール'),
    },
  };
}
