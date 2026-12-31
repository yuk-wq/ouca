// #273
// D1 の読み方と、受付の値の優先（D1、公開中のメニュー、設定タブ）、受付のキャッシュ、CHANGED に付くメニュー。ダミーデータだけを使う。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CLOSED,
  OPEN,
  editSetting,
  getMenu,
  order,
  reception,
  receptionBook,
  setA1,
  setD1,
  stop,
} from '../../../test/helpers/reception';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const RECEPTION_KEY = 'OUCA_M_RECEPTION';
const catalogCacheClear = () => {
  const cache = CacheService.getScriptCache()!;
  cache.remove(RECEPTION_KEY);
  cache.remove('OUCA_M_CATALOG_HEAD');
};
/** D1 を置き換えて、公開のときに置いたキャッシュを消す */
const stored = (text: string) => {
  setD1(text);
  catalogCacheClear();
};

describe('D1 の読み方', () => {
  it.each([
    ['空', ''],
    ['通知先メールだけの古い内容', '{"notifyEmail":"owner@example.com"}'],
    ['JSON でない', 'こわれた'],
    ['配列', '[false]'],
    ['null', 'null'],
    ['型の違う欄', '{"accepting":"false","closedMessage":1,"notice":null}'],
  ])('%sのときは、公開中のメニューの値を使い、お客さんに D1 の中身を出さない', (_name, text) => {
    receptionBook();
    // 設定タブより、公開中のメニューが先
    editSetting('accepting', false);
    stored(text);
    expect(reception()).toMatchObject({ ...OPEN, published: true });
    expect(getMenu().settings).toMatchObject(OPEN);
    expect(Object.keys(getMenu().settings)).not.toContain('notifyEmail');
    expect(order()).toMatchObject({ ok: true });
  });

  it('欄が一部だけなら、ある欄は D1、ない欄は公開中のメニューの値を使う', () => {
    receptionBook();
    stored('{"accepting":false}');
    expect(reception()).toMatchObject(CLOSED);
    expect(getMenu().settings).toMatchObject(CLOSED);
    expect(order()).toMatchObject({ ok: false, code: 'CLOSED' });
  });

  it('A列が読めず、D1 にない欄は、設定タブの値を使う', () => {
    receptionBook();
    setA1('こわれた');
    setD1('{"accepting":false}');
    editSetting('notice', 'シートのお知らせ');
    expect(reception()).toMatchObject({
      accepting: false,
      closedMessage: OPEN.closedMessage,
      notice: 'シートのお知らせ',
    });
  });

  it('D1 に3つそろっていれば、A列の全体を読まない', () => {
    const gas = receptionBook();
    stop();
    gas.resetRecords();
    expect(reception()).toMatchObject(CLOSED);
    expect(gas.rangeReads.filter((r) => r.numCols === 1 && r.col === 1)).toEqual([]);
  });
});

describe('受付のキャッシュ', () => {
  it('受付のキャッシュだけがないときは、シートから読んで置き直す', () => {
    const gas = receptionBook();
    getMenu();
    setD1(JSON.stringify(CLOSED));
    // キャッシュが両方あれば、シートを読まない
    expect(getMenu().settings.accepting).toBe(true);
    CacheService.getScriptCache()!.remove(RECEPTION_KEY);
    expect(getMenu().settings.accepting).toBe(false);
    gas.resetRecords();
    expect(getMenu().settings.accepting).toBe(false);
    expect(gas.sheetTouches).toEqual([]);
  });

  it('期限はメニューと同じ21,600秒で、D1 から拾った欄だけを置く', () => {
    const gas = receptionBook();
    catalogCacheClear();
    setD1('{"accepting":false,"notifyEmail":"owner@example.com"}');
    gas.resetRecords();
    getMenu();
    expect(gas.cachePuts.find((p) => p.key === RECEPTION_KEY)).toEqual({
      key: RECEPTION_KEY,
      value: '{"accepting":false}',
      seconds: 21600,
    });
  });

  it.each(['こわれた', '[]', 'null'])('キャッシュの値が「%s」なら、シートから読む', (value) => {
    receptionBook();
    getMenu();
    setD1(JSON.stringify(CLOSED));
    CacheService.getScriptCache()!.put(RECEPTION_KEY, value);
    expect(getMenu().settings.accepting).toBe(false);
  });

  it('ロックが取れなければ、キャッシュに置かずに、D1 の値を重ねて返す', () => {
    const gas = receptionBook();
    catalogCacheClear();
    setD1(JSON.stringify(CLOSED));
    gas.config.lockAcquired = false;
    gas.resetRecords();
    expect(getMenu().settings.accepting).toBe(false);
    expect(gas.cachePuts).toEqual([]);
  });
});

describe('注文の CHANGED に付くメニュー', () => {
  it('受付の値は、キャッシュでなく D1 の値', () => {
    receptionBook();
    getMenu();
    setD1(JSON.stringify({ ...OPEN, notice: 'D1 のお知らせ' }));
    const res = order('古いバージョン');
    expect(res).toMatchObject({ ok: false, code: 'CHANGED' });
    expect(res.ok === false && res.code === 'CHANGED' && res.catalog.settings.notice).toBe(
      'D1 のお知らせ',
    );
  });
});
