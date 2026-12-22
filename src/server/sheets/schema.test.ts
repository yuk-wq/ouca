// T2-2（#13）スプレッドシート構成の定義。タブ定義・見出し・ID/更新番号列・設定/選択肢/注文/豆の列構造と、
// schema.ts の外へのタブ名禁止の中核テスト。ほかのテストは schema-*.test.ts に分けている。
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  TABLE_TABS,
  allColumns,
  allKeys,
  getCol,
  getTab,
  headersOf,
  nth,
  sorted,
} from '../../../test/helpers/schema-helpers';
import type { SettingsRow } from '../../shared/types';
import * as schema from './schema';
import {
  ID_PREFIXES,
  OPTIONS_TAB,
  SETTING_ROWS,
  TABS,
  findHeaderIndex,
  normalizeHeader,
} from './schema';

describe('T2-2 スプレッドシート構成の定義', () => {
  describe('シナリオアウトライン: 設計書のタブが定義にある', () => {
    it('設計書 §2 のタブと _コード が、定義にある', () => {
      expect(TABS.map((t) => t.name)).toEqual(
        expect.arrayContaining([
          '豆',
          'ダッシュボード',
          'DB',
          '設定',
          'カテゴリ',
          '受け取り方法',
          '注文時の選択肢',
          'アイコン',
          '項目',
          '選択肢',
          '区分け',
          '絞り込み',
          '並べ替え',
          '文言',
          'お客さん',
          '注文明細',
          '_公開データ',
          '_公開の履歴',
          '_記録',
          '_リスト',
          '_コード',
        ]),
      );
    });
    it('タブの名前に重なりがない', () => {
      const names = TABS.map((t) => t.name);
      expect(new Set(names).size).toBe(names.length);
    });
  });

  describe('シナリオ: 管理タブがない', () => {
    it('管理タブがなく、ボタン、状態の表示、毎週の設定、スマホ用のチェックボックスの定義がない', () => {
      expect(TABS.length).toBeGreaterThan(0);
      expect(TABS.some((t) => t.name.includes('管理'))).toBe(false);
      const exported = Object.keys(schema).join(' ');
      expect(exported).not.toMatch(/button|ボタン|status|weekly|mobile|checkbox/i);
    });
  });

  describe('シナリオ: 行を表として持つタブの見出しは1行目にあり、表でないタブは見出しの行を持たない', () => {
    it('見出しが1行目にあるのは表の17タブで、ほかは見出しの行も列も持たない', () => {
      expect(sorted(TABS.filter((t) => t.headerRow === 1).map((t) => t.name))).toEqual(
        sorted(TABLE_TABS),
      );
      for (const t of TABS.filter((x) => x.headerRow === null)) {
        expect(t.columns, t.name).toEqual([]);
      }
    });
    it('見出しの行は、表のタブだけが保護する', () => {
      for (const t of TABS) expect(t.headerProtected, t.name).toBe(t.headerRow === 1);
    });
  });

  describe('シナリオ: 見出しを探すとき、前後の空白を取り除く', () => {
    it('半角と全角の空白を、前後から取り除く', () => {
      expect(normalizeHeader(' 名前')).toBe('名前');
      expect(normalizeHeader('名前　')).toBe('名前');
      expect(normalizeHeader('　 名前 　')).toBe('名前');
    });
    it('見出しの中の空白は残す', () => {
      expect(normalizeHeader('100g 価格')).toBe('100g 価格');
    });
    it('空欄と空白だけは、空の文字になる', () => {
      expect(normalizeHeader('')).toBe('');
      expect(normalizeHeader(' 　 ')).toBe('');
    });
    it('見出しの文字で列を探す（前後の空白があっても見つかる）', () => {
      expect(findHeaderIndex(['ID', ' 名前', '価格　'], '名前')).toBe(1);
      expect(findHeaderIndex(['ID', ' 名前', '価格　'], '価格')).toBe(2);
    });
    it('ないときは -1、見つかったうち最初の列を返す', () => {
      expect(findHeaderIndex(['ID', '名前'], '説明')).toBe(-1);
      expect(findHeaderIndex([], '名前')).toBe(-1);
      expect(findHeaderIndex(['名前', '名前'], '名前')).toBe(0);
    });
  });

  describe('シナリオ: 6つのタブに、ID の列が先頭にある', () => {
    it('ID の列があるタブは ID_PREFIXES のタブと同じで、どのタブも ID が先頭の保護する列', () => {
      const withId = TABS.filter((t) =>
        t.columns.some((c) => c.header === 'ID' || c.field === 'id'),
      );
      expect(sorted(withId.map((t) => t.name))).toEqual(sorted(Object.keys(ID_PREFIXES)));
      for (const t of withId) {
        const first = nth(t.columns, 0);
        expect([first.header, first.field, first.managed], t.name).toEqual(['ID', 'id', true]);
      }
    });
    it('ID の先頭の英字は、豆が b で、ほかは1文字の英小文字で、すべて違う', () => {
      expect(ID_PREFIXES['豆']).toBe('b');
      const all = Object.values(ID_PREFIXES);
      for (const p of all) expect(p).toMatch(/^[a-z]$/);
      expect(new Set(all).size).toBe(all.length);
    });
  });

  describe('シナリオ: 文言、設定、選択肢のタブには、ID の列がない', () => {
    it('3つのタブに ID の列がない', () => {
      for (const name of ['文言', '設定', '選択肢'])
        expect(getTab(name).columns.some((c) => c.header === 'ID' || c.field === 'id')).toBe(false);
    });
  });

  describe('シナリオ: 豆タブの ID は先頭の列で、更新番号は最後の列にある', () => {
    it('更新番号の列があるのは11タブで、すべて保護する。位置は、すべて最後', () => {
      const withRevision = TABS.filter((t) => t.columns.some((c) => c.field === 'revision'));
      expect(sorted(withRevision.map((t) => t.name))).toEqual(
        sorted([
          '豆',
          '設定',
          'カテゴリ',
          '受け取り方法',
          '注文時の選択肢',
          'アイコン',
          '項目',
          '区分け',
          '絞り込み',
          '並べ替え',
          '文言',
        ]),
      );
      for (const t of withRevision) {
        const i = t.columns.findIndex((c) => c.field === 'revision');
        const c = nth(t.columns, i);
        expect([c.header, c.managed], t.name).toEqual(['更新番号', true]);
        expect(i, t.name).toBe(t.columns.length - 1);
      }
    });
  });

  describe('シナリオ: 設定タブは、設定名、値、説明、更新番号の列を持ち、更新番号は行ごとにある', () => {
    it('列は、設定名、値、説明、更新番号の順で、項目の列はない', () => {
      expect(headersOf('設定')).toEqual(['設定名', '値', '説明', '更新番号']);
    });
    it('SettingsRow の更新番号は、設定ごとに持つ形になる（仮の案 revisions。types.ts を直す）', () => {
      expectTypeOf<SettingsRow>().toHaveProperty('revisions');
    });
  });

  describe('シナリオ: 設定タブに、受付中、受付停止の文言、お知らせがある', () => {
    it('設定の行に、受付中、受付停止の文言、お知らせがあり、設定名が重ならない', () => {
      const names = SETTING_ROWS.map((r) => r.name);
      expect(names).toEqual(expect.arrayContaining(['受付中', '受付停止の文言', 'お知らせ']));
      expect(new Set(names).size).toBe(names.length);
    });
    it('設定の行の欄名は、SettingsRow の値の欄と1対1', () => {
      const keys = allKeys<Omit<SettingsRow, 'revision' | 'revisions'>>({
        accepting: true,
        closedMessage: true,
        notice: true,
        guide: true,
        maxTypes: true,
        maxTotalGrams: true,
        minGrams: true,
        maxGramsPerItem: true,
        stepGrams: true,
        gramsPerCup: true,
        favoritesEnabled: true,
        aggregationPeriod: true,
        notifyEmail: true,
      });
      expect(sorted(SETTING_ROWS.map((r) => r.field))).toEqual(sorted(keys));
    });
    it('入力の種類に合った既定値と説明がある（選択式は候補があり、既定値は候補の1つ）', () => {
      for (const r of SETTING_ROWS) {
        expect(r.description, r.name).not.toBe('');
        if (r.input === 'checkbox') expect(typeof r.defaultValue, r.name).toBe('boolean');
        else if (r.input === 'integer') expect(Number.isInteger(r.defaultValue), r.name).toBe(true);
        else expect(typeof r.defaultValue, r.name).toBe('string');
        if (r.input === 'dropdown') expect(r.options, r.name).toContain(r.defaultValue);
        else expect(r.options, r.name).toBeUndefined();
      }
    });
    it('量の既定値は、1種類の最小 ≦ 1種類の上限 ≦ 合計の上限で、刻みで割り切れる', () => {
      const d = Object.fromEntries(SETTING_ROWS.map((r) => [r.field, r.defaultValue])) as Record<
        string,
        number
      >;
      expect(d['minGrams']).toBeLessThanOrEqual(d['maxGramsPerItem'] as number);
      expect(d['maxGramsPerItem']).toBeLessThanOrEqual(d['maxTotalGrams'] as number);
      for (const k of ['minGrams', 'maxGramsPerItem', 'maxTotalGrams'])
        expect((d[k] as number) % (d['stepGrams'] as number), k).toBe(0);
    });
  });

  describe('シナリオ: 選択肢タブは、1行目が項目名、2行目が更新番号、3行目から下が候補である', () => {
    it('1行目、2行目、3行目の順で、候補は3行目から下。列の数に上限はない', () => {
      expect(OPTIONS_TAB.headerRow).toBe(1);
      expect(OPTIONS_TAB.revisionRow).toBe(2);
      expect(OPTIONS_TAB.firstOptionRow).toBe(3);
      expect(OPTIONS_TAB.maxColumns).toBeNull();
    });
  });

  describe('シナリオ: ほかのタブの更新番号は、定義の最後の列にある', () => {
    it('7つのタブの最後の列が更新番号', () => {
      for (const name of [
        'カテゴリ',
        '受け取り方法',
        '項目',
        '区分け',
        '絞り込み',
        '並べ替え',
        '文言',
      ]) {
        const last = nth(getTab(name).columns, getTab(name).columns.length - 1);
        expect(last.header, name).toBe('更新番号');
      }
    });
  });

  describe('シナリオ: 注文の状態と名寄せの確定は更新番号の対象にしない', () => {
    it.each(['DB', 'お客さん'])('「%s」に更新番号の列がない', (name) => {
      expect(getTab(name).columns.length).toBeGreaterThan(0);
      expect(getTab(name).columns.some((c) => c.field === 'revision')).toBe(false);
    });
  });

  describe('シナリオ: 豆タブの項目の値は、固定の列「項目の値」の1つのセルに JSON で持つ', () => {
    it('豆タブに、欄名 values、JSON の列「項目の値」があり、ほかの固定の列の後にある', () => {
      const t = getTab('豆');
      const i = t.columns.findIndex((c) => c.field === 'values');
      expect(i).toBeGreaterThanOrEqual(0);
      const c = nth(t.columns, i);
      expect(c.header).toBe('項目の値');
      expect(c.valueType).toBe('json');
      const others = t.columns.filter((x) => x.field !== 'values' && x.field !== 'revision');
      for (const o of others) expect(t.columns.indexOf(o), o.header).toBeLessThan(i);
    });
    it('項目の値の列と JSON の列は入力規則を持たず、values 欄はすべて json', () => {
      const c = getCol('豆', '項目の値');
      expect(c.validation).toEqual({ type: 'none' });
      expect([c.required, c.managed]).toEqual([false, false]);
      const jsonCols = allColumns().filter(({ col }) => col.valueType === 'json');
      expect(jsonCols.length).toBeGreaterThan(0);
      for (const { tab, col } of jsonCols)
        expect(col.validation, `${tab.name}の${col.header}`).toEqual({ type: 'none' });
      const objectFields = allColumns().filter(({ col }) => col.field === 'values');
      expect(objectFields.length).toBeGreaterThan(1);
      for (const { tab, col } of objectFields)
        expect(col.valueType, `${tab.name}の${col.header}`).toBe('json');
    });
  });

  describe('シナリオ: 豆とカテゴリに取扱終了の列がある', () => {
    it.each(['豆', 'カテゴリ'])('「%s」の取扱終了はチェックボックス', (name) => {
      const c = getCol(name, '取扱終了');
      expect(c.field).toBe('discontinued');
      expect(c.validation).toEqual({ type: 'checkbox' });
    });
  });

  describe('シナリオ: 初期設定と公開時の検証が同じ定義を使う', () => {
    // src/server と src/shared の、schema.ts と テスト以外のファイルに、タブの名前の文字列がない。
    // 調査用の書き出しの文言のファイル（server/export/texts.ts）は、タブを指さず、別名の頭に付ける語（お客さん）をタブの名前と同じ文字で持つので除く
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((f) => {
        const p = join(dir, f);
        return statSync(p).isDirectory() ? walk(p) : [p];
      });
    const src = resolve(__dirname, '../..');
    const files = [...walk(join(src, 'server')), ...walk(join(src, 'shared'))].filter(
      (p) =>
        p.endsWith('.ts') &&
        !p.endsWith('.test.ts') &&
        !p.endsWith('sheets/schema.ts') &&
        !p.endsWith('server/export/texts.ts'),
    );
    it('タブの名前を、schema.ts のほかに文字列として持たない', () => {
      expect(TABS.length).toBeGreaterThan(0);
      expect(files.length).toBeGreaterThan(0);
      for (const f of files) {
        const text = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
        for (const t of TABS) {
          for (const q of ["'", '"', '`'])
            expect(text.includes(`${q}${t.name}${q}`), `${f} に ${q}${t.name}${q}`).toBe(false);
        }
      }
    });
  });
});
