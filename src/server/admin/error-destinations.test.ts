// #274
// 誤りから移る画面（errorDestination、errorSection。src/shared/admin-destinations.ts）と、設定の誤りの呼び方のテスト。ダミーデータだけを使う。
import { describe, expect, it } from 'vitest';
import {
  addRow,
  baseSheets,
  patch,
  setSetting,
  withGrind,
} from '../../../test/helpers/menu-fixtures';
import { errorDestination, errorSection, type Destination } from '../../shared/admin-destinations';
import { screenTarget } from '../../shared/menu/error-texts';
import { validateMenu } from '../../shared/menu/validate';
import type { MenuSheets } from '../../shared/menu/types';
import type { SettingField, ValidationError } from '../../shared/types';
import { SETTING_ROWS, TABS } from '../sheets/schema';
import { locateRowByName } from './rows';
import { NAME_HEADER, notifyEmailErrors } from './settings';

type Edit = (s: MenuSheets) => void;
const errorsOf = (edit: Edit): ValidationError[] => {
  const sheets = baseSheets();
  edit(sheets);
  return validateMenu(sheets);
};

const app = (
  part: Extract<Destination, { screen: '注文・アプリの設定' }>['part'],
): Destination => ({ screen: '注文・アプリの設定', part });
const reception: Destination = { screen: '受付の停止・再開' };
const analytics = (
  part: Extract<Destination, { screen: '集計・顧客管理' }>['part'],
): Destination => ({ screen: '集計・顧客管理', part });

/** 設定の欄名ごとの、画面の呼び方と移り先 */
const EXPECTED: Record<SettingField, [string, Destination | null]> = {
  accepting: ['受付の停止・再開', reception],
  closedMessage: ['停止中の画面に出す文', reception],
  notice: ['注文アプリ上部に出す案内', reception],
  guide: ['注文前の案内', app('注文前の案内')],
  maxTypes: ['種類数上限', app('注文数量')],
  maxTotalGrams: ['合計上限', app('注文数量')],
  minGrams: ['1種類の最小', app('注文数量')],
  maxGramsPerItem: ['1種類の上限', app('注文数量')],
  stepGrams: ['選択単位', app('注文数量')],
  gramsPerCup: ['1杯あたり', app('注文数量')],
  favoritesEnabled: ['お気に入りを使う', null],
  aggregationPeriod: ['集計の期間', analytics('集計の期間')],
  notifyEmail: ['通知メールの送り先', app('通知メールの送り先')],
};

/** 設定の行がないときと、設定名が重なるときの誤り。通知先メールは公開の検証に入らないので、保存の操作が作る誤り */
function rowErrors(name: string, edit: Edit): ValidationError[] {
  const sheets = baseSheets();
  edit(sheets);
  if (name !== '通知先メール') return validateMenu(sheets).filter((e) => e.tab === '設定');
  const found = locateRowByName(
    '設定',
    NAME_HEADER,
    sheets.settings.rows.map((r) => String(r.name)),
    sheets.settings.rowNumbers,
    name,
  );
  return found.type === 'invalid' ? found.errors : [];
}

const remove =
  (name: string): Edit =>
  (s) => {
    const i = s.settings.rows.findIndex((r) => r.name === name);
    s.settings.rows.splice(i, 1);
    s.settings.rowNumbers.splice(i, 1);
  };
const duplicate =
  (name: string): Edit =>
  (s) =>
    addRow(s.settings, 20, { ...s.settings.rows.find((r) => r.name === name)! });

describe('設定の誤りは、すべての設定に、移り先と画面の呼び方がある', () => {
  it.each(
    SETTING_ROWS.flatMap((s) => [
      [s.name, '行がない', remove(s.name), s.field],
      [s.name, '設定名が重なる', duplicate(s.name), s.field],
    ]) as [string, string, Edit, keyof typeof EXPECTED][],
  )('%s の%s誤り', (name, _case, edit, field) => {
    const errors = rowErrors(name, edit);
    expect(errors.length).toBeGreaterThan(0);
    const [target, destination] = EXPECTED[field];
    for (const e of errors) {
      expect(e).toMatchObject({ setting: field, target });
      expect(errorDestination(e)).toEqual(destination);
    }
  });

  it('列の見出しが値のときや null のときも、設定の欄名で決まる', () => {
    const [error] = errorsOf((s) => setSetting(s, '集計の期間', 'x'));
    expect(error).toMatchObject({ setting: 'aggregationPeriod' });
    expect(errorDestination(error!)).toEqual(analytics('集計の期間'));
    expect(errorDestination({ tab: '設定', column: null })).toBeNull();
  });

  it('受付の文の字数の誤りは、受付の停止・再開へ移る', () => {
    const [error] = errorsOf((s) => setSetting(s, 'お知らせ', 'あ'.repeat(50000)));
    expect(error).toMatchObject({ setting: 'closedMessage', target: '受付の停止・再開' });
    expect(errorDestination(error!)).toEqual(reception);
  });

  it('設定の数の矛盾は、column の設定を setting にする', () => {
    const [error] = errorsOf((s) => setSetting(s, '合計の上限g', 50));
    expect(error).toMatchObject({ column: '合計の上限g', setting: 'maxTotalGrams' });
  });
});

describe('シナリオアウトライン: 設定の誤りは、管理画面の呼び方と移り先で出る', () => {
  it.each<[string, () => ValidationError[], string, Destination]>([
    [
      '1種類の最小g',
      () => errorsOf((s) => setSetting(s, '1種類の最小g', null)),
      '1種類の最小',
      app('注文数量'),
    ],
    [
      '1杯あたりg',
      () => errorsOf((s) => setSetting(s, '1杯あたりg', 0)),
      '1杯あたり',
      app('注文数量'),
    ],
    [
      '通知先メール',
      () => notifyEmailErrors('a@', 14),
      '通知メールの送り先',
      app('通知メールの送り先'),
    ],
  ])(
    'シナリオアウトライン: 設定の誤りは、管理画面の呼び方と移り先で出る（%s）',
    (_name, errors, target, destination) => {
      const [error, ...rest] = errors();
      expect(rest).toEqual([]);
      expect(error!.target).toBe(target);
      expect(errorDestination(error!)).toEqual(destination);
    },
  );
});

describe('シナリオ: 受け取り方法と注文時の選択肢の誤りは、注文・アプリの設定へ移る', () => {
  it('シナリオ: 受け取り方法と注文時の選択肢の誤りは、注文・アプリの設定へ移る（どちらも注文管理の区分）', () => {
    const errors = errorsOf((s) => {
      patch(s.deliveries, 3, { name: '' });
      patch(withGrind(s).orderChoices, 3, { fee: -1 });
    });
    expect(errors.map((e) => [errorDestination(e), errorSection(e)])).toEqual([
      [app('受け取り方法'), '注文管理'],
      [app('注文時の選択肢'), '注文管理'],
    ]);
  });
});

describe('シナリオ: 項目の誤りと候補の誤りは、直す画面が1つに決まる', () => {
  it('シナリオ: 項目の誤りと候補の誤りは、直す画面が1つに決まる（定義は項目、候補は項目の候補、出し方は移り先なし）', () => {
    const errors = errorsOf((s) => {
      patch(s.items, 2, { levels: 99 });
      patch(s.items, 4, { group: '味のバランス' });
      s.options[0]!.options.push({ value: 'ナッツ', row: 5 });
    });
    expect(errors.map((e) => [e.tab, errorDestination(e), errorSection(e)])).toEqual([
      ['項目', { screen: '商品の共通設定', part: '項目' }, '商品管理'],
      ['項目', null, '注文管理'],
      ['選択肢', { screen: '商品の共通設定', part: '項目の候補' }, '商品管理'],
    ]);
  });

  const itemHeader = (field: string): string =>
    TABS.find((t) => t.name === '項目')!.columns.find((c) => c.field === field)!.header;

  it.each(['display', 'group', 'onCard', 'onDetail'])('項目の %s の列は、移り先がない', (field) => {
    expect(errorDestination({ tab: '項目', column: itemHeader(field) })).toBeNull();
  });

  it.each(['id', 'name', 'kind', 'levels', 'endLow', 'endHigh', null])(
    '項目の %s の列は、商品の共通設定の項目',
    (field) => {
      const column = field === null ? null : itemHeader(field);
      expect(errorDestination({ tab: '項目', column })).toEqual({
        screen: '商品の共通設定',
        part: '項目',
      });
    },
  );
});

// #299
describe('集計・顧客管理への誤り遷移先', () => {
  it('シナリオ: 集計の期間の誤りから集計・顧客管理へ移れる', () => {
    const [error] = errorsOf((s) => setSetting(s, '集計の期間', 'x'));
    expect(errorDestination(error!)).toEqual(analytics('集計の期間'));
    expect(errorSection(error!)).toBe('注文管理');
  });

  it('シナリオ: お客さんタブの誤りから集計・顧客管理へ移れる', () => {
    const error = { tab: 'お客さん', column: '注文の名前' } as const;
    expect(errorDestination(error)).toEqual(analytics('お客さん名の統合'));
    expect(errorSection(error)).toBe('注文管理');
    expect(screenTarget('お客さん')).toBe('集計・顧客管理');
  });
});

describe('タブごとの移り先と区分', () => {
  it.each<[ValidationError['tab'], Destination | null, '商品管理' | '注文管理']>([
    ['豆', { screen: '豆の追加・編集' }, '商品管理'],
    ['カテゴリ', { screen: '商品の共通設定', part: '価格カテゴリ' }, '商品管理'],
    ['アイコン', { screen: '商品の共通設定', part: 'アイコン' }, '商品管理'],
    ['選択肢', { screen: '商品の共通設定', part: '項目の候補' }, '商品管理'],
    ['受け取り方法', app('受け取り方法'), '注文管理'],
    ['注文時の選択肢', app('注文時の選択肢'), '注文管理'],
    ['区分け', null, '注文管理'],
    ['絞り込み', null, '注文管理'],
    ['並べ替え', null, '注文管理'],
    ['文言', null, '注文管理'],
    ['お客さん', analytics('お客さん名の統合'), '注文管理'],
  ])('%s タブ', (tab, destination, section) => {
    expect(errorDestination({ tab, column: null })).toEqual(destination);
    expect(errorSection({ tab, column: null })).toBe(section);
  });
});
