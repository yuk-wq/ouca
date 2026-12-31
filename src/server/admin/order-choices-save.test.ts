// #282
// 注文時の選択肢の名前1つ分の一括保存（saveOrderChoices。docs/to-be/spec/admin-api.md §2、§5.12）。ダミーデータだけを使う。
// テストダブルの違い得る点: 行の移し替え（値、数式、背景色、ノート）は、本物のシートでは未確認。本物の確認は U-4（#73）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ORDER_CHOICE, orderChoiceRow, patch } from '../../../test/helpers/menu-fixtures';
import {
  CHOICE_TAB,
  ID_PATTERN,
  added,
  choices,
  col,
  lastRow,
  newGroup,
  raw,
  readGroup,
  saveChoices,
  setup,
  shown,
  writes,
  writtenTabs,
  type Call,
} from '../../../test/helpers/order-choices-icons';
import type { Gas } from '../../../test/fakes/gas';
import type { MenuSheets } from '../../shared/menu/types';
import type { RowTarget } from '../../shared/admin-api';
import * as mod from '../module';
import type { ValidationError } from '../../shared/types';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const BAG = { kraft: 'obag00001', gift: 'obag00002' } as const;
/** 挽き方の3行（2〜4行目）の後ろに、袋の種類の2行（5、6行目）を足す */
const withBags = (s: MenuSheets) => {
  s.orderChoices.rows.push(
    orderChoiceRow(BAG.kraft, '袋の種類', 'クラフト袋', null),
    orderChoiceRow(BAG.gift, '袋の種類', 'ギフト袋', 100),
  );
  s.orderChoices.rowNumbers.push(5, 6);
};

const table = (gas: Gas, rows: number[]) =>
  rows.map((r) => [
    shown(gas, CHOICE_TAB, r, '選択肢の名前'),
    shown(gas, CHOICE_TAB, r, '候補'),
    raw(gas, CHOICE_TAB, r, '料金') ?? '',
    raw(gas, CHOICE_TAB, r, '有効'),
    shown(gas, CHOICE_TAB, r, '更新番号'),
  ]);
const saved = (res: Call): RowTarget[] => {
  expect(res, JSON.stringify(res)).toMatchObject({ ok: true });
  return (res as { data: { values: RowTarget[] } }).data.values;
};
const errorsOf = (res: Call): ValidationError[] => {
  expect(res, JSON.stringify(res)).toMatchObject({ ok: false, code: 'INVALID' });
  return (res as unknown as { errors: ValidationError[] }).errors;
};
const sheet = () => SpreadsheetApp.getActive()!.getSheetByName(CHOICE_TAB)!;
/** ロックを取る直前に、ほかの端末の保存やシートの直接の編集が入った状態を作る */
function beforeLock(edit: () => void) {
  const service = LockService;
  const lock = service.getScriptLock();
  vi.stubGlobal('LockService', {
    getScriptLock: () => ({
      tryLock: (ms: number) => {
        edit();
        return lock.tryLock(ms);
      },
      releaseLock: () => lock.releaseLock(),
    }),
  });
}

describe('シナリオ: 注文時の選択肢の名前 1 つ分の全候補と並びを 1 回で保存できる', () => {
  const NAME = 'シナリオ: 注文時の選択肢の名前 1 つ分の全候補と並びを 1 回で保存できる';

  it(`${NAME}（名前、料金、有効、並び、新しい候補を、1回のロックでそろえる）`, () => {
    const gas = setup();
    const read = readGroup();
    const [plain, medium, fine] = read.values;
    const res = saveChoices({
      ...read,
      name: '挽き具合',
      values: [{ ...fine!, enabled: true }, added('粗挽き', 30), plain!, { ...medium!, fee: 80 }],
    });
    const rows = saved(res);
    expect(rows[1]!.id).toMatch(ID_PATTERN('o'));
    expect(rows.map((r) => r.revision)).toEqual([1, 1, 1, 1]);
    expect(rows.map((r) => r.id)).toEqual([
      ORDER_CHOICE.fine,
      rows[1]!.id,
      ORDER_CHOICE.plain,
      ORDER_CHOICE.medium,
    ]);
    expect([2, 3, 4, 5].map((r) => shown(gas, CHOICE_TAB, r, 'ID'))).toEqual(rows.map((r) => r.id));
    expect(table(gas, [2, 3, 4, 5])).toEqual([
      ['挽き具合', '細挽き', 50, true, '1'],
      ['挽き具合', '粗挽き', 30, true, '1'],
      ['挽き具合', '豆のまま', '', true, '1'],
      ['挽き具合', '中挽き', 80, true, '1'],
    ]);
    expect(writtenTabs(gas)).toEqual([CHOICE_TAB]);
    expect(gas.lockCalls.filter((c) => c.startsWith('tryLock'))).toHaveLength(1);
  });

  it(`${NAME}（ほかの選択肢の行が間や後ろにあっても、その選択肢の行の中だけで並べ替える）`, () => {
    const gas = setup((s) => {
      withBags(s);
      patch(s.orderChoices, 4, { name: '袋の種類', value: '紙袋' });
      patch(s.orderChoices, 5, { name: '挽き方', value: '極細挽き' });
    });
    const read = readGroup();
    expect(read.values.map((v) => v.value)).toEqual(['豆のまま', '中挽き', '極細挽き']);
    const res = saveChoices({ ...read, values: [...read.values].reverse() });
    saved(res);
    expect([2, 3, 4, 5, 6].map((r) => shown(gas, CHOICE_TAB, r, '候補'))).toEqual([
      '極細挽き',
      '中挽き',
      '紙袋',
      '豆のまま',
      'ギフト袋',
    ]);
    expect(shown(gas, CHOICE_TAB, 4, '更新番号')).toBe('0');
  });

  it(`${NAME}（オーナーが足したメモの列は、候補と一緒に移る）`, () => {
    const gas = setup();
    const memo = col(gas, CHOICE_TAB, '更新番号') + 1;
    sheet().getRange(1, memo).setValue('メモ');
    sheet().getRange(2, memo).setValue('定番');
    const read = readGroup();
    saved(saveChoices({ ...read, values: [...read.values].reverse() }));
    expect(gas.tab(CHOICE_TAB)!.display(4, memo)).toBe('定番');
    expect(gas.tab(CHOICE_TAB)!.display(2, memo)).toBe('');
  });

  it(`${NAME}（新しい選択肢は、previousName が null で、末尾に並びの順で足す）`, () => {
    const gas = setup();
    const rows = saved(
      saveChoices(newGroup('袋の種類', [added('クラフト袋'), added('ギフト袋', 100)])),
    );
    expect(rows.map((r) => r.revision)).toEqual([1, 1]);
    expect(new Set(rows.map((r) => r.id)).size).toBe(2);
    expect(table(gas, [5, 6])).toEqual([
      ['袋の種類', 'クラフト袋', '', true, '1'],
      ['袋の種類', 'ギフト袋', 100, true, '1'],
    ]);
    expect(lastRow(gas, CHOICE_TAB)).toBe(6);
  });

  it(`${NAME}（saveOrderChoices が操作の一覧にあり、1件ずつの saveOrderChoice はない）`, () => {
    expect(mod.adminOps).toContain('saveOrderChoices');
    expect(mod.adminOps).not.toContain('saveOrderChoice');
  });
});

describe('シナリオ: 注文時の選択肢の一括保存で、既存の別の選択肢と同じ名前は保存できない', () => {
  const NAME = 'シナリオ: 注文時の選択肢の一括保存で、既存の別の選択肢と同じ名前は保存できない';

  it.each(['袋の種類', '　袋の種類 '])(
    `${NAME}（名前を「%s」に変えると INVALID で、ロックを取らず、何も書かない）`,
    (name) => {
      const gas = setup(withBags);
      const [error, ...rest] = errorsOf(saveChoices({ ...readGroup(), name }));
      expect(rest).toEqual([]);
      expect(error).toMatchObject({
        tab: CHOICE_TAB,
        column: '選択肢の名前',
        target: '注文時の選択肢 袋の種類',
        content: '選択肢の名前『袋の種類』が、ほかの注文時の選択肢と重なっています',
      });
      expect(error!.places.map((p) => p.rowId)).toEqual([
        ORDER_CHOICE.plain,
        ORDER_CHOICE.medium,
        ORDER_CHOICE.fine,
      ]);
      expect(writes(gas)).toEqual([]);
      expect(gas.lockCalls).toEqual([]);
    },
  );

  it(`${NAME}（新しい選択肢の名前が、今ある選択肢と同じ）`, () => {
    const gas = setup();
    expect(errorsOf(saveChoices(newGroup('挽き方', [added('粗挽き')])))).toHaveLength(1);
    expect(writes(gas)).toEqual([]);
  });

  it(`${NAME}（読んだ後、ロックを取る前に、同じ名前の選択肢が足された）`, () => {
    const gas = setup();
    const read = readGroup();
    beforeLock(() =>
      sheet()
        .getRange(5, 1, 1, 6)
        .setValues([[BAG.kraft, '袋の種類', 'クラフト袋', '', true, 1]]),
    );
    expect(errorsOf(saveChoices({ ...read, name: '袋の種類' }))).toHaveLength(1);
    expect(shown(gas, CHOICE_TAB, 2, '選択肢の名前')).toBe('挽き方');
  });
});

describe('シナリオ: 注文時の選択肢の一括保存で、更新番号や候補の増減が合わなければ保存しない', () => {
  const NAME = 'シナリオ: 注文時の選択肢の一括保存で、更新番号や候補の増減が合わなければ保存しない';
  const current = { [ORDER_CHOICE.plain]: 0, [ORDER_CHOICE.medium]: 0, [ORDER_CHOICE.fine]: 0 };

  it.each<[string, () => void, Record<string, number>]>([
    [
      '更新番号が変わった',
      () => sheet().getRange(3, 6).setValue(4),
      { ...current, [ORDER_CHOICE.medium]: 4 },
    ],
    [
      '候補が増えた',
      () =>
        sheet()
          .getRange(5, 1, 1, 6)
          .setValues([['onew00001', '挽き方', '粗挽き', '', true, 1]]),
      { ...current, onew00001: 1 },
    ],
    [
      '候補が減った（シートで行を空にした）',
      () =>
        sheet()
          .getRange(4, 1, 1, 6)
          .setValues([['', '', '', '', false, '']]),
      { [ORDER_CHOICE.plain]: 0, [ORDER_CHOICE.medium]: 0 },
    ],
    [
      '候補の並びが変わった（更新番号は同じ）',
      () =>
        sheet()
          .getRange(2, 1, 2, 6)
          .setValues([
            [ORDER_CHOICE.medium, '挽き方', '中挽き', 50, true, 0],
            [ORDER_CHOICE.plain, '挽き方', '豆のまま', '', true, 0],
          ]),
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
    const read = readGroup();
    edit();
    gas.resetRecords();
    expect(saveChoices(read)).toEqual({
      ok: false,
      code: 'CONFLICT',
      detail: 'revision changed',
      currentRevisions,
    });
    expect(writes(gas)).toEqual([]);
  });

  it(`${NAME}（ロックの外の確認の後に、別の保存が入った）`, () => {
    const gas = setup();
    const read = readGroup();
    beforeLock(() => sheet().getRange(3, 6).setValue(1));
    expect(saveChoices({ ...read, name: '挽き具合' })).toMatchObject({
      ok: false,
      code: 'CONFLICT',
    });
    expect(shown(gas, CHOICE_TAB, 2, '選択肢の名前')).toBe('挽き方');
  });
});

describe('シナリオ: 注文時の選択肢の全候補を無効にしても保存でき、先頭有効候補が有料でも保存できる', () => {
  const NAME =
    'シナリオ: 注文時の選択肢の全候補を無効にしても保存でき、先頭有効候補が有料でも保存できる';

  it(`${NAME}（全候補を無効にする）`, () => {
    const gas = setup();
    const read = readGroup();
    saved(saveChoices({ ...read, values: read.values.map((v) => ({ ...v, enabled: false })) }));
    expect([2, 3, 4].map((r) => raw(gas, CHOICE_TAB, r, '有効'))).toEqual([false, false, false]);
  });

  it(`${NAME}（先頭の有効な候補の料金を50円にする）`, () => {
    const gas = setup();
    const read = readGroup();
    const [plain, ...others] = read.values;
    saved(saveChoices({ ...read, values: [{ ...plain!, fee: 50 }, ...others] }));
    expect(raw(gas, CHOICE_TAB, 2, '料金')).toBe(50);
  });
});

describe('注文時の選択肢の一括保存の、ロックの中の書き方', () => {
  it('並べ直すときは、書いた値を flush で反映してから、シートを読み直す', () => {
    const gas = setup();
    const read = readGroup();
    gas.resetRecords();
    saved(saveChoices({ ...read, values: [...read.values].reverse() }));
    const ev = gas.events;
    const inLock = ev.slice(ev.indexOf('lock:tryLock'), ev.indexOf('lock:releaseLock'));
    const firstWrite = inLock.findIndex((e) => /^sheet:[^:]+:set/.test(e));
    const reread = inLock.indexOf(`read:${CHOICE_TAB}`, firstWrite);
    expect(firstWrite).toBeGreaterThan(-1);
    expect(reread).toBeGreaterThan(firstWrite);
    expect(inLock.slice(firstWrite, reread)).toContain('flush');
  });

  it('ロックを取る前に、作った ID と同じ行が足されたら、新しい候補には別の ID を振る', () => {
    const addCoarse = () => {
      const read = readGroup();
      return { ...read, values: [...read.values, added('粗挽き')] };
    };
    // 乱数の種が同じなので、2回目の保存も、初めは同じ ID を作る
    setup();
    const planned = saved(saveChoices(addCoarse()))[3]!.id;
    setup();
    const args = addCoarse();
    beforeLock(() =>
      sheet()
        .getRange(5, 1, 1, 6)
        .setValues([[planned, '袋の種類', 'クラフト袋', '', true, 1]]),
    );
    const id = saved(saveChoices(args))[3]!.id;
    expect(id).not.toBe(planned);
    expect(id).toMatch(ID_PATTERN('o'));
    expect(new Set(choices().map((c) => c.id)).size).toBe(5);
  });
});

describe('注文時の選択肢の一括保存の、入力の誤りと形の誤り', () => {
  it.each<[string, (v: ReturnType<typeof readGroup>) => unknown, string, string]>([
    ['名前が空', (r) => ({ ...r, name: '　' }), '選択肢の名前', '選択肢の名前が空です'],
    ['新しい候補が空', (r) => ({ ...r, values: [...r.values, added('')] }), '候補', '候補が空です'],
    [
      '候補の重複',
      (r) => ({ ...r, values: [...r.values, added('中挽き')] }),
      '候補',
      '候補『中挽き』が重なっています',
    ],
    [
      '追加料金が負の数',
      (r) => ({ ...r, values: [...r.values, added('粗挽き', -1)] }),
      '料金',
      '追加料金が0以上の整数ではありません',
    ],
  ])('%sなら INVALID で、何も書かない', (_case, edit, column, content) => {
    const gas = setup();
    const errors = errorsOf(saveChoices(edit(readGroup())));
    expect(errors[0]).toMatchObject({ tab: CHOICE_TAB, column, content });
    expect(writes(gas)).toEqual([]);
  });

  it('保存する選択肢に関わらない前からの誤りは、保存を止めない', () => {
    setup((s) => {
      withBags(s);
      patch(s.orderChoices, 6, { fee: -1 });
    });
    saved(saveChoices(readGroup()));
  });

  it('引数の形の誤りは BAD_REQUEST で、何も書かない', () => {
    const gas = setup();
    const read = readGroup();
    const [first, ...rest] = read.values;
    const bad: unknown[] = [
      null,
      { ...read, previousName: 1 },
      { ...read, name: null },
      { ...read, before: null },
      { ...read, before: [{ id: 1, revision: 0 }] },
      { ...read, before: [{ id: ORDER_CHOICE.plain, revision: -1 }] },
      { ...read, values: [] },
      { ...read, values: [{ ...first!, fee: '30' }, ...rest] },
      { ...read, values: [{ ...first!, enabled: 'yes' }, ...rest] },
      { ...read, values: [{ ...first!, value: 1 }, ...rest] },
      // 読んだ候補を省く、同じ候補を2回送る、読んでいない候補を送る
      { ...read, values: rest },
      { ...read, values: [first!, first!, ...rest] },
      { ...read, values: [...read.values, { ...first!, id: 'ounread01' }] },
      // 新しい選択肢に、読んだ候補は入らない
      { ...read, previousName: null },
      // 今ある選択肢の保存に、読んだ行がない
      { ...read, before: [], values: [added('粗挽き')] },
    ];
    for (const args of bad) {
      expect(saveChoices(args), JSON.stringify(args)).toMatchObject({
        ok: false,
        code: 'BAD_REQUEST',
      });
    }
    expect(writes(gas)).toEqual([]);
  });

  it('ロックが取れなければ、何も書かずに BUSY', () => {
    const gas = setup();
    const read = readGroup();
    gas.config.lockAcquired = false;
    expect(saveChoices(read)).toMatchObject({ ok: false, code: 'BUSY' });
    expect(writes(gas)).toEqual([]);
  });

  it('その選択肢の行の ID が重なっていれば（シートで行を複写した）、INVALID で書かない', () => {
    const gas = setup((s) => patch(s.orderChoices, 3, { id: ORDER_CHOICE.plain }));
    const [error] = errorsOf(saveChoices(readGroup()));
    expect(error).toMatchObject({ column: 'ID' });
    expect(error!.places.map((p) => p.row)).toEqual([2, 3]);
    expect(writes(gas)).toEqual([]);
    expect(choices()).toHaveLength(3);
  });
});
