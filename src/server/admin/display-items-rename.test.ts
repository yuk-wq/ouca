// T4-5（#30）。項目の名前変更・例外・選択肢列名変更・重複拒否・公開通過・豆行不変・列使い回し（display-ops.test.ts から分割）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BAND_TAB,
  BEAN_TAB,
  FILTER_TAB,
  ITEM_TAB,
  ITEM_X,
  OPTION_TAB,
  SORT_TAB,
  acidUsedEverywhere,
  balanceGroup,
  balanceIds,
  call,
  display,
  headerOf,
  newItem,
  noChange,
  optionCol,
  optionRevision,
  optionValues,
  saveItem,
  scaleRow,
  setup,
  shown,
  targetsOf,
  tasteOptions,
  writes,
  writtenTabs,
} from '../../../test/helpers/display-ops';
import { ITEM, addRow, patch, removeRow } from '../../../test/helpers/menu-fixtures';
import { CLOCK, columnOfHeader, publishedMenuJson } from '../../../test/helpers/publish-book';
import { ctxOf } from '../../../test/helpers/sheet-book';
import type { SaveRowData } from '../../shared/admin-api';
import { readMenuSheets } from '../../shared/menu/read';
import type { MenuSheets } from '../../shared/menu/types';
import { validateMenu } from '../../shared/menu/validate';
import type { Catalog } from '../../shared/types';
import { collectRawMenuSheets } from '../publish/collect';
import { publishMenu } from '../publish/publish';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const V = '1.0.0';

describe('シナリオ: 項目の名前を変えると、関係するタブの名前がそろって変わる', () => {
  const rename = () => saveItem(ITEM.acid, { name: '酸の強さ' });

  it('項目タブ、区分け、絞り込み、並べ替えの「酸味」がすべて「酸の強さ」になり、書き換えたタブを順に rewrittenTabs で返す', () => {
    const gas = setup(acidUsedEverywhere);
    expect(rename()).toEqual({
      ok: true,
      data: { id: ITEM.acid, revision: 1, rewrittenTabs: ['区分け', '絞り込み', '並べ替え'] },
    });
    expect(shown(gas, ITEM_TAB, 3, 'name')).toBe('酸の強さ');
    expect([5, 6].map((r) => shown(gas, BAND_TAB, r, 'item'))).toEqual(['酸の強さ', '酸の強さ']);
    expect(shown(gas, FILTER_TAB, 3, 'target')).toBe('酸の強さ');
    expect(shown(gas, SORT_TAB, 5, 'target')).toBe('酸の強さ');
    expect(shown(gas, FILTER_TAB, 3, 'label')).toBe('酸味');
  });

  it('書き換えた区分け、絞り込み、並べ替えの行の更新番号が 1 上がり、ほかの行は変わらない', () => {
    const gas = setup(acidUsedEverywhere);
    rename();
    expect([5, 6].map((r) => shown(gas, BAND_TAB, r, 'revision'))).toEqual(['1', '1']);
    expect(shown(gas, FILTER_TAB, 3, 'revision')).toBe('1');
    expect(shown(gas, SORT_TAB, 5, 'revision')).toBe('1');
    expect([3, 4].map((r) => shown(gas, BAND_TAB, r, 'revision'))).toEqual(['0', '0']);
    expect([3, 4].map((r) => shown(gas, BAND_TAB, r, 'item'))).toEqual(['焙煎度', '焙煎度']);
    expect(shown(gas, FILTER_TAB, 4, 'revision')).toBe('0');
    expect(shown(gas, FILTER_TAB, 4, 'target')).toBe('焙煎度');
    expect(shown(gas, SORT_TAB, 3, 'revision')).toBe('0');
    expect(shown(gas, SORT_TAB, 3, 'target')).toBe('焙煎度');
    expect(shown(gas, ITEM_TAB, 3, 'revision')).toBe('1');
  });

  it('過去の注文（DB、注文明細）と豆タブは書き換えない', () => {
    const gas = setup(acidUsedEverywhere);
    gas.addTab('DB', [
      ['受付番号', '内容'],
      ['A0001', '酸味'],
    ]);
    gas.addTab('注文明細', [
      ['受付番号', '項目'],
      ['A0001', '酸味'],
    ]);
    gas.resetRecords();
    rename();
    expect(writtenTabs(gas)).toEqual(['並べ替え', '絞り込み', '区分け', '項目'].sort());
    expect(gas.tab('DB')!.display(2, 2)).toBe('酸味');
    expect(gas.tab('注文明細')!.display(2, 2)).toBe('酸味');
  });

  it('項目の行と、ほかのタブの行を、同じロックの中で書き、flush してからロックを外す', () => {
    const gas = setup(acidUsedEverywhere);
    rename();
    const ev = gas.events;
    const lockAt = ev.indexOf('lock:tryLock');
    const flushAt = ev.indexOf('flush');
    const releaseAt = ev.indexOf('lock:releaseLock');
    const writeAt = ev.map((e, i) => (/^sheet:[^:]+:set/.test(e) ? i : -1)).filter((i) => i >= 0);
    expect(ev.filter((e) => e === 'lock:tryLock')).toHaveLength(1);
    expect(writeAt.length).toBeGreaterThan(0);
    expect(writeAt.every((i) => i > lockAt && i < flushAt)).toBe(true);
    expect(flushAt).toBeLessThan(releaseAt);
    expect(ev.indexOf(`read:${ITEM_TAB}`)).toBeLessThan(lockAt);
  });

  it('ロックを取る直前に別の処理が足した、その名前を使う区分けの行も、ロックの中で読み直して書き換える', () => {
    const gas = setup(acidUsedEverywhere);
    const lock = LockService.getScriptLock();
    const real = lock.tryLock.bind(lock);
    vi.spyOn(lock, 'tryLock').mockImplementation((ms: number) => {
      const sheet = SpreadsheetApp.getActive()!.getSheetByName(BAND_TAB)!;
      const col = (field: string) => columnOfHeader(gas, BAND_TAB, headerOf(BAND_TAB, field));
      sheet.getRange(7, col('id')).setValue('r5a6s7d8f');
      sheet.getRange(7, col('item')).setValue('酸味');
      sheet.getRange(7, col('name')).setValue('別の処理');
      return real(ms);
    });
    vi.spyOn(LockService, 'getScriptLock').mockReturnValue(lock);
    rename();
    expect(shown(gas, BAND_TAB, 7, 'item')).toBe('酸の強さ');
    expect(shown(gas, BAND_TAB, 7, 'revision')).toBe('1');
  });

  it('項目の更新番号が違えば、ほかのタブも書かず CONFLICT', () => {
    const gas = setup((s) => {
      acidUsedEverywhere(s);
      patch(s.items, 3, { revision: 4 });
    });
    const res = saveItem(ITEM.acid, { name: '酸の強さ' }, 3);
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect((res as { currentRevisions: unknown }).currentRevisions).toEqual({ [ITEM.acid]: 4 });
    expect(writes(gas)).toEqual([]);
  });

  it('名前を変えない保存や未使用項目の変更は項目タブだけ書き、前後の空白は無視して照らす', () => {
    const gas = setup(acidUsedEverywhere);
    expect(saveItem(ITEM.acid, { onCard: false })).toMatchObject({
      ok: true,
      data: { rewrittenTabs: [] },
    });
    expect(writtenTabs(gas)).toEqual(['項目']);

    const gas2 = setup();
    expect(saveItem(ITEM.organic, { name: '有機' })).toMatchObject({
      ok: true,
      data: { rewrittenTabs: [] },
    });
    expect(writtenTabs(gas2)).toEqual(['項目']);

    const gas3 = setup((s) => {
      acidUsedEverywhere(s);
      patch(s.bands, 5, { item: ' 酸味　' });
    });
    saveItem(ITEM.acid, { name: '酸の強さ' });
    expect(shown(gas3, BAND_TAB, 5, 'item')).toBe('酸の強さ');
  });
});

describe('項目の名前の変更の例外（元の名前が空、同じ名前の項目の行がほかにもある）', () => {
  it('元の名前が空の項目に名前を付ける保存は、項目の行だけを変え、項目が空の区分けなどは書き換えない', () => {
    const gas = setup((s) => {
      patch(s.items, 3, { name: '' });
      patch(s.bands, 3, { item: '' });
      patch(s.sorts, 3, { target: '' });
    });
    const res = saveItem(ITEM.acid, { name: '酸の強さ' });
    expect(res).toMatchObject({ ok: true, data: { revision: 1, rewrittenTabs: [] } });
    expect(shown(gas, ITEM_TAB, 3, 'name')).toBe('酸の強さ');
    expect(shown(gas, BAND_TAB, 3, 'item')).toBe('');
    expect(shown(gas, BAND_TAB, 3, 'revision')).toBe('0');
    expect(shown(gas, SORT_TAB, 3, 'target')).toBe('');
    expect(writtenTabs(gas)).toEqual(['項目']);
  });

  it('同じ名前の項目の行がほかにもあるとき、名前を変える保存は項目の行だけを変え、ほかのタブは書き換えない', () => {
    const gas = setup((s) => {
      acidUsedEverywhere(s);
      addRow(s.items, 7, scaleRow(ITEM_X.sweet, '酸味', ''));
    });
    expect(saveItem(ITEM.acid, { name: '酸の強さ' })).toMatchObject({
      ok: true,
      data: { rewrittenTabs: [] },
    });
    expect(shown(gas, ITEM_TAB, 3, 'name')).toBe('酸の強さ');
    expect(shown(gas, BAND_TAB, 5, 'item')).toBe('酸味');
    expect(shown(gas, BAND_TAB, 5, 'revision')).toBe('0');
    expect(shown(gas, FILTER_TAB, 3, 'target')).toBe('酸味');
    expect(shown(gas, SORT_TAB, 5, 'target')).toBe('酸味');
    expect(writtenTabs(gas)).toEqual(['項目']);
  });
});

describe('シナリオ: 選択式の項目の名前を変えると、選択肢タブの列名も変わる', () => {
  it('選択肢タブの1行目と列の更新番号・絞り込みの対象が変わり、候補は残り豆の行は変わらない', () => {
    const gas = setup(tasteOptions);
    const res = saveItem(ITEM.taste, { name: '風味' });
    expect(res).toMatchObject({ ok: true, data: { id: ITEM.taste, revision: 1 } });
    expect((res as { data: SaveRowData }).data.rewrittenTabs).toEqual(['選択肢', '絞り込み']);
    expect(optionCol(gas, '味わい')).toBe(0);
    expect(optionCol(gas, '風味')).toBe(1);
    expect(optionValues(gas, '風味')).toEqual(['ナッツ', 'フルーティ', 'ビター']);
    expect(optionRevision(gas, '風味')).toBe('1');
    expect(optionRevision(gas, '産地')).toBe('0');
    expect(shown(gas, FILTER_TAB, 2, 'target')).toBe('風味');
    expect(writtenTabs(gas)).not.toContain(BEAN_TAB);
  });
});

describe('シナリオ: すでにある名前には変えられない', () => {
  it('「酸味」を、すでにある項目名に変える保存は、重複を理由に INVALID で拒否し、どのタブも変えない', () => {
    const gas = setup(acidUsedEverywhere);
    const res = saveItem(ITEM.acid, { name: '焙煎度' });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '項目', places: [{ row: 2 }, { row: 3 }], column: '項目名' }],
    });
    expect((res as { errors: { message: string }[] }).errors[0]!.message).toBe(
      '項目 2行目と3行目の項目名『焙煎度』が重なっています',
    );
    noChange(gas);
  });
});

describe('シナリオ: 項目の名前を変えた後の公開が通る', () => {
  it('「酸味」や選択式の項目名、グループ名を変えた後も検証の誤りは出ず、公開される', () => {
    const gas = setup(acidUsedEverywhere);
    const sheets = () => readMenuSheets(collectRawMenuSheets(SpreadsheetApp.getActive()!));
    expect(validateMenu(sheets())).toEqual([]);
    expect(saveItem(ITEM.acid, { name: '酸の強さ' }).ok).toBe(true);
    expect(validateMenu(sheets())).toEqual([]);
    publishMenu(ctxOf(V), CLOCK);
    expect(gas.alerts).toEqual([]);
    expect(gas.toasts).toEqual(['8種類を公開しました']);
    expect(publishedMenuJson(gas)).toContain('酸の強さ');

    setup((s) => {
      balanceGroup(s);
      tasteOptions(s);
    });
    expect(saveItem(ITEM.taste, { name: '風味' }).ok).toBe(true);
    expect(validateMenu(sheets())).toEqual([]);
    const items = display().items.filter((i) => balanceIds.includes(i.id));
    expect(
      call('renameGroup', { from: '味のバランス', to: '味の傾向', items: targetsOf(items) }).ok,
    ).toBe(true);
    expect(validateMenu(sheets())).toEqual([]);
  });
});

describe('シナリオ: 項目の名前を変えても豆の行は書き換わらない', () => {
  it('項目「焙煎度」の名前を「焙煎の度合い」に変えても、豆タブの行は書き換わらず、更新番号も変わらない。公開したメニューでは新しい名前で値が出る', () => {
    const gas = setup();
    const before = [2, 3, 4, 5, 6, 7, 8, 9].map((r) => [
      shown(gas, BEAN_TAB, r, 'valuesText'),
      shown(gas, BEAN_TAB, r, 'revision'),
    ]);
    expect(saveItem(ITEM.roast, { name: '焙煎の度合い' }).ok).toBe(true);
    expect(writtenTabs(gas)).not.toContain(BEAN_TAB);
    const after = [2, 3, 4, 5, 6, 7, 8, 9].map((r) => [
      shown(gas, BEAN_TAB, r, 'valuesText'),
      shown(gas, BEAN_TAB, r, 'revision'),
    ]);
    expect(after).toEqual(before);
    expect(shown(gas, BEAN_TAB, 2, 'valuesText')).toContain(ITEM.roast);
    publishMenu(ctxOf(V), CLOCK);
    expect(gas.alerts).toEqual([]);
    const catalog = JSON.parse(publishedMenuJson(gas)) as Catalog;
    expect(catalog.products[0]!.values['焙煎の度合い']).toBe(4);
    expect(catalog.products[0]!.values['焙煎度']).toBeUndefined();
  });
});

describe('項目名を、項目のない選択肢タブの列と同じ名前に変える', () => {
  const orphan = (s: MenuSheets) => removeRow(s.items, 5);

  it('列のない項目や追加時は既存列を使い回し、列ありの選択式からのリネームは INVALID で止める', () => {
    const gas = setup(orphan);
    const before = gas.tab(OPTION_TAB)!.displayRow(1, 30);
    expect(saveItem(ITEM.organic, { name: '産地' })).toMatchObject({
      ok: true,
      data: { revision: 1, rewrittenTabs: [] },
    });
    expect(shown(gas, ITEM_TAB, 6, 'name')).toBe('産地');
    expect(gas.tab(OPTION_TAB)!.displayRow(1, 30)).toEqual(before);
    expect(optionValues(gas, '産地')).toEqual(['ブラジル']);
    expect(writtenTabs(gas)).toEqual(['項目']);

    const gas2 = setup((s) => {
      orphan(s);
      s.options = s.options.filter((c) => c.item !== '味わい');
    });
    expect(saveItem(ITEM.taste, { name: '産地' })).toMatchObject({
      ok: true,
      data: { rewrittenTabs: ['絞り込み'] },
    });
    expect(optionValues(gas2, '産地')).toEqual(['ブラジル']);

    const gas3 = setup(orphan);
    expect(saveItem(ITEM.taste, { name: '産地' })).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '選択肢' }],
    });
    noChange(gas3);
    expect(optionCol(gas3, '味わい')).toBe(1);

    const gas4 = setup(orphan);
    expect(newItem({ name: '産地', kind: '選択式（単一選択）' })).toMatchObject({
      ok: true,
      data: { rewrittenTabs: [] },
    });
    expect(optionValues(gas4, '産地')).toEqual(['ブラジル']);
  });
});
