// T4-13（#164）。足したアイコンの名前変更・削除拒否と純粋関数（order-choices-icons.test.ts から分割）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CATEGORY, ICON, PNG, addedIconRow, patch } from '../../../test/helpers/menu-fixtures';
import {
  BEAN_TAB,
  CATEGORY_TAB,
  ICON_TAB,
  NOT_FOUND,
  call,
  col,
  deleteIcon,
  lastRow,
  saveIcon,
  setup,
  sheetsNow,
  shown,
  usesGesha,
  writes,
  writtenTabs,
} from '../../../test/helpers/order-choices-icons';
import { beanId, eightBeans } from '../../../test/helpers/publish-book';
import type { MenuSheets } from '../../shared/menu/types';
import { validateMenu } from '../../shared/menu/validate';
import type { ValidationError } from '../../shared/types';
import {
  addedIconErrorsToStop,
  iconInUseErrors,
  rewritesIconReferences,
  rowsUsingIcon,
} from './order-choices-icons';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('足したアイコンの名前を変えると、使う豆とカテゴリのアイコンの欄も書き換わる', () => {
  it('豆（取扱終了を含む）とカテゴリ（表示のない行を含む）の旧い名前を新しい名前にし、書き換えた行の更新番号を1上げ、rewrittenTabs に豆、カテゴリを返す', () => {
    const gas = setup(usesGesha);
    const res = saveIcon(ICON.gesha, 'ゲイシャ改');
    expect(res).toEqual({
      ok: true,
      data: { id: ICON.gesha, revision: 1, rewrittenTabs: [BEAN_TAB, CATEGORY_TAB] },
    });
    expect(shown(gas, ICON_TAB, 2, '名前')).toBe('追加_ゲイシャ改');
    expect(shown(gas, ICON_TAB, 2, '更新番号')).toBe('1');
    expect(shown(gas, BEAN_TAB, 2, 'アイコン')).toBe('追加_ゲイシャ改');
    expect(shown(gas, BEAN_TAB, 2, '更新番号')).toBe('1');
    // 取扱終了の豆の更新番号は、今の更新番号に 1 を足す（照合しない）
    expect(shown(gas, BEAN_TAB, 5, 'アイコン')).toBe('追加_ゲイシャ改');
    expect(shown(gas, BEAN_TAB, 5, '更新番号')).toBe('8');
    expect(shown(gas, CATEGORY_TAB, 3, 'アイコン')).toBe('追加_ゲイシャ改');
    expect(shown(gas, CATEGORY_TAB, 3, '更新番号')).toBe('3');
    // 使っていない行と、ほかのアイコンを使う行は変わらない
    expect(shown(gas, BEAN_TAB, 3, 'アイコン')).toBe('');
    expect(shown(gas, BEAN_TAB, 3, '更新番号')).toBe('0');
    expect(shown(gas, BEAN_TAB, 6, 'アイコン')).toBe('追加_季節');
    expect(shown(gas, BEAN_TAB, 6, '更新番号')).toBe('5');
    expect(shown(gas, CATEGORY_TAB, 4, 'アイコン')).toBe('追加_季節');
    expect(shown(gas, CATEGORY_TAB, 2, '更新番号')).toBe('0');
    expect(shown(gas, BEAN_TAB, 5, '取扱終了')).toBe('TRUE');
  });

  it('書き換えた後の豆とカテゴリは、アイコンの検証に通る（旧い名前を残さない）', () => {
    setup(usesGesha);
    expect(saveIcon(ICON.gesha, 'ゲイシャ改').ok).toBe(true);
    expect(validateMenu(sheetsNow()).filter((e) => e.column === 'アイコン')).toEqual([]);
  });

  it('使うのが豆だけなら rewrittenTabs は豆だけ、カテゴリだけならカテゴリだけ、だれも使わなければ空', () => {
    setup((s) => patch(s.products, 2, { icon: '追加_ゲイシャ' }));
    expect(saveIcon(ICON.gesha, 'あ')).toMatchObject({ data: { rewrittenTabs: [BEAN_TAB] } });
    setup((s) => patch(s.categories, 3, { icon: '追加_ゲイシャ' }));
    expect(saveIcon(ICON.gesha, 'あ')).toMatchObject({ data: { rewrittenTabs: [CATEGORY_TAB] } });
    const gas = setup();
    expect(saveIcon(ICON.gesha, 'あ')).toMatchObject({ data: { rewrittenTabs: [] } });
    expect(writtenTabs(gas)).toEqual([ICON_TAB]);
  });

  it('書き換えは、豆とカテゴリを同じロックの中で読み直し、アイコンの行と同じロックの中で書き、flush してからロックを外す', () => {
    const gas = setup(usesGesha);
    expect(saveIcon(ICON.gesha, 'ゲイシャ改').ok).toBe(true);
    const ev = gas.events;
    const lockAt = ev.indexOf('lock:tryLock');
    const releaseAt = ev.indexOf('lock:releaseLock');
    const flushAt = ev.indexOf('flush');
    const writeAt = ev.map((e, i) => (/^sheet:[^:]+:set/.test(e) ? i : -1)).filter((i) => i >= 0);
    expect(ev.indexOf(`read:${ICON_TAB}`)).toBeLessThan(lockAt);
    expect(ev.slice(lockAt, writeAt[0]).includes(`read:${BEAN_TAB}`)).toBe(true);
    expect(ev.slice(lockAt, writeAt[0]).includes(`read:${CATEGORY_TAB}`)).toBe(true);
    expect(writeAt.every((i) => i > lockAt && i < flushAt)).toBe(true);
    expect(flushAt).toBeLessThan(releaseAt);
    expect(ev.filter((e) => e === 'lock:tryLock')).toHaveLength(1);
  });

  it('検証の後でロックを取る前に豆が足されても、ロックの中で読み直した旧い名前の豆を書き換える', () => {
    const gas = setup((s) => patch(s.products, 2, { icon: '追加_ゲイシャ' }));
    const lock = LockService.getScriptLock();
    const real = lock.tryLock.bind(lock);
    vi.spyOn(lock, 'tryLock').mockImplementation((ms: number) => {
      SpreadsheetApp.getActive()!
        .getSheetByName(BEAN_TAB)!
        .getRange(7, col(gas, BEAN_TAB, 'アイコン'))
        .setValue('追加_ゲイシャ');
      return real(ms);
    });
    vi.spyOn(LockService, 'getScriptLock').mockReturnValue(lock);
    expect(saveIcon(ICON.gesha, 'ゲイシャ改').ok).toBe(true);
    expect(shown(gas, BEAN_TAB, 7, 'アイコン')).toBe('追加_ゲイシャ改');
    expect(shown(gas, BEAN_TAB, 7, '更新番号')).toBe('1');
  });

  it('画像だけを変える保存（名前は同じ）は、アイコンの行だけを書き換え、豆とカテゴリは書き換えない', () => {
    const gas = setup(usesGesha);
    const other = 'data:image/png;base64,AAAA';
    expect(saveIcon(ICON.gesha, 'ゲイシャ', other)).toEqual({
      ok: true,
      data: { id: ICON.gesha, revision: 1, rewrittenTabs: [] },
    });
    expect(shown(gas, ICON_TAB, 2, '画像')).toBe(other);
    expect(writtenTabs(gas)).toEqual([ICON_TAB]);
    expect(shown(gas, BEAN_TAB, 2, '更新番号')).toBe('0');
  });

  it('名前と画像を1回の保存で変えられる', () => {
    const gas = setup(usesGesha);
    const other = 'data:image/png;base64,AAAA';
    expect(saveIcon(ICON.gesha, 'ゲイシャ改', other).ok).toBe(true);
    expect(shown(gas, ICON_TAB, 2, '画像')).toBe(other);
    expect(shown(gas, BEAN_TAB, 2, 'アイコン')).toBe('追加_ゲイシャ改');
  });

  it('元の名前が空の行の名前を直しても、アイコンの欄が空の豆とカテゴリは書き換えない', () => {
    const gas = setup((s) => patch(s.addedIcons, 2, { name: '' }));
    expect(saveIcon(ICON.gesha, 'ゲイシャ')).toMatchObject({
      ok: true,
      data: { rewrittenTabs: [] },
    });
    expect(writtenTabs(gas)).toEqual([ICON_TAB]);
    expect(shown(gas, BEAN_TAB, 2, 'アイコン')).toBe('');
    expect(shown(gas, BEAN_TAB, 2, '更新番号')).toBe('0');
  });

  it('元の名前をアイコンタブのほかの行も持っているときは、豆とカテゴリは書き換えない（ほかの行を指し続ける）', () => {
    const gas = setup((s) => {
      patch(s.products, 2, { icon: '追加_季節' });
      patch(s.addedIcons, 2, { name: '追加_季節' });
    });
    expect(saveIcon(ICON.gesha, 'ゲイシャ')).toMatchObject({
      ok: true,
      data: { rewrittenTabs: [] },
    });
    expect(shown(gas, ICON_TAB, 2, '名前')).toBe('追加_ゲイシャ');
    expect(shown(gas, BEAN_TAB, 2, 'アイコン')).toBe('追加_季節');
    expect(shown(gas, BEAN_TAB, 2, '更新番号')).toBe('0');
  });

  it('新しい名前が、ほかのアイコンの名前と重なるなら INVALID で、アイコンも豆も書かない', () => {
    const gas = setup(usesGesha);
    expect(saveIcon(ICON.gesha, '季節')).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: ICON_TAB, column: '名前' }],
    });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('更新番号が違えば CONFLICT で、豆もカテゴリも書き換えない', () => {
    const gas = setup((s) => {
      usesGesha(s);
      patch(s.addedIcons, 2, { revision: 4 });
    });
    expect(saveIcon(ICON.gesha, 'ゲイシャ改', PNG, 3)).toMatchObject({
      ok: false,
      code: 'CONFLICT',
    });
    expect(writes(gas)).toEqual([]);
  });
});

describe('シナリオ: 使われているアイコンは消せない', () => {
  it('取扱終了にしていない豆が「追加_ゲイシャ」を使っているとき、消さずに、使っている豆を知らせる（INVALID。ロックの外で判定し、何も書かない）', () => {
    const gas = setup((s) => patch(s.products, 5, { icon: '追加_ゲイシャ' }));
    const res = deleteIcon(ICON.gesha);
    expect(res).toEqual({
      ok: false,
      code: 'INVALID',
      detail: expect.any(String),
      errors: [
        {
          tab: BEAN_TAB,
          places: [{ row: 5, rowId: beanId(4) }],
          column: 'アイコン',
          message:
            '豆 5行目『ケニア』がアイコン『追加_ゲイシャ』を使っているので、消せません。豆のアイコンを変えてから、もう一度消してください',
        },
      ],
    });
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
    expect(lastRow(gas, ICON_TAB)).toBe(3);
  });

  it('取扱終了にしていないカテゴリが使っているときは、カテゴリの行を知らせる。豆とカテゴリの両方が使っていれば、使っている行ごとに誤りを返す', () => {
    setup((s) => patch(s.categories, 3, { icon: '追加_季節' }));
    expect(deleteIcon(ICON.season)).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: CATEGORY_TAB,
          places: [{ row: 3, rowId: CATEGORY.special }],
          column: 'アイコン',
          message:
            'カテゴリ 3行目『SPECIAL』がアイコン『追加_季節』を使っているので、消せません。カテゴリのアイコンを変えてから、もう一度消してください',
        },
      ],
    });
    setup((s) => {
      patch(s.products, 5, { icon: '追加_ゲイシャ' });
      patch(s.products, 7, { icon: '追加_ゲイシャ' });
      patch(s.categories, 3, { icon: '追加_ゲイシャ' });
    });
    const res = deleteIcon(ICON.gesha) as { errors: ValidationError[] };
    expect(res.errors.map((e) => [e.tab, e.places[0]!.row])).toEqual([
      [BEAN_TAB, 5],
      [BEAN_TAB, 7],
      [CATEGORY_TAB, 3],
    ]);
  });

  it('表示をオフにしただけの豆（取扱終了ではない）が使っていても、消せない', () => {
    const gas = setup((s) => patch(s.products, 5, { icon: '追加_ゲイシャ', visible: false }));
    expect(deleteIcon(ICON.gesha)).toMatchObject({ ok: false, code: 'INVALID' });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('取扱終了の豆とカテゴリだけが使っているアイコンは消せる。行が消え、使っていた行のアイコンの欄と更新番号は書き換えない。返り値は id', () => {
    const gas = setup((s) => {
      patch(s.products, 5, {
        icon: '追加_ゲイシャ',
        discontinued: true,
        visible: false,
        revision: 7,
      });
      patch(s.categories, 4, { icon: '追加_ゲイシャ', discontinued: true });
    });
    expect(deleteIcon(ICON.gesha)).toEqual({ ok: true, data: { id: ICON.gesha } });
    expect(lastRow(gas, ICON_TAB)).toBe(2);
    expect(shown(gas, ICON_TAB, 2, 'ID')).toBe(ICON.season);
    expect(shown(gas, BEAN_TAB, 5, 'アイコン')).toBe('追加_ゲイシャ');
    expect(shown(gas, BEAN_TAB, 5, '更新番号')).toBe('7');
    expect(shown(gas, CATEGORY_TAB, 4, 'アイコン')).toBe('追加_ゲイシャ');
    expect(writtenTabs(gas).filter((t) => t === BEAN_TAB || t === CATEGORY_TAB)).toEqual([]);
  });

  it('だれも使っていないアイコンは消せる', () => {
    const gas = setup();
    expect(deleteIcon(ICON.season)).toEqual({ ok: true, data: { id: ICON.season } });
    expect(lastRow(gas, ICON_TAB)).toBe(2);
  });

  it('更新番号が違えば CONFLICT で消さない', () => {
    const gas = setup((s) => patch(s.addedIcons, 3, { revision: 2 }));
    const res = deleteIcon(ICON.season, 1);
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect((res as { currentRevisions: unknown }).currentRevisions).toEqual({ [ICON.season]: 2 });
    expect(lastRow(gas, ICON_TAB)).toBe(3);
  });

  it('ロックが取れなければ BUSY で消さない', () => {
    const gas = setup();
    gas.config.lockAcquired = false;
    expect(deleteIcon(ICON.season)).toMatchObject({ ok: false, code: 'BUSY' });
    expect(lastRow(gas, ICON_TAB)).toBe(3);
  });

  it('保存先の行が0行なら INVALID（places は空）、2行以上なら INVALID（重なる行すべて）で、消さない', () => {
    const gas = setup();
    expect(deleteIcon('a0000000z')).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: ICON_TAB, places: [], column: null, message: NOT_FOUND(ICON_TAB) }],
    });
    const gas2 = setup((s) => patch(s.addedIcons, 3, { id: ICON.gesha }));
    expect(deleteIcon(ICON.gesha)).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: ICON_TAB, column: 'ID', places: [{ row: 2 }, { row: 3 }] }],
    });
    expect(gas.sheetWrites).toEqual([]);
    expect(lastRow(gas2, ICON_TAB)).toBe(3);
  });

  it('引数の形の誤り（id が文字列でない、revision が整数でない）は BAD_REQUEST', () => {
    const gas = setup();
    for (const args of [
      null,
      {},
      { id: 1, revision: 0 },
      { id: ICON.gesha, revision: '0' },
      { id: ICON.gesha, revision: -1 },
      { id: ICON.gesha },
    ]) {
      expect(call('deleteAddedIcon', args)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    }
    expect(gas.sheetWrites).toEqual([]);
  });
});

describe('アイコンを使っている行の判定と、保存を止める誤りの絞り込み（純粋関数）', () => {
  const sheets = (): MenuSheets => {
    const s = eightBeans();
    usesGesha(s);
    return s;
  };

  it('rowsUsingIcon は、名前を使う豆とカテゴリの行の番号を、取扱終了かとともに返す。名前の前後の空白は読み取りと同じに無視する', () => {
    const s = sheets();
    patch(s.products, 7, { icon: ' 追加_ゲイシャ ' });
    expect(rowsUsingIcon(s, '追加_ゲイシャ')).toEqual([
      { tab: BEAN_TAB, row: 2, id: beanId(1), discontinued: false },
      { tab: BEAN_TAB, row: 5, id: beanId(4), discontinued: true },
      { tab: BEAN_TAB, row: 7, id: beanId(6), discontinued: false },
      { tab: CATEGORY_TAB, row: 3, id: CATEGORY.special, discontinued: false },
    ]);
    expect(rowsUsingIcon(s, '追加_なし')).toEqual([]);
  });

  it('rowsUsingIcon は、名前が空なら、アイコンの欄が空の行を使っているとは数えない', () => {
    expect(rowsUsingIcon(sheets(), '')).toEqual([]);
  });

  it('iconInUseErrors は、取扱終了にしていない行だけを、使っている行ごとの誤りにする。使っていなければ空', () => {
    const errors = iconInUseErrors(sheets(), '追加_ゲイシャ');
    expect(errors.map((e) => [e.tab, e.places[0]!.row, e.column])).toEqual([
      [BEAN_TAB, 2, 'アイコン'],
      [CATEGORY_TAB, 3, 'アイコン'],
    ]);
    expect(errors[0]!.message).toBe(
      '豆 2行目『エチオピア』がアイコン『追加_ゲイシャ』を使っているので、消せません。豆のアイコンを変えてから、もう一度消してください',
    );
    expect(iconInUseErrors(sheets(), '追加_季節')).toEqual([
      expect.objectContaining({ tab: BEAN_TAB, places: [{ row: 6, rowId: beanId(5) }] }),
    ]);
    const s = sheets();
    patch(s.products, 2, { icon: '' });
    patch(s.categories, 3, { icon: '' });
    expect(iconInUseErrors(s, '追加_ゲイシャ')).toEqual([]);
  });

  it('rewritesIconReferences は、元の名前が空でなく、新しい名前と違い、ほかに同じ名前の行がないときだけ true', () => {
    const rows = [
      addedIconRow('a0000000a', '追加_ゲイシャ'),
      addedIconRow('a0000000b', '追加_季節'),
      addedIconRow('a0000000c', '追加_季節'),
      addedIconRow('a0000000d', ''),
    ];
    const icons = { rows, rowNumbers: [2, 3, 4, 5] };
    expect(rewritesIconReferences(icons, 0, '追加_ゲイシャ改')).toBe(true);
    expect(rewritesIconReferences(icons, 0, '追加_ゲイシャ')).toBe(false);
    expect(rewritesIconReferences(icons, 1, '追加_季節改')).toBe(false);
    expect(rewritesIconReferences(icons, 3, '追加_新')).toBe(false);
    expect(rewritesIconReferences({ rows: [], rowNumbers: [] }, -1, '追加_新')).toBe(false);
  });

  it('addedIconErrorsToStop は、アイコンタブの誤りのうち、保存する行の ID が places にあるものだけを返す。タブ全体の誤りとほかの行の誤りは止めない', () => {
    const err = (
      tab: ValidationError['tab'],
      places: ValidationError['places'],
    ): ValidationError => ({ tab, places, column: '名前', message: 'x' });
    const mine = err(ICON_TAB, [{ row: 2, rowId: ICON.gesha }]);
    const both = err(ICON_TAB, [
      { row: 2, rowId: ICON.gesha },
      { row: 3, rowId: ICON.season },
    ]);
    const others = [
      err(ICON_TAB, [{ row: 3, rowId: ICON.season }]),
      err(ICON_TAB, []),
      err(BEAN_TAB, [{ row: 2, rowId: ICON.gesha }]),
    ];
    expect(addedIconErrorsToStop([mine, both, ...others], ICON.gesha)).toEqual([mine, both]);
  });
});
