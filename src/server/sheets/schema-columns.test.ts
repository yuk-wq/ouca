// T2-2（#13）列の既定値と、タブの列定義・型定義の一致（schema.test.ts から分割）。
import { describe, expect, it } from 'vitest';
import {
  allColumns,
  allKeys,
  dropdownValues,
  exactKeys,
  expectFieldsMatch,
  getCol,
  getTab,
  sorted,
} from '../../../test/helpers/schema-helpers';
import type {
  AddedIconRow,
  BandRow,
  CategoryRow,
  CustomerRow,
  DeliveryRow,
  DisplayLabel,
  FilterRow,
  ItemKindLabel,
  ItemRow,
  OrderChoiceRow,
  OrderLineRow,
  OrderRow,
  OrderStatus,
  ProductRow,
  PublishHistoryEntry,
  SortDirectionLabel,
  SortRow,
  TextRow,
} from '../../shared/types';
import { TABS } from './schema';

describe('T2-2 列の既定値と設計書の一致', () => {
  describe('シナリオ: 列と設定の行と文言の行に、「列と行の追加」用の既定値がある', () => {
    it('固定の列はすべて既定値を持ち、更新番号は 0、ID と文字は空文字', () => {
      expect(allColumns().length).toBeGreaterThan(0);
      for (const { tab, col } of allColumns()) {
        const at = `${tab.name}の${col.header}`;
        expect(col.defaultValue, at).not.toBeUndefined();
        if (col.field === 'revision') expect(col.defaultValue, at).toBe(0);
        else if (col.field === 'id') expect(col.defaultValue, at).toBe('');
        else if (col.valueType === 'text') expect(col.defaultValue, at).toBe('');
      }
    });
    it('チェックボックスの既定値は、オンにする6列のほかは、すべてオフ', () => {
      const on = new Set([
        '受け取り方法/有効',
        '注文時の選択肢/有効',
        '絞り込み/使う',
        '並べ替え/使う',
        '項目/カードに出す',
        '項目/詳細に出す',
      ]);
      const seen = new Set<string>();
      for (const { tab, col } of allColumns())
        if (col.validation.type === 'checkbox') {
          const key = `${tab.name}/${col.header}`;
          seen.add(key);
          expect(col.defaultValue, key).toBe(on.has(key));
        }
      for (const k of on) expect(seen, k).toContain(k);
    });
  });

  describe('シナリオ: タブの列が設計書と一致する', () => {
    it('列の欄名が、行の型の欄と対応する（行の型の欄がすべて列にあり、列にない欄がない）', () => {
      expectFieldsMatch(
        'カテゴリ',
        allKeys<CategoryRow>({
          id: true,
          name: true,
          price100g: true,
          decaf: true,
          icon: true,
          description: true,
          discontinued: true,
          revision: true,
        }),
      );
      expectFieldsMatch(
        '受け取り方法',
        allKeys<DeliveryRow>({
          id: true,
          name: true,
          fee: true,
          freeShippingFrom: true,
          description: true,
          enabled: true,
          revision: true,
        }),
      );
      expectFieldsMatch(
        '項目',
        allKeys<ItemRow>({
          id: true,
          name: true,
          kind: true,
          levels: true,
          endLow: true,
          endHigh: true,
          display: true,
          group: true,
          onCard: true,
          onDetail: true,
          revision: true,
        }),
      );
      expectFieldsMatch(
        '区分け',
        allKeys<BandRow>({
          id: true,
          item: true,
          name: true,
          from: true,
          to: true,
          revision: true,
        }),
      );
      expectFieldsMatch(
        '絞り込み',
        allKeys<FilterRow>({ id: true, label: true, target: true, enabled: true, revision: true }),
      );
      expectFieldsMatch(
        '並べ替え',
        allKeys<SortRow>({
          id: true,
          label: true,
          target: true,
          direction: true,
          enabled: true,
          revision: true,
        }),
      );
      expectFieldsMatch('文言', allKeys<TextRow>({ place: true, text: true, revision: true }));
      expectFieldsMatch(
        '豆',
        allKeys<ProductRow>({
          id: true,
          revision: true,
          values: true,
          visible: true,
          discontinued: true,
          soldOut: true,
          isNew: true,
          category: true,
          name: true,
          icon: true,
          emoji: true,
          tags: true,
          description: true,
          price100g: true,
        }),
      );
      expectFieldsMatch(
        'DB',
        allKeys<OrderRow>({
          status: true,
          orderNo: true,
          receivedAt: true,
          name: true,
          delivery: true,
          subtotal: true,
          shipping: true,
          total: true,
          grams: true,
          summary: true,
          favoriteNames: true,
          favoriteIds: true,
          note: true,
          requestId: true,
          deviceId: true,
        }),
      );
      expectFieldsMatch(
        '注文明細',
        allKeys<OrderLineRow>({
          orderNo: true,
          receivedAt: true,
          name: true,
          productId: true,
          productName: true,
          grams: true,
          price100g: true,
          lineTotal: true,
          values: true,
          category: true,
          choices: true,
          choicesFee: true,
        }),
      );
      expectFieldsMatch(
        '注文時の選択肢',
        allKeys<OrderChoiceRow>({
          id: true,
          name: true,
          value: true,
          fee: true,
          enabled: true,
          revision: true,
        }),
      );
      expectFieldsMatch(
        'アイコン',
        allKeys<AddedIconRow>({ id: true, name: true, image: true, revision: true }),
      );
      expectFieldsMatch(
        'お客さん',
        allKeys<CustomerRow>({
          orderName: true,
          mergedName: true,
          confirmed: true,
          reason: true,
          firstOrderedAt: true,
          orderCount: true,
        }),
      );
    });
    it('1つのタブの中で、見出しも欄名も重ならず、チェックボックス・整数の入力規則と valueType が合う', () => {
      for (const t of TABS) {
        expect(new Set(t.columns.map((c) => c.header)).size, t.name).toBe(t.columns.length);
        expect(new Set(t.columns.map((c) => c.field)).size, t.name).toBe(t.columns.length);
      }
      for (const { tab, col } of allColumns()) {
        const at = `${tab.name}の${col.header}`;
        expect(col.validation.type === 'checkbox', at).toBe(col.valueType === 'boolean');
        if (col.validation.type === 'dropdown' && col.validation.source.kind === 'integers')
          expect(col.valueType, at).toBe('integer');
      }
    });
    it('行の型で number か number | null の欄の列は整数、boolean の欄の列は真偽で、ほかの欄の列はどちらでもない', () => {
      type Ints<R> = { [K in keyof R as R[K] extends number | null ? K : never]-?: true };
      type Bools<R> = { [K in keyof R as R[K] extends boolean ? K : never]-?: true };
      const expectValueTypes = (tab: string, ints: string[], bools: string[]): void => {
        for (const c of getTab(tab).columns) {
          const expected = ints.includes(c.field)
            ? 'integer'
            : bools.includes(c.field)
              ? 'boolean'
              : undefined;
          const at = `${tab}の${c.header}`;
          if (expected) expect(c.valueType, at).toBe(expected);
          else expect(['integer', 'boolean'], at).not.toContain(c.valueType);
        }
      };
      expectValueTypes(
        'カテゴリ',
        exactKeys<Ints<CategoryRow>>()({ price100g: true, revision: true }),
        exactKeys<Bools<CategoryRow>>()({ decaf: true, discontinued: true }),
      );
      expectValueTypes(
        '受け取り方法',
        exactKeys<Ints<DeliveryRow>>()({ fee: true, freeShippingFrom: true, revision: true }),
        exactKeys<Bools<DeliveryRow>>()({ enabled: true }),
      );
      expectValueTypes(
        '豆',
        exactKeys<Ints<ProductRow>>()({ price100g: true, revision: true }),
        exactKeys<Bools<ProductRow>>()({
          visible: true,
          discontinued: true,
          soldOut: true,
          isNew: true,
        }),
      );
      expectValueTypes(
        '項目',
        exactKeys<Ints<ItemRow>>()({ levels: true, revision: true }),
        exactKeys<Bools<ItemRow>>()({ onCard: true, onDetail: true }),
      );
      expectValueTypes(
        '区分け',
        exactKeys<Ints<BandRow>>()({ from: true, to: true, revision: true }),
        exactKeys<Bools<BandRow>>()({}),
      );
      expectValueTypes(
        '絞り込み',
        exactKeys<Ints<FilterRow>>()({ revision: true }),
        exactKeys<Bools<FilterRow>>()({ enabled: true }),
      );
      expectValueTypes(
        '並べ替え',
        exactKeys<Ints<SortRow>>()({ revision: true }),
        exactKeys<Bools<SortRow>>()({ enabled: true }),
      );
      expectValueTypes(
        '文言',
        exactKeys<Ints<TextRow>>()({ revision: true }),
        exactKeys<Bools<TextRow>>()({}),
      );
      expectValueTypes(
        'DB',
        exactKeys<Ints<OrderRow>>()({ subtotal: true, shipping: true, total: true, grams: true }),
        exactKeys<Bools<OrderRow>>()({}),
      );
      expectValueTypes(
        '注文明細',
        exactKeys<Ints<Omit<OrderLineRow, 'values' | 'choices'>>>()({
          grams: true,
          price100g: true,
          lineTotal: true,
          choicesFee: true,
        }),
        exactKeys<Bools<Omit<OrderLineRow, 'values' | 'choices'>>>()({}),
      );
      expectValueTypes(
        '注文時の選択肢',
        exactKeys<Ints<OrderChoiceRow>>()({ fee: true, revision: true }),
        exactKeys<Bools<OrderChoiceRow>>()({ enabled: true }),
      );
      expectValueTypes(
        'アイコン',
        exactKeys<Ints<AddedIconRow>>()({ revision: true }),
        exactKeys<Bools<AddedIconRow>>()({}),
      );
      expectValueTypes(
        '_公開の履歴',
        exactKeys<Ints<PublishHistoryEntry>>()({ schemaVersion: true }),
        exactKeys<Bools<PublishHistoryEntry>>()({}),
      );
      expectValueTypes(
        'お客さん',
        exactKeys<Ints<CustomerRow>>()({ orderCount: true }),
        exactKeys<Bools<CustomerRow>>()({ confirmed: true }),
      );
    });
    it('値のプルダウンの候補は行の型の選べる値と同じで、区分けの範囲上限は段階の数の上限と一致する', () => {
      const kinds = allKeys<Record<ItemKindLabel, unknown>>({
        段階評価: true,
        '選択式（単一選択）': true,
        '選択式（複数選択）': true,
        有無: true,
      });
      const displays = allKeys<Record<DisplayLabel, unknown>>({
        ドット: true,
        豆アイコン: true,
        バー: true,
        チップ: true,
      });
      const directions = allKeys<Record<Exclude<SortDirectionLabel, ''>, unknown>>({
        小さい順: true,
        大きい順: true,
      });
      const statuses = allKeys<Record<OrderStatus, unknown>>({
        新規: true,
        確認済み: true,
        渡し済み: true,
        キャンセル: true,
      });
      expect(sorted(dropdownValues('項目', '種類'))).toEqual(sorted(kinds));
      expect(sorted(dropdownValues('項目', '表示のしかた'))).toEqual(sorted(displays));
      expect(sorted(dropdownValues('並べ替え', '向き'))).toEqual(sorted(directions));
      expect(sorted(dropdownValues('DB', '状態'))).toEqual(sorted(statuses));

      const range = (tab: string, h: string) => {
        const v = getCol(tab, h).validation;
        if (v.type !== 'dropdown' || v.source.kind !== 'integers') throw new Error(`${tab}/${h}`);
        return v.source;
      };
      const levels = range('項目', '段階の数');
      for (const h of ['から', 'まで']) expect(range('区分け', h).to, h).toBe(levels.to);
    });
  });
});
