// T2-2（#13）プルダウン候補・保護・条件付き書式・初期の行・T3-3 検証タブ（schema.test.ts から分割）。
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  allColumns,
  byHeader,
  candidates,
  dropdownValues,
  getCol,
  getList,
  getTab,
  headersOf,
  initialRows,
  nth,
  sorted,
  type HeaderRows,
} from '../../../test/helpers/schema-helpers';
import type {
  BandRow,
  CategoryRow,
  DeliveryRow,
  FilterRow,
  ItemRow,
  SortRow,
  ValidatedTab,
} from '../../shared/types';
import * as schema from './schema';
import {
  CONDITIONAL_FORMAT_COLORS,
  INITIAL_ROWS,
  LISTS,
  OPTIONS_TAB,
  PROTECTION_STYLE,
  TABS,
} from './schema';

describe('T2-2 プルダウン・保護・書式・初期の行・T3-3 検証タブ', () => {
  describe('シナリオ: 豆タブのカテゴリのプルダウンの候補は、取扱終了のカテゴリを除く', () => {
    it('豆のカテゴリの列は _リスト の categories を指し、取扱終了でないカテゴリの名前だけを候補にする', () => {
      expect(getCol('豆', 'カテゴリ').validation).toEqual({
        type: 'dropdown',
        source: { kind: 'list', list: 'categories' },
      });
      const rows: HeaderRows = {
        カテゴリ: byHeader('カテゴリ', [
          { name: 'A', discontinued: false },
          { name: 'B', discontinued: true },
          { name: 'C', discontinued: false },
        ]),
      };
      expect(candidates(getList('categories'), rows)).toEqual(['A', 'C']);
      expect(
        candidates(getList('categories'), {
          カテゴリ: [
            { 名前: 'A', 取扱終了: '' },
            { 名前: 'B' },
            { 名前: 'C', 取扱終了: true },
            { 名前: 'D', 取扱終了: false },
          ],
        }),
      ).toEqual(['A', 'B', 'D']);
      expect(
        candidates(getList('categories'), {
          カテゴリ: [
            { 名前: ' A　', 取扱終了: false },
            { 名前: 'A', 取扱終了: false },
            { 名前: '　 ', 取扱終了: false },
          ],
        }),
      ).toEqual(['A']);
    });
    it('filterTargets は重複・空欄・組み込み重複を除き、グループは段階評価の行からだけ取る', () => {
      expect(
        candidates(getList('filterTargets'), {
          項目: byHeader('項目', [
            { name: 'x', kind: '段階評価', group: 'G' },
            { name: 'y', kind: '段階評価', group: 'G' },
            { name: 'z', kind: '段階評価', group: '' },
          ]),
        }),
      ).toEqual([...getList('filterTargets').builtins, 'x', 'y', 'z', 'G']);
      expect(
        candidates(getList('filterTargets'), {
          項目: byHeader('項目', [
            { name: 'デカフェ', kind: '段階評価', group: '' },
            { name: 'x', kind: '段階評価', group: 'お気に入り' },
          ]),
        }),
      ).toEqual([...getList('filterTargets').builtins, 'x']);
      expect(
        candidates(getList('filterTargets'), {
          項目: byHeader('項目', [
            { name: 'x', kind: '段階評価', group: 'G1' },
            { name: 'y', kind: '選択式（複数選択）', group: 'G2' },
            { name: 'z', kind: '有無', group: 'G3' },
          ]),
        }),
      ).toEqual([...getList('filterTargets').builtins, 'x', 'y', 'z', 'G1']);
    });
    it('_リスト の参照先と列が一意で、全リストが列のプルダウンから参照される', () => {
      for (const l of LISTS)
        for (const src of l.sources) {
          expect(headersOf(src.tab), `${l.name}`).toContain(src.header);
          if (src.where) expect(headersOf(src.tab), `${l.name} の条件`).toContain(src.where.header);
        }
      expect(new Set(LISTS.map((l) => l.column)).size).toBe(LISTS.length);
      const names = new Set(LISTS.map((l) => l.name));
      const used = new Set<string>();
      for (const { tab, col } of allColumns())
        if (col.validation.type === 'dropdown' && col.validation.source.kind === 'list') {
          expect(names, `${tab.name}の${col.header}`).toContain(col.validation.source.list);
          used.add(col.validation.source.list);
        }
      expect(used.size).toBeGreaterThan(0);
      expect(sorted(LISTS.map((l) => l.name))).toEqual(sorted([...used]));
    });
  });

  describe('シナリオ: 見出しとスクリプトが管理する列は保護されている', () => {
    it('警告つき灰色の保護で、タブ種類に応じた保護範囲と管理列の設定が正しい', () => {
      expect(PROTECTION_STYLE).toEqual({ warningOnly: true, fill: 'gray' });
      for (const t of TABS) {
        const expected =
          t.kind === 'scriptWritten'
            ? 'sheet'
            : t.name === 'ダッシュボード'
              ? 'none'
              : 'headerAndManagedColumns';
        expect(t.protection, t.name).toBe(expected);
      }
      for (const { tab, col } of allColumns())
        if (col.field === 'id' || col.field === 'revision')
          expect(col.managed, `${tab.name}の${col.header}`).toBe(true);
      for (const [tab, h] of [
        ['項目', '項目名'],
        ['文言', '場所'],
        ['設定', '設定名'],
        ['設定', '説明'],
      ] as const)
        expect(getCol(tab, h).managed, `${tab}の${h}`).toBe(true);
      for (const [tab, h] of [
        ['設定', '値'],
        ['文言', '文言'],
        ['お客さん', '集計に使う名前'],
        ['お客さん', '確認'],
      ] as const)
        expect(getCol(tab, h).managed, `${tab}の${h}`).toBe(false);
      for (const c of getTab('DB').columns) expect(c.managed, c.header).toBe(c.header !== '状態');
      expect(OPTIONS_TAB.revisionRowManaged).toBe(true);
    });
  });

  describe('シナリオ: 必須の空欄と使わない欄の条件付き書式がある', () => {
    it('色設定・必須項目・使わない欄の条件が見る欄と値が正しい', () => {
      expect(CONDITIONAL_FORMAT_COLORS).toEqual({ requiredBlank: 'lightRed', unused: 'gray' });
      expect(getCol('豆', '名前').required).toBe(true);
      for (const { tab, col } of allColumns()) {
        if (col.field === 'id' || col.field === 'revision')
          expect(col.required, `${tab.name}の${col.header}`).toBe(false);
        if (col.unusedWhen) {
          expect(
            tab.columns.map((c) => c.field),
            `${tab.name}の${col.header}`,
          ).toContain(col.unusedWhen.field);
          const ref = tab.columns.find((c) => c.field === col.unusedWhen?.field);
          const v = ref?.validation;
          expect(
            v?.type === 'dropdown' && v.source.kind === 'values',
            `${tab.name}の${col.header}`,
          ).toBe(true);
          if (v?.type === 'dropdown' && v.source.kind === 'values') {
            for (const value of col.unusedWhen.notEqualTo)
              expect(v.source.values, `${tab.name}の${col.header}: ${value}`).toContain(value);
          }
        }
      }
      for (const h of ['段階の数', '小さい側の名前', '大きい側の名前'])
        expect(getCol('項目', h).unusedWhen, h).toEqual({
          field: 'kind',
          notEqualTo: ['段階評価'],
        });
      const kinds = dropdownValues('項目', '種類');
      expect(getCol('項目', 'グループ').unusedWhen?.field).toBe('kind');
      expect(
        kinds.filter((k) => getCol('項目', 'グループ').unusedWhen?.notEqualTo.includes(k)),
      ).toEqual(['段階評価']);
      expect(getCol('項目', '表示のしかた').unusedWhen?.field).toBe('kind');
      expect(
        sorted(
          kinds.filter((k) => getCol('項目', '表示のしかた').unusedWhen?.notEqualTo.includes(k)),
        ),
      ).toEqual(sorted(kinds.filter((k) => k !== '有無')));
    });
  });

  describe('シナリオ: 初期の行が現行の設定を再現する', () => {
    const items = INITIAL_ROWS.items;
    const scaleItems = items.filter((i) => i.kind === '段階評価');

    it('初期の項目・欄名・区分け・絞り込み/並べ替え・選択肢・名前重複なし・豆初期データなし', () => {
      expect(items).toHaveLength(6);
      expect(new Set(items.map((i) => i.name)).size).toBe(items.length);
      const lv = getCol('項目', '段階の数').validation;
      if (lv.type !== 'dropdown' || lv.source.kind !== 'integers') throw new Error('段階の数');
      for (const i of items) {
        expect(dropdownValues('項目', '種類'), i.name).toContain(i.kind);
        expect(dropdownValues('項目', '表示のしかた'), i.name).toContain(i.display);
        if (i.kind === '段階評価') {
          expect(i.levels, i.name).toBeGreaterThanOrEqual(lv.source.from);
          expect(i.levels, i.name).toBeLessThanOrEqual(lv.source.to);
        } else expect(i.levels, i.name).toBeNull();
      }
      const check = (tab: string, seeds: object[]) => {
        const fields = getTab(tab)
          .columns.map((c) => c.field)
          .filter((f) => f !== 'id' && f !== 'revision');
        for (const s of seeds)
          expect(sorted(Object.keys(s)), tab).toEqual(sorted(fields as string[]));
      };
      check('カテゴリ', INITIAL_ROWS.categories);
      check('受け取り方法', INITIAL_ROWS.deliveries);
      check('項目', INITIAL_ROWS.items);
      check('区分け', INITIAL_ROWS.bands);
      check('絞り込み', INITIAL_ROWS.filters);
      check('並べ替え', INITIAL_ROWS.sorts);

      const allowed = candidates(getList('scaleItems'), initialRows);
      for (const b of INITIAL_ROWS.bands) expect(allowed, b.name).toContain(b.item);
      for (const item of scaleItems) {
        const bands = INITIAL_ROWS.bands
          .filter((b) => b.item === item.name)
          .sort((a, b) => (a.from ?? 0) - (b.from ?? 0));
        if (bands.length === 0) continue;
        expect(nth(bands, 0).from, item.name).toBe(1);
        expect(nth(bands, bands.length - 1).to, item.name).toBe(item.levels);
        for (let i = 1; i < bands.length; i++)
          expect(nth(bands, i).from, item.name).toBe((nth(bands, i - 1).to ?? 0) + 1);
        for (const b of bands) expect(b.from ?? 0, b.name).toBeLessThanOrEqual(b.to ?? 0);
      }

      const filterTargets = candidates(getList('filterTargets'), initialRows);
      for (const f of INITIAL_ROWS.filters) expect(filterTargets, f.label).toContain(f.target);
      const sortTargets = candidates(getList('sortTargets'), initialRows);
      for (const s of INITIAL_ROWS.sorts) {
        expect(sortTargets, s.label).toContain(s.target);
        if (s.direction !== '')
          expect(dropdownValues('並べ替え', '向き'), s.label).toContain(s.direction);
      }
      const choice = items.filter((i) => i.kind.startsWith('選択式')).map((i) => i.name);
      expect(INITIAL_ROWS.options.map((o) => o.item)).toEqual(choice);
      for (const o of INITIAL_ROWS.options) expect(o.options, o.item).toEqual([]);
      for (const rows of [
        INITIAL_ROWS.categories.map((c) => c.name),
        INITIAL_ROWS.deliveries.map((d) => d.name),
        INITIAL_ROWS.filters.map((f) => f.label),
        INITIAL_ROWS.sorts.map((s) => s.label),
      ])
        expect(new Set(rows).size).toBe(rows.length);
      for (const c of INITIAL_ROWS.categories) expect(c.price100g, c.name).toBeGreaterThan(0);
      for (const d of INITIAL_ROWS.deliveries) expect(d.fee, d.name).toBeGreaterThanOrEqual(0);
      expect(INITIAL_ROWS.categories.some((c) => c.decaf)).toBe(true);
      expect(Object.keys(INITIAL_ROWS)).not.toContain('products');
    });
  });

  describe('シナリオ: 管理画面で足した豆の初期の表示はオフで保存する', () => {
    it('表示の列の既定値はオフ（豆の行を足すときの値の元）', () => {
      expect(getCol('豆', '表示').defaultValue).toBe(false);
      expect(getCol('豆', '表示').validation).toEqual({ type: 'checkbox' });
    });
  });

  describe('types.ts の変更と T3-3（#18）検証するタブの一覧', () => {
    it('6つのタブの行の型に id がある', () => {
      expectTypeOf<CategoryRow>().toHaveProperty('id');
      expectTypeOf<DeliveryRow>().toHaveProperty('id');
      expectTypeOf<ItemRow>().toHaveProperty('id');
      expectTypeOf<BandRow>().toHaveProperty('id');
      expectTypeOf<FilterRow>().toHaveProperty('id');
      expectTypeOf<SortRow>().toHaveProperty('id');
    });
    it('VALIDATED_TABS、MENU_TABS、ValidatedTab の対応が正しい', () => {
      const tabNames = TABS.map((t) => t.name);
      const indexes = schema.VALIDATED_TABS.map((n) => tabNames.indexOf(n));
      expect(indexes.every((i) => i >= 0)).toBe(true);
      expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
      expect(new Set(indexes).size).toBe(indexes.length);
      const expected = TABS.filter(
        (t) => t.name === schema.MENU_TABS.products || t.kind === 'ownerInput',
      ).map((t) => t.name);
      expect([...schema.VALIDATED_TABS]).toEqual(expected);
      const names = Object.values(schema.MENU_TABS);
      for (const n of names) expect(tabNames, n).toContain(n);
      expect(new Set(names)).toEqual(new Set(schema.VALIDATED_TABS));
      expectTypeOf<ValidatedTab>().toEqualTypeOf<(typeof schema.VALIDATED_TABS)[number]>();
      expectTypeOf<ValidatedTab>().toExtend<schema.TabName>();
    });
  });
});
