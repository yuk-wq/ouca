// T3-5（#110）注文時の選択肢、アイコン、送料無料になる豆代の定義（schema.test.ts から分割）。
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  byHeader,
  candidates,
  getCol,
  getList,
  getTab,
  headersOf,
  type HeaderRows,
} from '../../../test/helpers/schema-helpers';
import type {
  AddedIconRow,
  DeliveryRow,
  OrderChoiceRow,
  OrderLineRow,
  ValidatedTab,
} from '../../shared/types';
import * as schema from './schema';
import { ID_PREFIXES, INITIAL_ROWS, TABS } from './schema';

describe('T3-5（#110）注文時の選択肢、アイコン、送料無料になる豆代の定義', () => {
  const TAB_ORDER = TABS.map((t) => t.name as string);

  describe('シナリオ: 注文時の選択肢タブの初期の行は空である', () => {
    it('注文時の選択肢タブとアイコンタブは見出しの行だけを持ち、初期の行（INITIAL_ROWS）は持たない', () => {
      for (const name of ['注文時の選択肢', 'アイコン']) {
        const t = getTab(name);
        expect(t.headerRow, name).toBe(1);
        expect(t.columns.length, name).toBeGreaterThan(0);
      }
      const keys = Object.keys(INITIAL_ROWS);
      expect(keys).not.toContain('orderChoices');
      expect(keys).not.toContain('addedIcons');
    });
  });

  describe('タブの置き場・名前・判定・ID の先頭文字', () => {
    it('受け取り方法の次に注文時の選択肢・アイコンが並び、種別・ID 接頭辞・管理列が合う', () => {
      const i = TAB_ORDER.indexOf('受け取り方法');
      expect(TAB_ORDER.slice(i, i + 3)).toEqual(['受け取り方法', '注文時の選択肢', 'アイコン']);
      expect(schema.MENU_TABS.orderChoices).toBe('注文時の選択肢');
      expect(schema.MENU_TABS.addedIcons).toBe('アイコン');
      expect(schema.MENU_TABS.options).toBe('選択肢');
      expect(ID_PREFIXES['注文時の選択肢']).toBe('o');
      expect(ID_PREFIXES['アイコン']).toBe('a');
      for (const name of ['注文時の選択肢', 'アイコン']) {
        const t = getTab(name);
        expect([t.kind, t.hidden, t.color, t.protection, t.inSetupCheck], name).toEqual([
          'ownerInput',
          true,
          'gray',
          'headerAndManagedColumns',
          true,
        ]);
        const cols = t.columns;
        expect([cols[0]?.header, cols[0]?.field, cols[0]?.managed], name).toEqual([
          'ID',
          'id',
          true,
        ]);
        expect(cols[cols.length - 1]?.header, name).toBe('更新番号');
      }
    });
  });

  describe('列の並びと必須', () => {
    it('注文時の選択肢とアイコンの列順・必須・既定値・管理外設定が正しい', () => {
      expect(headersOf('注文時の選択肢')).toEqual([
        'ID',
        '選択肢の名前',
        '候補',
        '料金',
        '有効',
        '更新番号',
      ]);
      expect(headersOf('アイコン')).toEqual(['ID', '名前', '画像', '更新番号']);
      for (const [tab, h] of [
        ['注文時の選択肢', '選択肢の名前'],
        ['注文時の選択肢', '候補'],
        ['アイコン', '名前'],
        ['アイコン', '画像'],
      ] as const)
        expect(getCol(tab, h).required, `${tab}の${h}`).toBe(true);
      expect(getCol('注文時の選択肢', '料金').required).toBe(false);
      expect(getCol('注文時の選択肢', '有効').defaultValue).toBe(true);
      for (const [tab, h] of [
        ['注文時の選択肢', '選択肢の名前'],
        ['注文時の選択肢', '候補'],
        ['注文時の選択肢', '料金'],
        ['アイコン', '名前'],
        ['アイコン', '画像'],
      ] as const)
        expect(getCol(tab, h).managed, `${tab}の${h}`).toBe(false);
    });
  });

  describe('受け取り方法の送料無料になる豆代', () => {
    it('料金の次にあり、整数・任意・管理外・既定値空で、初期2行は null', () => {
      const headers = headersOf('受け取り方法');
      expect(headers.indexOf('送料無料になる豆代')).toBe(headers.indexOf('料金') + 1);
      const c = getCol('受け取り方法', '送料無料になる豆代');
      expect([c.field, c.valueType, c.required, c.managed, c.defaultValue]).toEqual([
        'freeShippingFrom',
        'integer',
        false,
        false,
        '',
      ]);
      expect(INITIAL_ROWS.deliveries).toHaveLength(2);
      for (const d of INITIAL_ROWS.deliveries) expect(d.freeShippingFrom, d.name).toBeNull();
    });
  });

  describe('シナリオ: 注文明細の行は、注文時点のカテゴリと選択肢と料金を持つ', () => {
    it('列位置・欄名・型・非表示・既定値と OrderLineRow 型が一致する', () => {
      const headers = headersOf('注文明細');
      expect(headers.indexOf('カテゴリ')).toBe(headers.indexOf('豆名') + 1);
      expect(headers.indexOf('選択肢の料金')).toBe(headers.indexOf('100g価格') + 1);
      expect(headers.indexOf('選択肢')).toBe(headers.indexOf('項目の値') + 1);
      expect(getCol('注文明細', 'カテゴリ').field).toBe('category');
      expect([
        getCol('注文明細', '選択肢の料金').field,
        getCol('注文明細', '選択肢の料金').valueType,
      ]).toEqual(['choicesFee', 'integer']);
      const choices = getCol('注文明細', '選択肢');
      expect([choices.field, choices.valueType, choices.hidden]).toEqual(['choices', 'json', true]);
      expect(choices.validation).toEqual({ type: 'none' });
      for (const h of ['カテゴリ', '選択肢の料金', '選択肢'])
        expect(getCol('注文明細', h).defaultValue, h).toBe('');
      expectTypeOf<OrderLineRow['category']>().toEqualTypeOf<string>();
      expectTypeOf<OrderLineRow['choices']>().toEqualTypeOf<Record<string, string>>();
      expectTypeOf<OrderLineRow['choicesFee']>().toEqualTypeOf<number>();
    });
  });

  describe('シナリオ: 豆とカテゴリのアイコンの候補に、足したアイコンが入る', () => {
    it('_リスト の icons がアイコンタブの名前を参照し、重複・空欄を除いて候補を返す', () => {
      expect(getList('icons').sources).toContainEqual(
        expect.objectContaining({ tab: 'アイコン', header: '名前' }),
      );
      const list = getList('icons');
      expect(
        candidates(list, { アイコン: byHeader('アイコン', [{ name: '追加_ゲイシャ' }]) }),
      ).toEqual([...list.builtins, '追加_ゲイシャ']);
      const rows: HeaderRows = {
        アイコン: byHeader('アイコン', [
          { name: '追加_季節' },
          { name: '追加_ゲイシャ' },
          { name: '追加_季節' },
          { name: '' },
        ]),
      };
      expect(candidates(list, rows)).toEqual(['追加_季節', '追加_ゲイシャ']);
      for (const tab of ['豆', 'カテゴリ'])
        expect(getCol(tab, 'アイコン').validation).toEqual({
          type: 'dropdown',
          source: { kind: 'list', list: 'icons' },
        });
    });
  });

  describe('types.ts の変更（型チェックで確認する）', () => {
    it('OrderChoiceRow / AddedIconRow / DeliveryRow / ValidatedTab の型が合う', () => {
      expectTypeOf<OrderChoiceRow>().toHaveProperty('id');
      expectTypeOf<OrderChoiceRow>().toHaveProperty('revision');
      expectTypeOf<AddedIconRow>().toHaveProperty('id');
      expectTypeOf<AddedIconRow>().toHaveProperty('revision');
      expectTypeOf<OrderChoiceRow['fee']>().toEqualTypeOf<number | null>();
      expectTypeOf<OrderChoiceRow['enabled']>().toEqualTypeOf<boolean>();
      expectTypeOf<DeliveryRow['freeShippingFrom']>().toEqualTypeOf<number | null>();
      expectTypeOf<'注文時の選択肢'>().toExtend<ValidatedTab>();
      expectTypeOf<'アイコン'>().toExtend<ValidatedTab>();
    });
  });
});
