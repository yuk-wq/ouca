// T4-10（#161）。カテゴリの名前変更・例外・取扱終了制限（categories-ops.test.ts から分割）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BEAN_TAB,
  CATEGORY_TAB,
  col,
  raw,
  saveCategory,
  setup,
  shown,
  usesStandard,
  writes,
  writtenTabs,
} from '../../../test/helpers/categories-ops';
import { CATEGORY, patch } from '../../../test/helpers/menu-fixtures';
import { beanId } from '../../../test/helpers/publish-book';
import { readMenuSheets } from '../../shared/menu/read';
import { validateMenu } from '../../shared/menu/validate';
import { collectRawMenuSheets } from '../publish/collect';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('シナリオ: カテゴリの名前を変えると、そのカテゴリを使う豆の行も書き換わる', () => {
  // 豆の 2、4、6 行目が STANDARD。ほかは SPECIAL
  const three = usesStandard([2, 4, 6]);

  it('カテゴリの行と、豆タブの3行のカテゴリが「定番」になり、書き換えた豆の行の更新番号も1上がる。rewrittenTabs は豆', () => {
    const gas = setup(three);
    const res = saveCategory(CATEGORY.standard, { name: '定番' });
    expect(res).toEqual({
      ok: true,
      data: { id: CATEGORY.standard, revision: 1, rewrittenTabs: ['豆'] },
    });
    expect(shown(gas, CATEGORY_TAB, 2, '名前')).toBe('定番');
    for (let r = 2; r <= 9; r++) {
      const renamed = [2, 4, 6].includes(r);
      expect(shown(gas, BEAN_TAB, r, 'カテゴリ'), `${r}行目`).toBe(renamed ? '定番' : 'SPECIAL');
      expect(shown(gas, BEAN_TAB, r, '更新番号'), `${r}行目`).toBe(renamed ? '1' : '0');
    }
  });

  it('豆の更新番号は照合せず、今の更新番号に1を足す。表示、取扱終了の豆も書き換える。豆のほかの欄は変えない', () => {
    const gas = setup((s) => {
      three(s);
      patch(s.products, 4, { revision: 5 });
      patch(s.products, 6, { discontinued: true, visible: false });
    });
    const before = shown(gas, BEAN_TAB, 4, '名前');
    expect(saveCategory(CATEGORY.standard, { name: '定番' }).ok).toBe(true);
    expect(shown(gas, BEAN_TAB, 4, '更新番号')).toBe('6');
    expect(shown(gas, BEAN_TAB, 6, 'カテゴリ')).toBe('定番');
    expect(shown(gas, BEAN_TAB, 6, '取扱終了')).toBe('TRUE');
    expect(shown(gas, BEAN_TAB, 4, '名前')).toBe(before);
    expect(shown(gas, BEAN_TAB, 4, '項目の値')).toContain('i2r4t6y8u');
  });

  it('過去の注文（DB、注文明細）は書き換えない', () => {
    const gas = setup(three);
    gas.addTab('DB', [['明細'], ['STANDARD エチオピア 200g']]);
    gas.addTab('注文明細', [['カテゴリ'], ['STANDARD']]);
    gas.resetRecords();
    expect(saveCategory(CATEGORY.standard, { name: '定番' }).ok).toBe(true);
    expect(gas.writtenValues.filter((w) => w.tab === 'DB' || w.tab === '注文明細')).toEqual([]);
    expect(gas.tab('DB')!.display(2, 1)).toBe('STANDARD エチオピア 200g');
    expect(gas.tab('注文明細')!.display(2, 1)).toBe('STANDARD');
    expect(writtenTabs(gas)).toEqual([CATEGORY_TAB, BEAN_TAB].sort());
  });

  it('名前を変えない保存は、豆タブに書かず、rewrittenTabs は空', () => {
    const gas = setup(three);
    expect(saveCategory(CATEGORY.standard, { price100g: 520 })).toMatchObject({
      ok: true,
      data: { rewrittenTabs: [] },
    });
    expect(writtenTabs(gas)).toEqual([CATEGORY_TAB]);
    expect(shown(gas, BEAN_TAB, 2, '更新番号')).toBe('0');
  });

  it('使う豆が0行のカテゴリの名前を変えても、豆タブに書かず、rewrittenTabs は空', () => {
    const gas = setup(usesStandard([]));
    expect(saveCategory(CATEGORY.standard, { name: '定番' })).toMatchObject({
      ok: true,
      data: { revision: 1, rewrittenTabs: [] },
    });
    expect(writtenTabs(gas)).toEqual([CATEGORY_TAB]);
  });

  it('別のカテゴリの名前を使う豆は書き換えない。名前の前後の空白は、読み取りと同じに無視して照らす', () => {
    const gas = setup((s) => {
      three(s);
      patch(s.products, 8, { category: ' STANDARD　' });
    });
    expect(saveCategory(CATEGORY.standard, { name: '定番' }).ok).toBe(true);
    expect(shown(gas, BEAN_TAB, 8, 'カテゴリ')).toBe('定番');
    expect(shown(gas, BEAN_TAB, 3, 'カテゴリ')).toBe('SPECIAL');
  });

  it('カテゴリの更新番号が違えば、豆タブも書かず CONFLICT', () => {
    const gas = setup((s) => {
      three(s);
      patch(s.categories, 2, { revision: 3 });
    });
    expect(saveCategory(CATEGORY.standard, { name: '定番' }, 2)).toMatchObject({
      code: 'CONFLICT',
    });
    expect(writes(gas)).toEqual([]);
    expect(shown(gas, BEAN_TAB, 2, 'カテゴリ')).toBe('STANDARD');
  });

  it('カテゴリの行と豆の行を、同じロックの中で書き、flush してからロックを外す', () => {
    const gas = setup(three);
    saveCategory(CATEGORY.standard, { name: '定番' });
    const ev = gas.events;
    const lockAt = ev.indexOf('lock:tryLock');
    const flushAt = ev.indexOf('flush');
    const releaseAt = ev.indexOf('lock:releaseLock');
    const writeAt = ev.map((e, i) => (/^sheet:[^:]+:set/.test(e) ? i : -1)).filter((i) => i >= 0);
    expect(ev.filter((e) => e === 'lock:tryLock')).toHaveLength(1);
    expect(writeAt.some((i) => ev[i]!.startsWith(`sheet:${BEAN_TAB}:`))).toBe(true);
    expect(writeAt.every((i) => i > lockAt && i < flushAt)).toBe(true);
    expect(flushAt).toBeLessThan(releaseAt);
  });

  it('ロックを取る直前に別の処理が足した、そのカテゴリを使う豆も、ロックの中で読み直して書き換える', () => {
    const gas = setup(three);
    const lock = LockService.getScriptLock();
    const real = lock.tryLock.bind(lock);
    vi.spyOn(lock, 'tryLock').mockImplementation((ms: number) => {
      const sheet = SpreadsheetApp.getActive()!.getSheetByName(BEAN_TAB)!;
      sheet.getRange(10, col(gas, BEAN_TAB, 'ID')).setValue(beanId(9));
      sheet.getRange(10, col(gas, BEAN_TAB, '名前')).setValue('別の処理の豆');
      sheet.getRange(10, col(gas, BEAN_TAB, 'カテゴリ')).setValue('STANDARD');
      return real(ms);
    });
    vi.spyOn(LockService, 'getScriptLock').mockReturnValue(lock);
    expect(saveCategory(CATEGORY.standard, { name: '定番' })).toMatchObject({
      data: { rewrittenTabs: ['豆'] },
    });
    expect(shown(gas, BEAN_TAB, 10, 'カテゴリ')).toBe('定番');
    expect(shown(gas, BEAN_TAB, 10, '更新番号')).toBe('1');
  });

  it('新しい名前がほかのカテゴリと同じなら、入力の誤りとして拒否し、豆タブも書かない', () => {
    const gas = setup(three);
    const res = saveCategory(CATEGORY.standard, { name: 'SPECIAL' });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: 'カテゴリ',
          places: [
            { row: 2, rowId: CATEGORY.standard },
            { row: 3, rowId: CATEGORY.special },
          ],
          message: 'カテゴリ 2行目と3行目の名前『SPECIAL』が重なっています',
        },
      ],
    });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('書き換えた豆の行の前からある誤り（保存する行でない）は、保存を止めない', () => {
    const gas = setup((s) => {
      three(s);
      patch(s.products, 2, { valuesText: '{}' });
    });
    expect(saveCategory(CATEGORY.standard, { name: '定番' }).ok).toBe(true);
    expect(shown(gas, BEAN_TAB, 2, 'カテゴリ')).toBe('定番');
  });
});

describe('カテゴリの名前の変更の例外（レビューの指摘）', () => {
  it('カテゴリの名前を空にする保存は、その行の誤りだけを知らせ、カテゴリが空の豆の誤りを並べない', () => {
    const gas = setup((s) => patch(s.products, 3, { category: '' }));
    const res = saveCategory(CATEGORY.limited, { name: '' });
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    if (res.ok || res.code !== 'INVALID') throw new Error('INVALID のはず');
    expect(res.errors.length).toBeGreaterThan(0);
    expect(res.errors.every((e) => e.tab === CATEGORY_TAB)).toBe(true);
    expect(writes(gas)).toEqual([]);
  });

  it('元の名前が空のカテゴリに名前を付ける保存は、名前の変更として扱わず、カテゴリが空の豆を書き換えない', () => {
    const gas = setup((s) => {
      patch(s.categories, 4, { name: '' });
      patch(s.products, 3, { category: '' });
    });
    const res = saveCategory(CATEGORY.limited, { name: '新カテゴリ' });
    expect(res).toMatchObject({ ok: true, data: { revision: 1, rewrittenTabs: [] } });
    expect(shown(gas, CATEGORY_TAB, 4, '名前')).toBe('新カテゴリ');
    expect(writtenTabs(gas)).toEqual([CATEGORY_TAB]);
    expect(shown(gas, BEAN_TAB, 3, 'カテゴリ')).toBe('');
    expect(shown(gas, BEAN_TAB, 3, '更新番号')).toBe('0');
  });

  it('元の名前と同じ名前のカテゴリがほかにもあるとき、名前を変える保存はカテゴリの行の名前だけを変え、豆タブは書き換えない', () => {
    const gas = setup((s) => {
      usesStandard([2, 4])(s);
      patch(s.categories, 3, { name: 'STANDARD' });
    });
    const res = saveCategory(CATEGORY.standard, { name: '定番' });
    expect(res).toEqual({
      ok: true,
      data: { id: CATEGORY.standard, revision: 1, rewrittenTabs: [] },
    });
    expect(shown(gas, CATEGORY_TAB, 2, '名前')).toBe('定番');
    expect(writtenTabs(gas)).toEqual([CATEGORY_TAB]);
    // 保存の後、名前の重なりの誤りは消え、豆は元の名前（もう一方のカテゴリ）を指し続ける
    const sheets = readMenuSheets(collectRawMenuSheets(SpreadsheetApp.getActive()!));
    expect(validateMenu(sheets).filter((e) => e.tab === 'カテゴリ')).toEqual([]);
    expect(shown(gas, BEAN_TAB, 2, 'カテゴリ')).toBe('STANDARD');
    expect(shown(gas, BEAN_TAB, 2, '更新番号')).toBe('0');
  });

  it('豆タブに更新番号の列がないとき、名前の変更は、カテゴリの行も書かずに例外にする', () => {
    const gas = setup(usesStandard([2]));
    SpreadsheetApp.getActive()!
      .getSheetByName(BEAN_TAB)!
      .getRange(1, col(gas, BEAN_TAB, '更新番号'))
      .setValue('メモ');
    gas.resetRecords();
    expect(() => saveCategory(CATEGORY.standard, { name: '定番' })).toThrow();
    expect(gas.writtenValues.filter((w) => w.tab === CATEGORY_TAB)).toEqual([]);
    expect(shown(gas, CATEGORY_TAB, 2, '名前')).toBe('STANDARD');
  });
});

describe('シナリオ: 取扱終了にしていない豆が使っているカテゴリは、取扱終了にできない', () => {
  it('そのカテゴリを取扱終了にして保存すると、使っている豆ごとの入力の誤りとして拒否し、書かず、ロックも取らない', () => {
    const gas = setup(usesStandard([5, 7]));
    const res = saveCategory(CATEGORY.standard, { discontinued: true });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: '豆',
          places: [{ row: 5, rowId: beanId(4) }],
          column: 'カテゴリ',
          message: '豆 5行目『ケニア』カテゴリ『STANDARD』は取扱終了です',
        },
        {
          tab: '豆',
          places: [{ row: 7, rowId: beanId(6) }],
          column: 'カテゴリ',
          message: '豆 7行目『ルワンダ』カテゴリ『STANDARD』は取扱終了です',
        },
      ],
    });
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });

  it('使っている豆がすべて取扱終了なら、取扱終了にできる（取扱終了の豆は取扱終了のカテゴリを使ってよい）', () => {
    const gas = setup((s) => {
      usesStandard([5])(s);
      patch(s.products, 5, { discontinued: true, visible: false });
    });
    expect(saveCategory(CATEGORY.standard, { discontinued: true }).ok).toBe(true);
    expect(raw(gas, CATEGORY_TAB, 2, '取扱終了')).toBe(true);
  });

  it('使う豆がないカテゴリは取扱終了にでき、取扱終了を外すこともできる', () => {
    const gas = setup(usesStandard([]));
    expect(saveCategory(CATEGORY.standard, { discontinued: true }).ok).toBe(true);
    expect(raw(gas, CATEGORY_TAB, 2, '取扱終了')).toBe(true);
    expect(saveCategory(CATEGORY.limited, { discontinued: false }).ok).toBe(true);
    expect(raw(gas, CATEGORY_TAB, 4, '取扱終了')).toBe(false);
  });

  it('名前を変えながら取扱終了にする保存も、名前を変えた後の豆で見て、取扱終了にしていない豆が使っていれば拒否する', () => {
    const gas = setup(usesStandard([5]));
    const res = saveCategory(CATEGORY.standard, { name: '定番', discontinued: true });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '豆', message: '豆 5行目『ケニア』カテゴリ『定番』は取扱終了です' }],
    });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('名前だけを変える保存は、豆の行も同じ名前に書き換わるので、豆のカテゴリの誤りで止まらない', () => {
    setup(usesStandard([5]));
    expect(saveCategory(CATEGORY.standard, { name: '定番' }).ok).toBe(true);
  });

  it('保存するカテゴリの名前を指さない豆の誤り（別のカテゴリを使う豆の誤りなど）は、保存を止めない', () => {
    const gas = setup((s) => {
      usesStandard([5])(s);
      patch(s.products, 3, { valuesText: '{}' });
    });
    expect(saveCategory(CATEGORY.special, { price100g: 610 }).ok).toBe(true);
    expect(shown(gas, CATEGORY_TAB, 3, '100g価格')).toBe('610');
  });
});

describe('取扱終了の誤りで保存を止める条件（errorsToStop の判定）', () => {
  it('取扱終了にしていないカテゴリを使う豆に、カテゴリの列の誤り（カテゴリにない名前）があっても、別のカテゴリの保存は止めない', () => {
    const gas = setup((s) => {
      usesStandard([])(s);
      patch(s.products, 3, { category: '存在しない' });
    });
    expect(saveCategory(CATEGORY.special, { price100g: 610 }).ok).toBe(true);
    expect(shown(gas, CATEGORY_TAB, 3, '100g価格')).toBe('610');
  });

  it('取扱終了にするカテゴリを使う取扱終了の豆に、カテゴリの列でない誤り（取扱終了なのに表示になっている）があっても、止めない', () => {
    const gas = setup((s) => {
      usesStandard([5])(s);
      patch(s.products, 5, { discontinued: true, visible: true });
    });
    expect(saveCategory(CATEGORY.standard, { discontinued: true }).ok).toBe(true);
    expect(raw(gas, CATEGORY_TAB, 2, '取扱終了')).toBe(true);
  });

  it('取扱終了にするカテゴリを使う、取扱終了にしていない豆の誤りは止める（比較用）', () => {
    setup(usesStandard([5]));
    expect(saveCategory(CATEGORY.standard, { discontinued: true })).toMatchObject({
      code: 'INVALID',
    });
  });
});
