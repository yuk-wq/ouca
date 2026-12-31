// T4-10（#161）。設定の操作（getSettings、saveSettings）。モジュールの admin(ctx, request) を、テストダブルの GAS とスプレッドシートの上で動かす。ダミーデータだけを使う。
// テストダブルの違い得る点: 先頭が ' の文字を、テストダブルは ' を除いて残す（本物は未確認）。数と真偽をそのまま書いた値を読み返せること。本物の確認は U-4（#73）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Gas } from '../../../test/fakes/gas';
import { patch } from '../../../test/helpers/menu-fixtures';
import { bookWith, cellOf, columnOfHeader, eightBeans } from '../../../test/helpers/publish-book';
import { ctxOf, seedRandom } from '../../../test/helpers/sheet-book';
import type { ModuleContext } from '../../loader/contract';
import type { SettingName } from '../../shared/admin-api';
import type { MenuSheets } from '../../shared/menu/types';
import { SETTING_ROWS } from '../sheets/schema';
import * as mod from '../module';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const V = '1.0.0';
const TAB = '設定';

type Call = ReturnType<typeof mod.admin>;
const call = (op: string, args: unknown, ctx: ModuleContext = ctxOf(V)): Call =>
  mod.admin(ctx, { op, systemVersion: V, args });

function setup(edit: (sheets: MenuSheets) => void = () => {}): Gas {
  seedRandom();
  const sheets = eightBeans();
  edit(sheets);
  const gas = bookWith(sheets);
  gas.resetRecords();
  return gas;
}

/** 設定の欄名の行（設定タブの 2 行目から SETTING_ROWS の順） */
const rowOf = (field: string): number => SETTING_ROWS.findIndex((s) => s.field === field) + 2;
const col = (gas: Gas, header: string) => columnOfHeader(gas, TAB, header);
const valueCell = (gas: Gas, field: string) => gas.tab(TAB)!.value(rowOf(field), col(gas, '値'));
const shownValue = (gas: Gas, field: string) => cellOf(gas, TAB, rowOf(field), col(gas, '値'));
const revisionCell = (gas: Gas, field: string) =>
  cellOf(gas, TAB, rowOf(field), col(gas, '更新番号'));
const writes = (gas: Gas) => gas.events.filter((e) => /^sheet:[^:]+:set/.test(e));

type Changes = Partial<Record<SettingName, { value: unknown; revision: unknown }>>;
const save = (changes: Changes) => call('saveSettings', { changes });
const at = (value: unknown, revision = 0) => ({ value, revision });

const NOT_FOUND =
  '保存できませんでした。保存先の行が設定タブに見つかりません。画面を再読み込みして、もう一度操作してください。';

describe('getSettings', () => {
  it('設定を1つの値にまとめ、設定ごとの更新番号と、カテゴリ、受け取り方法を返す。返り値は JSON にできる', () => {
    setup((s) => {
      patch(s.settings, rowOf('maxTypes'), { revision: 4 });
      patch(s.settings, rowOf('notice'), { value: 'お休みします' });
    });
    const res = call('getSettings', {});
    expect(res.ok).toBe(true);
    const data = (res as { data: any }).data;
    expect(data.settings).toMatchObject({
      accepting: true,
      closedMessage: '受付を停止しています',
      notice: 'お休みします',
      guide: '注文の前にお読みください',
      maxTypes: 3,
      maxTotalGrams: 450,
      minGrams: 100,
      maxGramsPerItem: 300,
      stepGrams: 50,
      gramsPerCup: 15,
      favoritesEnabled: true,
      aggregationPeriod: '全期間',
      notifyEmail: '',
    });
    expect(data.settings.revisions.maxTypes).toBe(4);
    expect(data.settings.revisions.accepting).toBe(0);
    expect(Object.keys(data.settings.revisions).sort()).toEqual(
      SETTING_ROWS.map((s) => s.field).sort(),
    );
    expect(data.categories.map((c: { name: string }) => c.name)).toEqual([
      'STANDARD',
      'SPECIAL',
      'LIMITED',
    ]);
    expect(data.deliveries.map((d: { name: string }) => d.name)).toEqual(['手渡し', '郵送']);
    expect(JSON.parse(JSON.stringify(res))).toEqual(res);
  });

  it('設定の値が数として読めないとき（シートで直接直した）は null、プルダウンにない値は空として返す', () => {
    setup((s) => {
      patch(s.settings, rowOf('maxTypes'), { value: 'たくさん' });
      patch(s.settings, rowOf('aggregationPeriod'), { value: '毎日' });
    });
    const data = (call('getSettings', {}) as { data: any }).data;
    expect(data.settings.maxTypes).toBeNull();
    expect(data.settings.aggregationPeriod).toBe('');
  });

  it('空の ID がなければ、ロックを取らず、何も書かない', () => {
    const gas = setup();
    expect(call('getSettings', {}).ok).toBe(true);
    expect(gas.lockCalls).toEqual([]);
    expect(gas.sheetWrites).toEqual([]);
  });

  it('カテゴリと受け取り方法に空の ID があれば、短いロックの中で振ってから返す。取れなければ何も書かずに BUSY', () => {
    const gas = setup((s) => {
      patch(s.categories, 3, { id: '' });
      patch(s.deliveries, 2, { id: '' });
    });
    gas.config.lockAcquired = false;
    expect(call('getSettings', {})).toMatchObject({ ok: false, code: 'BUSY' });
    expect(gas.sheetWrites).toEqual([]);
    gas.config.lockAcquired = true;
    const data = (call('getSettings', {}) as { data: any }).data;
    expect(data.categories[1].id).toMatch(/^c/);
    expect(data.deliveries[0].id).toMatch(/^d/);
    expect(data.categories[0].id).not.toBe('');
  });
});

describe('シナリオ: 設定を保存すると、値の矛盾は拒否される', () => {
  it('1種類の最小g が 1種類の上限g より大きい設定は、入力の誤りとして拒否し、書かず、ロックも取らない', () => {
    const gas = setup();
    const res = save({ minGrams: at(350) });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: '設定',
          places: [
            { row: 8, rowId: null },
            { row: 9, rowId: null },
          ],
          column: '1種類の最小g',
          message: '設定 8行目『1種類の最小g』が、9行目『1種類の上限g』より大きいです',
        },
      ],
    });
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });

  it('1種類の上限g を 50 にする保存（最小g は 100）も、同じ矛盾として拒否する（どちらの行を保存しても止まる）', () => {
    setup();
    expect(save({ maxGramsPerItem: at(50) })).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ message: '設定 8行目『1種類の最小g』が、9行目『1種類の上限g』より大きいです' }],
    });
  });

  it('合計の上限g が 1種類の最小g より小さい設定を拒否する', () => {
    setup();
    expect(save({ maxTotalGrams: at(50) })).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          places: [
            { row: 7, rowId: null },
            { row: 8, rowId: null },
          ],
          column: '合計の上限g',
          message: '設定 7行目『合計の上限g』が、8行目『1種類の最小g』より小さいです',
        },
      ],
    });
  });

  it('最小g と上限g が同じ 300（境界）は保存できる', () => {
    const gas = setup();
    expect(save({ minGrams: at(300) }).ok).toBe(true);
    expect(valueCell(gas, 'minGrams')).toBe(300);
  });

  it('今の設定に送った変更を重ねた全体で見る。シートに前からある矛盾を直す保存は通り、矛盾を残したまま別の設定を保存する保存も通る', () => {
    const gas = setup((s) => patch(s.settings, rowOf('minGrams'), { value: 350 }));
    expect(save({ guide: at('新しい案内') }).ok).toBe(true);
    expect(valueCell(gas, 'guide')).toBe('新しい案内');
    expect(save({ maxGramsPerItem: at(400) }).ok).toBe(true);
  });

  it('変えていない設定の誤り（刻みg が空など）は、保存を止めない', () => {
    const gas = setup((s) => patch(s.settings, rowOf('stepGrams'), { value: null }));
    expect(save({ favoritesEnabled: at(false) }).ok).toBe(true);
    expect(valueCell(gas, 'favoritesEnabled')).toBe(false);
  });

  it.each([
    [0, '設定 6行目『種類数の上限』の値が1以上の整数ではありません'],
    [2.5, '設定 6行目『種類数の上限』の値が1以上の整数ではありません'],
    [null, '設定 6行目『種類数の上限』の値が空です'],
  ])('種類数の上限に %s を入れた保存は、その設定の誤りとして拒否する', (value, message) => {
    const gas = setup();
    expect(save({ maxTypes: at(value) })).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '設定', column: '種類数の上限', message }],
    });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('集計の期間にプルダウンにない値を入れた保存を拒否する', () => {
    setup();
    expect(save({ aggregationPeriod: at('毎日') })).toMatchObject({
      code: 'INVALID',
      errors: [{ message: '設定 13行目『集計の期間』の値『毎日』は選べません' }],
    });
  });
});

describe('シナリオ: 設定は、行ごとの更新番号で保存する', () => {
  it('「お気に入りを使う」の更新番号が読んだときから変わっていれば、保存せず CONFLICT。currentRevisions の鍵は欄名で、何も書かない', () => {
    const gas = setup((s) => patch(s.settings, rowOf('favoritesEnabled'), { revision: 3 }));
    const res = save({ favoritesEnabled: at(false, 2) });
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect((res as { currentRevisions: unknown }).currentRevisions).toEqual({
      favoritesEnabled: 3,
    });
    expect(writes(gas)).toEqual([]);
    expect(shownValue(gas, 'favoritesEnabled')).toBe('TRUE');
  });

  it('1つでも違えば全部を保存しない。currentRevisions には送った設定すべての今の更新番号を入れる', () => {
    const gas = setup((s) => patch(s.settings, rowOf('favoritesEnabled'), { revision: 3 }));
    const res = save({
      favoritesEnabled: at(false, 2),
      guide: at('新しい案内', 0),
      aggregationPeriod: at('直近4週', 0),
    });
    expect((res as { currentRevisions: unknown }).currentRevisions).toEqual({
      favoritesEnabled: 3,
      guide: 0,
      aggregationPeriod: 0,
    });
    expect(writes(gas)).toEqual([]);
    expect(valueCell(gas, 'guide')).toBe('注文の前にお読みください');
    expect(revisionCell(gas, 'guide')).toBe('0');
  });

  it('送っていない設定の更新番号は照合せず、書かない。変わっていない設定の行は保存できる', () => {
    const gas = setup((s) => patch(s.settings, rowOf('guide'), { revision: 9 }));
    const res = save({ favoritesEnabled: at(false) });
    expect(res).toEqual({ ok: true, data: { revisions: { favoritesEnabled: 1 } } });
    expect(valueCell(gas, 'favoritesEnabled')).toBe(false);
    expect(revisionCell(gas, 'favoritesEnabled')).toBe('1');
    expect(revisionCell(gas, 'guide')).toBe('9');
    expect(gas.writtenValues.every((w) => w.tab === TAB)).toBe(true);
  });

  it('「お気に入りを使う」の行だけが変わっているとき、同じ画面で変えたほかの設定は、それぞれの更新番号で別の保存として通る', () => {
    const gas = setup((s) => patch(s.settings, rowOf('favoritesEnabled'), { revision: 3 }));
    expect(save({ favoritesEnabled: at(false, 2) })).toMatchObject({ code: 'CONFLICT' });
    expect(save({ guide: at('新しい案内', 0) })).toEqual({
      ok: true,
      data: { revisions: { guide: 1 } },
    });
    expect(valueCell(gas, 'guide')).toBe('新しい案内');
  });

  it('複数の設定を1回で保存すると、それぞれの更新番号が1増え、返り値の revisions は送った設定の新しい更新番号', () => {
    const gas = setup((s) => patch(s.settings, rowOf('maxTypes'), { revision: 6 }));
    const res = save({
      maxTypes: at(5, 6),
      favoritesEnabled: at(false),
      aggregationPeriod: at('直近4週'),
    });
    expect(res).toEqual({
      ok: true,
      data: { revisions: { maxTypes: 7, favoritesEnabled: 1, aggregationPeriod: 1 } },
    });
    expect(valueCell(gas, 'maxTypes')).toBe(5);
    expect(valueCell(gas, 'favoritesEnabled')).toBe(false);
    expect(valueCell(gas, 'aggregationPeriod')).toBe('直近4週');
    expect(revisionCell(gas, 'maxTypes')).toBe('7');
    expect(cellOf(gas, TAB, rowOf('minGrams'), col(gas, '値'))).toBe('100');
  });

  it('設定名は ID でなく設定名で探す。シートの並びが違っても、その設定の行に書く', () => {
    const gas = setup();
    const sheet = SpreadsheetApp.getActive()!.getSheetByName(TAB)!;
    // 「案内文」の行と「お知らせ」の行を、設定名ごと入れ替える
    const a = rowOf('notice');
    const b = rowOf('guide');
    const width = sheet.getLastColumn();
    const rowA = sheet.getRange(a, 1, 1, width).getValues()[0]!;
    const rowB = sheet.getRange(b, 1, 1, width).getValues()[0]!;
    sheet.getRange(a, 1, 1, width).setValues([rowB]);
    sheet.getRange(b, 1, 1, width).setValues([rowA]);
    gas.resetRecords();
    expect(save({ guide: at('入れ替え後の案内') }).ok).toBe(true);
    expect(gas.tab(TAB)!.value(a, col(gas, '値'))).toBe('入れ替え後の案内');
    expect(gas.tab(TAB)!.value(b, col(gas, '値')) ?? '').toBe('');
  });

  it('更新番号が空のままの行（シートで直接足した）は 0 として読み、保存で 1 になる', () => {
    const gas = setup();
    SpreadsheetApp.getActive()!
      .getSheetByName(TAB)!
      .getRange(rowOf('guide'), col(gas, '更新番号'))
      .setValue('');
    expect(save({ guide: at('案内', 0) })).toMatchObject({
      ok: true,
      data: { revisions: { guide: 1 } },
    });
  });

  it("文字の設定は、先頭に ' を付けて数式にならない文字として書き、数とチェックボックスは数と真偽で書く", () => {
    const gas = setup();
    expect(save({ guide: at('=1+1'), maxTypes: at(4) }).ok).toBe(true);
    expect(save({ guide: at('2026/11/28', 1) }).ok).toBe(true);
    const sent = gas.writtenValues.flatMap((w) => w.values.flat());
    expect(sent).toContain("'=1+1");
    expect(sent).toContain("'2026/11/28");
    expect(sent).not.toContain('=1+1');
    expect(sent).toContain(4);
    expect(gas.tab(TAB)!.formula(rowOf('guide'), col(gas, '値'))).toBe('');
  });

  it('空の文字の設定（案内文を空にする）は、空のまま書く', () => {
    const gas = setup((s) => patch(s.settings, rowOf('guide'), { value: 'あった' }));
    expect(save({ guide: at('') }).ok).toBe(true);
    expect(valueCell(gas, 'guide') ?? '').toBe('');
  });

  it('検証はロックの外、更新番号の読み直しと書き込みはロックの中で1回。flush してからロックを外す', () => {
    const gas = setup();
    expect(save({ favoritesEnabled: at(false), guide: at('案内') }).ok).toBe(true);
    const ev = gas.events;
    const lockAt = ev.indexOf('lock:tryLock');
    const releaseAt = ev.indexOf('lock:releaseLock');
    const flushAt = ev.indexOf('flush');
    const writeAt = ev
      .map((e, i) => (e.startsWith(`sheet:${TAB}:set`) ? i : -1))
      .filter((i) => i >= 0);
    expect(ev.indexOf(`read:${TAB}`)).toBeLessThan(lockAt);
    expect(ev.slice(lockAt, writeAt[0]).includes(`read:${TAB}`)).toBe(true);
    expect(writeAt.every((i) => i > lockAt && i < flushAt)).toBe(true);
    expect(flushAt).toBeLessThan(releaseAt);
    expect(ev.filter((e) => e === 'lock:tryLock')).toHaveLength(1);
  });

  it('ロックを取る直前に別の処理が更新番号を上げていたら、ロックの中の読み直しで見つけ、何も書かずに CONFLICT', () => {
    const gas = setup();
    const lock = LockService.getScriptLock();
    const real = lock.tryLock.bind(lock);
    vi.spyOn(lock, 'tryLock').mockImplementation((ms: number) => {
      SpreadsheetApp.getActive()!
        .getSheetByName(TAB)!
        .getRange(rowOf('favoritesEnabled'), col(gas, '更新番号'))
        .setValue(5);
      return real(ms);
    });
    vi.spyOn(LockService, 'getScriptLock').mockReturnValue(lock);
    gas.resetRecords();
    const res = save({ favoritesEnabled: at(false, 0), guide: at('案内', 0) });
    expect((res as { currentRevisions: unknown }).currentRevisions).toEqual({
      favoritesEnabled: 5,
      guide: 0,
    });
    expect(valueCell(gas, 'guide')).toBe('注文の前にお読みください');
  });

  it('ロックが取れなければ、何も書かずに BUSY', () => {
    const gas = setup();
    gas.config.lockAcquired = false;
    expect(save({ favoritesEnabled: at(false) })).toMatchObject({ ok: false, code: 'BUSY' });
    expect(writes(gas)).toEqual([]);
  });
});

describe('保存先の設定の行が0行か2行以上なら、保存せずに知らせる', () => {
  it('0行: places が空で column が null の INVALID。書かず、ロックも取らない', () => {
    const gas = setup((s) => {
      s.settings.rows.splice(rowOf('guide') - 2, 1);
      s.settings.rowNumbers.splice(rowOf('guide') - 2, 1);
    });
    const res = save({ guide: at('新しい案内') });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '設定', places: [], column: null, message: NOT_FOUND }],
    });
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });

  it('2行以上（設定名「案内文」が5行目と15行目にある）: 重なっている行をすべて知らせる', () => {
    const gas = setup((s) => {
      s.settings.rows.push({ name: '案内文', value: '複写', revision: 0 });
      s.settings.rowNumbers.push(15);
    });
    const res = save({ guide: at('新しい案内') });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: '設定',
          places: [
            { row: 5, rowId: null },
            { row: 15, rowId: null },
          ],
          column: '設定名',
          message:
            '保存できませんでした。設定 5行目と15行目の設定名『案内文』が重なっています。PC でスプレッドシートの「非表示のシートを表示」から設定タブを開き、増えた方の行を消してから、もう一度操作してください。',
        },
      ],
    });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('送ったうちの1つでも保存先が0行か2行以上なら、ほかの設定も保存しない', () => {
    const gas = setup((s) => {
      s.settings.rows.push({ name: '案内文', value: '複写', revision: 0 });
      s.settings.rowNumbers.push(15);
    });
    expect(save({ guide: at('案内'), maxTypes: at(4) })).toMatchObject({ code: 'INVALID' });
    expect(gas.sheetWrites).toEqual([]);
    expect(shownValue(gas, 'maxTypes')).toBe('3');
  });
});

describe('入力の形（admin(ctx, request) の args）', () => {
  it.each<[string, unknown]>([
    ['args がない', undefined],
    ['args が配列', []],
    ['changes がない', {}],
    ['changes が null', { changes: null }],
    ['changes が配列', { changes: [] }],
    ['changes が空', { changes: {} }],
    ['知らない設定名', { changes: { nothing: { value: 1, revision: 0 } } }],
    ['設定名が __proto__', JSON.parse('{"changes":{"__proto__":{"value":1,"revision":0}}}')],
    ['設定名が toString', { changes: { toString: { value: 1, revision: 0 } } }],
    ['1つの変更が null', { changes: { favoritesEnabled: null } }],
    ['値の欄がない', { changes: { favoritesEnabled: { revision: 0 } } }],
    ['更新番号の欄がない', { changes: { favoritesEnabled: { value: true } } }],
    ['真偽の設定に文字', { changes: { favoritesEnabled: { value: 'yes', revision: 0 } } }],
    ['文字の設定に数', { changes: { guide: { value: 5, revision: 0 } } }],
    ['数の設定に文字', { changes: { maxTypes: { value: '3', revision: 0 } } }],
    ['数の設定に NaN', { changes: { maxTypes: { value: NaN, revision: 0 } } }],
    ['文字の設定に null', { changes: { guide: { value: null, revision: 0 } } }],
    ['更新番号が負', { changes: { favoritesEnabled: { value: true, revision: -1 } } }],
    ['更新番号が小数', { changes: { favoritesEnabled: { value: true, revision: 1.5 } } }],
    ['更新番号が文字', { changes: { favoritesEnabled: { value: true, revision: '0' } } }],
    ['更新番号が null', { changes: { favoritesEnabled: { value: true, revision: null } } }],
  ])('%s の保存は、書かずに BAD_REQUEST', (_name, args) => {
    const gas = setup();
    expect(call('saveSettings', args)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });

  it('数の設定の null は形として受け、値が空の誤り（INVALID）にする', () => {
    setup();
    expect(save({ maxTypes: at(null) })).toMatchObject({ code: 'INVALID' });
  });
});

describe('モジュールの操作の一覧', () => {
  it('adminOps に getSettings と saveSettings が入り、どちらも admin から呼べる', () => {
    setup();
    for (const op of ['getSettings', 'saveSettings']) expect(mod.adminOps).toContain(op);
    expect(call('getSettings', {}).ok).toBe(true);
    expect(call('saveSettings', { changes: {} })).toMatchObject({ code: 'BAD_REQUEST' });
  });
});
