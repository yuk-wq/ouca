// #297
// 注文時の選択肢の名前単位の削除（deleteOrderChoices。docs/to-be/spec/admin-api.md §2、§5.12）。ダミーデータだけを使う。
// テストダブルの違い得る点: 固定行以外の全行を消せるか、行を消した後の入力規則と保護の範囲は、本物のシートでは未確認（テストダブルは全行を消せる）。本物の確認は U-4（#73）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ORDER_CHOICE, orderChoiceRow, patch } from '../../../test/helpers/menu-fixtures';
import {
  CHOICE_TAB,
  V,
  beforeLock,
  call,
  choices,
  deleteChoices,
  readGroup,
  setup,
  shown,
  writes,
  type Call,
} from '../../../test/helpers/order-choices-icons';
import { CLOCK, publishedMenuJson } from '../../../test/helpers/publish-book';
import { ctxOf } from '../../../test/helpers/sheet-book';
import type { Gas } from '../../../test/fakes/gas';
import type { PublishChanges, RowTarget } from '../../shared/admin-api';
import type { MenuSheets } from '../../shared/menu/types';
import type { Catalog, ValidationError } from '../../shared/types';
import { publishMenu } from '../publish/publish';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const BAG = { kraft: 'obag00001', gift: 'obag00002' } as const;
const bagRows = () => [
  orderChoiceRow(BAG.kraft, '袋の種類', 'クラフト袋', null),
  orderChoiceRow(BAG.gift, '袋の種類', 'ギフト袋', 100),
];
/** 挽き方の3行（2〜4行目）の後ろに、袋の種類の2行（5、6行目）を足す */
const withBags = (s: MenuSheets) => {
  s.orderChoices.rows.push(...bagRows());
  s.orderChoices.rowNumbers.push(5, 6);
};
/** 袋の種類の2行（2、3行目）だけにする */
const onlyBags = (s: MenuSheets) => {
  s.orderChoices = { rows: bagRows(), rowNumbers: [2, 3] };
};

const targets = (name = '挽き方') => ({ name, before: readGroup(name).before });
const sheet = () => SpreadsheetApp.getActive()!.getSheetByName(CHOICE_TAB)!;
const deletions = (gas: Gas) => gas.events.filter((e) => /^sheet:[^:]+:deleteRows?:/.test(e));
const untouched = (gas: Gas) => {
  expect(writes(gas)).toEqual([]);
  expect(deletions(gas)).toEqual([]);
};
const deletedIds = (res: Call): string[] => {
  expect(res, JSON.stringify(res)).toMatchObject({ ok: true });
  return (res as { data: { ids: string[] } }).data.ids;
};
const values = (gas: Gas, rows: number[]) => rows.map((r) => shown(gas, CHOICE_TAB, r, '候補'));

describe('シナリオ: 注文時の選択肢を名前単位で削除できる', () => {
  const NAME = 'シナリオ: 注文時の選択肢を名前単位で削除できる';

  it(`${NAME}（挽き方の3行だけが消え、袋の種類の2行が残り、消した ID を返す）`, () => {
    const gas = setup(withBags);
    const args = targets();
    gas.resetRecords();
    expect(deletedIds(deleteChoices(args))).toEqual([
      ORDER_CHOICE.plain,
      ORDER_CHOICE.medium,
      ORDER_CHOICE.fine,
    ]);
    expect(choices().map((c) => c.id)).toEqual([BAG.kraft, BAG.gift]);
    expect(values(gas, [2, 3])).toEqual(['クラフト袋', 'ギフト袋']);
    // 注文（DB、注文明細）を含め、ほかのタブには書かない
    expect(writes(gas)).toEqual([]);
    expect(deletions(gas)).toEqual([`sheet:${CHOICE_TAB}:deleteRows:2:3`]);
    expect(gas.lockCalls.filter((c) => c.startsWith('tryLock'))).toHaveLength(1);
  });

  it(`${NAME}（行が離れていても、下の行から消して、残す行を崩さない）`, () => {
    const gas = setup((s) => {
      withBags(s);
      patch(s.orderChoices, 3, { name: '袋の種類', value: '紙袋' });
      patch(s.orderChoices, 5, { name: '挽き方', value: '極細挽き' });
    });
    deletedIds(deleteChoices(targets()));
    expect(values(gas, [2, 3])).toEqual(['紙袋', 'ギフト袋']);
    expect(choices()).toHaveLength(2);
  });

  it(`${NAME}（公開中のメニューにあった選択肢は、変更点で候補が無効になる）`, () => {
    setup(withBags);
    publishMenu(ctxOf(V), CLOCK);
    deletedIds(deleteChoices(targets()));
    const res = call('previewPublish', {});
    expect(res, JSON.stringify(res)).toMatchObject({ ok: true });
    const { changes } = (res as { data: { changes: PublishChanges } }).data;
    expect(changes.orderChoices).toEqual([
      expect.objectContaining({
        name: '挽き方',
        values: [
          { id: ORDER_CHOICE.plain, value: '豆のまま', state: 'disabled' },
          { id: ORDER_CHOICE.medium, value: '中挽き', state: 'disabled' },
        ],
      }),
    ]);
  });
});

describe('シナリオ: 最後の1つの選択肢を削除すると0件になる', () => {
  const NAME = 'シナリオ: 最後の1つの選択肢を削除すると0件になる';

  it(`${NAME}（読み出しは空の配列で、公開でき、Catalog の注文時の選択肢が空になる）`, () => {
    const gas = setup(onlyBags);
    publishMenu(ctxOf(V), CLOCK);
    deletedIds(deleteChoices(targets('袋の種類')));
    expect(choices()).toEqual([]);
    const preview = call('previewPublish', {});
    expect(preview, JSON.stringify(preview)).toMatchObject({ ok: true });
    const { draftHash } = (preview as { data: { draftHash: string } }).data;
    expect(call('publish', { draftHash })).toMatchObject({ ok: true });
    expect((JSON.parse(publishedMenuJson(gas)) as Catalog).orderChoices).toEqual([]);
  });

  it(`${NAME}（タブに空の行がなくても、見出しのほかに1行を残して消す）`, () => {
    const gas = setup(onlyBags);
    sheet().deleteRows(4, sheet().getMaxRows() - 3);
    const args = targets('袋の種類');
    gas.resetRecords();
    deletedIds(deleteChoices(args));
    expect(sheet().getMaxRows()).toBe(2);
    expect(choices()).toEqual([]);
  });
});

describe('シナリオ: 読んだ後に別の端末で変更されていたら削除できない', () => {
  const NAME = 'シナリオ: 読んだ後に別の端末で変更されていたら削除できない';
  const current = { [ORDER_CHOICE.plain]: 0, [ORDER_CHOICE.medium]: 0, [ORDER_CHOICE.fine]: 0 };
  const put = (row: number, cells: unknown[]) =>
    sheet().getRange(row, 1, 1, cells.length).setValues([cells]);

  it.each<[string, () => void, Record<string, number>]>([
    [
      '更新番号が変わった',
      () => sheet().getRange(3, 6).setValue(4),
      { ...current, [ORDER_CHOICE.medium]: 4 },
    ],
    [
      '候補が増えた',
      () => put(5, ['onew00001', '挽き方', '粗挽き', '', true, 1]),
      { ...current, onew00001: 1 },
    ],
    [
      '候補が減った',
      () => put(4, ['', '', '', '', false, '']),
      { [ORDER_CHOICE.plain]: 0, [ORDER_CHOICE.medium]: 0 },
    ],
    [
      '候補の並びが変わった',
      () => {
        put(2, [ORDER_CHOICE.medium, '挽き方', '中挽き', 50, true, 0]);
        put(3, [ORDER_CHOICE.plain, '挽き方', '豆のまま', '', true, 0]);
      },
      current,
    ],
    [
      '選択肢の名前が変えられた',
      () =>
        sheet()
          .getRange(2, 2, 3, 1)
          .setValues([['挽き具合'], ['挽き具合'], ['挽き具合']]),
      {},
    ],
  ])(`${NAME}（読んだ後に%s）`, (_case, edit, currentRevisions) => {
    const gas = setup();
    const args = targets();
    edit();
    gas.resetRecords();
    expect(deleteChoices(args)).toEqual({
      ok: false,
      code: 'CONFLICT',
      detail: 'revision changed',
      currentRevisions,
    });
    // ロックの外の照合で止める
    expect(gas.lockCalls).toEqual([]);
    untouched(gas);
  });

  it(`${NAME}（ロックの外の確認の後に、別の保存が入った）`, () => {
    const gas = setup();
    const args = targets();
    beforeLock(() => sheet().getRange(3, 6).setValue(1));
    expect(deleteChoices(args)).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(deletions(gas)).toEqual([]);
    expect(choices()).toHaveLength(3);
  });

  it('ロックが取れなければ、何も消さずに BUSY', () => {
    const gas = setup();
    const args = targets();
    gas.config.lockAcquired = false;
    expect(deleteChoices(args)).toMatchObject({ ok: false, code: 'BUSY' });
    untouched(gas);
  });
});

describe('シナリオ: 存在しない選択肢や形が不正な引数は拒否する', () => {
  const NAME = 'シナリオ: 存在しない選択肢や形が不正な引数は拒否する';

  it(`${NAME}（空の名前、空の before、重複した id、形の誤りは BAD_REQUEST）`, () => {
    const gas = setup();
    const read = targets();
    const first: RowTarget = read.before[0]!;
    const bad: unknown[] = [
      null,
      {},
      { ...read, name: 1 },
      { ...read, name: '' },
      { ...read, name: '　' },
      { ...read, before: null },
      { ...read, before: [] },
      { ...read, before: [null] },
      { ...read, before: [{ id: 1, revision: 0 }] },
      { ...read, before: [{ ...first, revision: -1 }] },
      { ...read, before: [...read.before, first] },
    ];
    for (const args of bad) {
      expect(deleteChoices(args), JSON.stringify(args)).toMatchObject({
        ok: false,
        code: 'BAD_REQUEST',
      });
    }
    untouched(gas);
  });

  it(`${NAME}（タブにない名前は CONFLICT）`, () => {
    const gas = setup();
    expect(deleteChoices({ ...targets(), name: '袋の種類' })).toMatchObject({
      ok: false,
      code: 'CONFLICT',
      currentRevisions: {},
    });
    untouched(gas);
  });
});

describe('シナリオ: ID が重複した行があるときは削除できない', () => {
  const NAME = 'シナリオ: ID が重複した行があるときは削除できない';
  const rowsOf = (res: Call) => {
    expect(res, JSON.stringify(res)).toMatchObject({ ok: false, code: 'INVALID' });
    const [error] = (res as unknown as { errors: ValidationError[] }).errors;
    expect(error).toMatchObject({ tab: CHOICE_TAB, column: 'ID' });
    return error!.places.map((p) => p.row);
  };

  it.each<[string, (s: MenuSheets) => void, number[]]>([
    ['同じ選択肢の行', (s) => patch(s.orderChoices, 3, { id: ORDER_CHOICE.plain }), [2, 3]],
    ['ほかの選択肢の行', (s) => patch(s.orderChoices, 5, { id: ORDER_CHOICE.plain }), [2, 5]],
  ])(`${NAME}（%sと重複していれば INVALID）`, (_case, edit, rows) => {
    const gas = setup((s) => {
      withBags(s);
      edit(s);
    });
    // 画面は、読んだとおりの id を送る（同じ選択肢の中の重複は、before にも重複して入る）
    const args = targets();
    gas.resetRecords();
    expect(rowsOf(deleteChoices(args))).toEqual(rows);
    // ロックの外の照合で止める
    expect(gas.lockCalls).toEqual([]);
    untouched(gas);
  });

  it(`${NAME}（ロックの外の確認の後に、行が複写された）`, () => {
    const gas = setup();
    const args = targets();
    beforeLock(() =>
      sheet()
        .getRange(5, 1, 1, 6)
        .setValues([[ORDER_CHOICE.plain, '挽き方', '豆のまま', '', true, 0]]),
    );
    expect(rowsOf(deleteChoices(args))).toEqual([2, 5]);
    expect(deletions(gas)).toEqual([]);
  });
});
