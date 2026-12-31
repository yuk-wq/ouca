// #273
// saveReception と getReception の引数、設定タブの行、ロック、書き込みの途中の例外、公開前の扱い。ダミーデータだけを使う。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { patch, removeRow } from '../../../test/helpers/menu-fixtures';
import { PUBLISHED_DATA } from '../../../test/helpers/publish-book';
import {
  CLOSED,
  OPEN,
  call,
  d1,
  getMenu,
  menuPublish,
  order,
  reception,
  receptionBook,
  rowOfSetting,
  settingCell,
  stop,
} from '../../../test/helpers/reception';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const REVISIONS = { accepting: 0, closedMessage: 0, notice: 0 };
const send = (values: unknown = CLOSED, revisions: unknown = REVISIONS) =>
  call('saveReception', { values, revisions });

describe('saveReception の引数', () => {
  it.each([
    ['引数がない', null],
    ['values がない', { revisions: REVISIONS }],
    ['revisions がない', { values: CLOSED }],
    ['受付中が文字', { values: { ...CLOSED, accepting: 'false' }, revisions: REVISIONS }],
    ['文が null', { values: { ...CLOSED, notice: null }, revisions: REVISIONS }],
    ['文の欄がない', { values: { accepting: false, notice: '' }, revisions: REVISIONS }],
    ['更新番号が負', { values: CLOSED, revisions: { ...REVISIONS, notice: -1 } }],
    ['更新番号が小数', { values: CLOSED, revisions: { ...REVISIONS, accepting: 0.5 } }],
    ['更新番号の欄がない', { values: CLOSED, revisions: { accepting: 0, notice: 0 } }],
  ])('%s と BAD_REQUEST で、何も書かない', (_name, args) => {
    const gas = receptionBook();
    expect(call('saveReception', args)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });
});

describe('saveReception の保存先の行とロック', () => {
  it('設定タブの行が0行なら INVALID で、places は空', () => {
    const gas = receptionBook({ publish: false, edit: (s) => removeRow(s.settings, 4) });
    const res = send();
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    expect(res.ok === false && res.code === 'INVALID' && res.errors[0]).toMatchObject({
      places: [],
      setting: 'notice',
      target: '注文アプリ上部に出す案内',
    });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('設定タブの行が2行なら INVALID で、重なる行をすべて返す', () => {
    const gas = receptionBook({
      publish: false,
      edit: (s) => {
        s.settings.rows.push({ name: '受付中', value: true, revision: 0 });
        s.settings.rowNumbers.push(30);
      },
    });
    const res = send();
    expect(res.ok === false && res.code === 'INVALID' && res.errors[0]?.places).toEqual([
      { row: 2, rowId: null },
      { row: 30, rowId: null },
    ]);
    expect(gas.sheetWrites).toEqual([]);
  });

  it('ロックが取れなければ BUSY で、何も書かない', () => {
    const gas = receptionBook();
    gas.config.lockAcquired = false;
    expect(send()).toMatchObject({ ok: false, code: 'BUSY' });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('検証する12のタブのうち、設定タブだけを読み、公開中のメニューは書き直さない', () => {
    const gas = receptionBook();
    expect(send().ok).toBe(true);
    const read = new Set(
      gas.events.filter((e) => e.startsWith('read:')).map((e) => e.slice('read:'.length)),
    );
    expect([...read].filter((t) => t !== '設定' && t !== PUBLISHED_DATA)).toEqual([]);
    const written = gas.events.filter((e) => e.startsWith(`sheet:${PUBLISHED_DATA}:`));
    expect(written.length).toBeGreaterThan(0);
    for (const e of written) expect(e.endsWith(':D1')).toBe(true);
    expect(gas.propertyWrites).toEqual([]);
    expect(gas.events.filter((e) => e.includes('OUCA_M_CATALOG'))).toEqual([]);
  });

  it('ロックの中で、設定タブ、D1、flush の順に書き、受付のキャッシュを置いてからロックを外す', () => {
    const gas = receptionBook();
    send();
    const at = (prefix: string) => gas.events.findIndex((e) => e.startsWith(prefix));
    const order = [
      at('lock:tryLock'),
      at('sheet:設定:'),
      at(`sheet:${PUBLISHED_DATA}:`),
      at('flush'),
      at('cache:put:OUCA_M_RECEPTION'),
      at('lock:releaseLock'),
    ];
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('D1 の書き込みで例外になれば、受付のキャッシュを消して例外を伝え、公開中の値は変わらない', () => {
    const gas = receptionBook();
    getMenu();
    gas.config.throwOnTab = PUBLISHED_DATA;
    gas.resetRecords();
    expect(() => send()).toThrow();
    expect(gas.events).toContain('cache:remove:OUCA_M_RECEPTION');
    expect(gas.events).toContain('flush');
    expect(gas.events.at(-1)).toBe('lock:releaseLock');
    expect(settingCell(gas, 'accepting')).toBe('FALSE');
    gas.config.throwOnTab = null;
    // 画面は読み直した更新番号で、もう一度停止できる
    expect(reception()).toMatchObject({ ...OPEN, revisions: { accepting: 1 } });
    expect(order()).toMatchObject({ ok: true });
    expect(stop().ok).toBe(true);
    expect(order()).toMatchObject({ ok: false, code: 'CLOSED' });
  });
});

describe('getReception の更新番号', () => {
  it('設定タブの3行の更新番号を、行を取り違えずに返す', () => {
    receptionBook({
      publish: false,
      edit: (s) => {
        patch(s.settings, rowOfSetting('accepting'), { revision: 3 });
        patch(s.settings, rowOfSetting('closedMessage'), { revision: 5 });
        patch(s.settings, rowOfSetting('notice'), { revision: 7 });
      },
    });
    expect(reception().revisions).toEqual({ accepting: 3, closedMessage: 5, notice: 7 });
  });
});

describe('公開の前の受付', () => {
  it('getReception は設定タブの値を published: false で返し、D1 の値は見ない', () => {
    const gas = receptionBook({ publish: false });
    expect(reception()).toEqual({ ...OPEN, published: false, revisions: REVISIONS });
    expect(stop().ok).toBe(true);
    expect(JSON.parse(d1(gas))).toEqual(CLOSED);
    expect(reception()).toMatchObject({ ...CLOSED, published: false });
    expect(getMenu()).toBeNull();
    expect(order('x')).toMatchObject({ ok: false, code: 'CLOSED' });
  });

  it('書式のない D1 も、書式を文字（@）にしてから書く', () => {
    const gas = receptionBook({ publish: false });
    const format = () => gas.tab(PUBLISHED_DATA)!.numberFormat(1, 4);
    expect(format()).toBe('');
    expect(stop().ok).toBe(true);
    expect(format()).toBe('@');
  });

  it('初めての公開は設定タブの値を使う', () => {
    const gas = receptionBook({ publish: false });
    stop();
    SpreadsheetApp.getActive()!.getSheetByName('設定')!.getRange(2, 2).setValue(true);
    menuPublish();
    expect(JSON.parse(d1(gas))).toMatchObject({ accepting: true });
    expect(order()).toMatchObject({ ok: true });
  });
});
