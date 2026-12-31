// #273
// 公開が受付の値をどこから取るか（管理画面の公開は今の値、メニュー OUCA の「メニューを公開」は設定タブの値）。ダミーデータだけを使う。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setSetting } from '../../../test/helpers/menu-fixtures';
import { HISTORY, PUBLISHED_DATA } from '../../../test/helpers/publish-book';
import { catalogOf } from '../../../test/helpers/publish-ops';
import {
  CLOSED,
  OPEN,
  adminPublish,
  beforeCommit,
  call,
  d1,
  dataOf,
  editSetting,
  getMenu,
  menuPublish,
  order,
  reception,
  receptionBook,
  setA1,
  setD1,
  settingCell,
  stop,
} from '../../../test/helpers/reception';
import type { Gas } from '../../../test/fakes/gas';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const historyContent = (gas: Gas): unknown => {
  const tab = gas.tab(HISTORY)!;
  return JSON.parse(tab.display(tab.lastRow(), 4));
};

/** 公開の後の、注文、取得するメニュー、A列、D1、公開の履歴がどれも停止か */
function expectStopped(gas: Gas): void {
  expect(order()).toMatchObject({ ok: false, code: 'CLOSED' });
  expect(getMenu().settings.accepting).toBe(false);
  expect(catalogOf(gas).settings.accepting).toBe(false);
  expect(JSON.parse(d1(gas))).toMatchObject({ accepting: false });
  expect(historyContent(gas)).toMatchObject({ settings: { accepting: false } });
}

describe('シナリオ: 公開の準備中に停止しても、停止のまま公開される', () => {
  it.each([
    ['管理画面の公開', () => expect(adminPublish()).toMatchObject({ ok: true })],
    ['メニュー OUCA の公開', () => menuPublish()],
  ])('%sは、準備の後の停止を取り消さない', (_name, publish) => {
    const gas = receptionBook();
    const version = getMenu().version;
    beforeCommit(() => expect(stop().ok).toBe(true));
    publish();
    expect(gas.alerts).toEqual([]);
    expect(getMenu().version).not.toBe(version);
    expectStopped(gas);
  });
});

describe('シナリオ: 停止中にメニューを公開しても、停止のままになる', () => {
  it('管理画面からの公開の後も停止のままで、文も引き継ぐ', () => {
    const gas = receptionBook();
    stop();
    expect(adminPublish()).toMatchObject({ ok: true });
    expectStopped(gas);
    expect(catalogOf(gas).settings).toMatchObject(CLOSED);
  });

  it('D1 が空（公開中のメニューだけに停止がある）でも、停止を引き継ぐ', () => {
    const gas = receptionBook({ edit: (s) => setSetting(s, '受付中', false) });
    setD1('');
    editSetting('accepting', true);
    expect(adminPublish()).toMatchObject({ ok: true });
    expectStopped(gas);
  });
});

describe('シナリオ: 管理画面からの公開は、設定タブを直接直した受付の値を反映しない', () => {
  it('公開中は停止で、設定タブをオンにしても、公開の後は停止のまま', () => {
    const gas = receptionBook();
    stop();
    editSetting('accepting', true);
    editSetting('notice', 'シートで直したお知らせ');
    expect(adminPublish()).toMatchObject({ ok: true });
    expectStopped(gas);
    expect(catalogOf(gas).settings.notice).toBe('');
  });
});

describe('シナリオ: メニュー OUCA の「メニューを公開」は、設定タブの受付の値を反映する', () => {
  it('設定タブをオフにして公開すると停止になり、トーストに「受付は停止中です」が出る', () => {
    const gas = receptionBook();
    getMenu();
    editSetting('accepting', false);
    menuPublish();
    expect(gas.toasts).toEqual(['8種類を公開しました。受付は停止中です。']);
    expectStopped(gas);
  });

  it('準備の後に設定タブをオフにしても、書いた値でトーストを出し分ける', () => {
    const gas = receptionBook();
    beforeCommit(() => editSetting('accepting', false));
    menuPublish();
    expect(gas.toasts).toEqual(['8種類を公開しました。受付は停止中です。']);
    expectStopped(gas);
  });
});

describe('シナリオ: 管理画面で停止した後にメニュー OUCA で公開しても、停止のままになる', () => {
  it('設定タブの受付中もオフになっていて、公開の後も停止のまま', () => {
    const gas = receptionBook();
    stop();
    expect(settingCell(gas, 'accepting')).toBe('FALSE');
    menuPublish();
    expectStopped(gas);
    expect(gas.toasts).toEqual(['8種類を公開しました。受付は停止中です。']);
  });
});

describe('D1 と A列が壊れているときの公開', () => {
  it.each([
    ['メニュー OUCA の公開', () => menuPublish()],
    // previewPublish は A列を読むので、下書きの照合の値は壊す前に取る
    ['管理画面の公開', 'admin'],
  ])('%sは例外で止まらず、設定タブの値で書き直す', (_name, publish) => {
    const gas = receptionBook();
    const { draftHash } = dataOf<{ draftHash: string }>('previewPublish');
    setA1('{こわれた');
    setD1('こわれた');
    if (typeof publish === 'function') publish();
    else expect(call('publish', { draftHash })).toMatchObject({ ok: true });
    expect(catalogOf(gas).settings).toMatchObject(OPEN);
    expect(JSON.parse(d1(gas))).toEqual(OPEN);
  });
});

describe('公開で置くキャッシュ', () => {
  it('公開の途中で例外になれば、メニューの見出しと受付のキャッシュを消す', () => {
    const gas = receptionBook();
    gas.config.throwOnTab = PUBLISHED_DATA;
    expect(() => menuPublish()).toThrow();
    expect(gas.events).toContain('cache:remove:OUCA_M_CATALOG_HEAD');
    expect(gas.events).toContain('cache:remove:OUCA_M_RECEPTION');
  });

  it('成功すると、受付のキャッシュを書いた値に置き直す', () => {
    const gas = receptionBook();
    getMenu();
    editSetting('notice', '新しいお知らせ');
    menuPublish();
    expect(reception().notice).toBe('新しいお知らせ');
    gas.resetRecords();
    expect(getMenu().settings.notice).toBe('新しいお知らせ');
    expect(gas.sheetTouches).toEqual([]);
  });
});

describe('受付の文が長すぎるときのメニュー OUCA の公開', () => {
  const sized = (length: number) =>
    'あ'.repeat(length - JSON.stringify({ accepting: true, closedMessage: '', notice: '' }).length);

  it('D1 の JSON が5万字ちょうどなら公開できる', () => {
    const gas = receptionBook();
    editSetting('closedMessage', sized(50000));
    menuPublish();
    expect(gas.alerts).toEqual([]);
    expect(d1(gas)).toHaveLength(50000);
  });

  it('5万1字なら誤りにして、何も書かない', () => {
    const gas = receptionBook();
    const before = d1(gas);
    editSetting('closedMessage', sized(50001));
    menuPublish();
    expect(gas.alerts[0]).toContain(
      '設定 3行目『受付停止の文言』と4行目『お知らせ』の文が長すぎます。短くしてください',
    );
    expect(d1(gas)).toBe(before);
    expect(gas.toasts).toEqual([]);
  });
});
