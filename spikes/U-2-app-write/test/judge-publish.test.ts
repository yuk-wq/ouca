// #71 U-2 の A6〜A8、A10、B1 の判定のテスト。
import { describe, expect, it } from 'vitest';
import {
  judgeA10,
  judgeA6,
  judgeA7,
  judgeA8,
  judgeB1,
  type A6Input,
  type A7Input,
  type A8Input,
  type SplitObservation,
} from '../src/judge-publish';
import { expectedLook, type TabLook } from '../src/judge-setup';

const at = (row: number, column: number, note: string) => ({ tab: '豆', row, column, note });
const own = at(2, 11, 'U-2 の確認のメモ');

describe('シナリオ: 初期設定から注文の記録までが GAS の上で通る（A6、A10、B1）', () => {
  const a6: A6Input = {
    dataCells: ['{"a":1}', 'v1', '2026-11-21T00:00:00+09:00', '{}'],
    firstPublished: true,
    historyBefore: 0,
    historyAfterFirst: 1,
    dataBeforeSecond: 'x',
    dataAfterSecond: 'x',
    historyAfterSecond: 1,
    secondNotes: [own, at(3, 13, 'OUCA: 焙煎度が空です')],
    errorCell: { tab: '豆', row: 3, column: 13 },
    ownNote: own,
    thirdPublished: true,
    thirdNotes: [own],
  };
  it('A6 公開、誤りのメモ、メモが消えるまでが仕様どおりなら OK', () => {
    expect(judgeA6(a6).verdict).toBe('OK');
  });
  it.each<[string, Partial<A6Input>]>([
    ['1回目が公開されない', { firstPublished: false }],
    ['D1 が空', { dataCells: ['{}', 'v1', 't', ''] }],
    ['履歴が入らない', { historyAfterFirst: 0 }],
    ['2回目で公開データが変わる', { dataAfterSecond: 'y' }],
    ['2回目で履歴が増える', { historyAfterSecond: 2 }],
    ['誤りのメモが付かない', { secondNotes: [own] }],
    ['別のセルに誤りのメモ', { secondNotes: [own, at(4, 13, 'OUCA: x')] }],
    ['自分のメモが消えた', { thirdNotes: [] }],
    ['誤りのメモが残る', { thirdNotes: [own, at(3, 13, 'OUCA: x')] }],
    ['3回目が公開されない', { thirdPublished: false }],
  ])('A6 %s と NG', (_label, patch) => {
    expect(judgeA6({ ...a6, ...patch }).verdict).toBe('NG');
  });
  it('A6 履歴が50行のときは、1回目の後も50行でよい', () => {
    expect(
      judgeA6({ ...a6, historyBefore: 50, historyAfterFirst: 50, historyAfterSecond: 50 }).verdict,
    ).toBe('OK');
  });

  it('A10 3回とも公開できれば OK。CHANGED の回数を残す', () => {
    const j = judgeA10(['published', 'published', 'published']);
    expect(j.verdict).toBe('OK');
    expect(j.actual).toContain('CHANGED 0回');
  });
  it('A10 CHANGED や誤りがあれば NG で、回数を残す', () => {
    const j = judgeA10(['published', 'CHANGED', 'CHANGED']);
    expect(j.verdict).toBe('NG');
    expect(j.actual).toContain('CHANGED 2回');
    expect(judgeA10(['published', 'published', 'invalid']).verdict).toBe('NG');
    expect(judgeA10(['published', 'published']).verdict).toBe('NG');
  });

  const b1 = { value: 1200 as unknown, display: '1,200', publishedPrice: 1200, adminPrice: 1200 };
  it('B1 値が数の 1200、表示が 1,200、公開と管理画面の価格が 1200 なら OK', () => {
    expect(judgeB1(b1).verdict).toBe('OK');
  });
  it.each([
    ['値が文字', { value: '1,200' }],
    ['表示が 1200', { display: '1200' }],
    ['公開した価格が違う', { publishedPrice: 500 }],
    ['管理画面の価格がない', { adminPrice: null as unknown as number }],
  ])('B1 %s と NG', (_label, patch) => {
    expect(judgeB1({ ...b1, ...patch }).verdict).toBe('NG');
  });
});

describe('シナリオ: 足したアイコンを含むメニューが、公開データのセルとキャッシュで元どおりに読み戻せる（A7）', () => {
  const menu = (version: string) =>
    JSON.stringify({
      version,
      products: [{ id: 'b1', description: '=====' }],
      addedIcons: { 追加_x: 'data:x' },
    });
  const observed = (patch: Partial<SplitObservation> = {}): SplitObservation => {
    const json = menu('v1');
    const cells = [json.slice(0, 20), json.slice(20)];
    return {
      cells,
      formulas: ['', ''],
      historyCells: cells,
      historyFormulas: ['', ''],
      version: 'v1',
      descriptions: { b1: '=====' },
      icons: { 追加_x: 'data:x' },
      ...patch,
    };
  };
  const ok: A7Input = {
    first: observed(),
    second: observed(),
    cache: { firstOk: true, secondOk: true, parts: 4, same: true, icons: 5, expectedIcons: 5 },
  };
  it('分かれたセルが文字のままで、つなぐと同じ JSON で、キャッシュが分かれていれば OK。2つ目以降の先頭の文字を残す', () => {
    const j = judgeA7(ok);
    expect(j.verdict).toBe('OK');
    expect(j.actual).toContain(`先頭 ${menu('v1')[20]}`);
  });
  it.each<[string, Partial<SplitObservation>]>([
    ['セルが分かれていない', { cells: [menu('v1')], historyCells: [menu('v1')] }],
    ['数式になった', { formulas: ['', '=1'] }],
    ['履歴が数式になった', { historyFormulas: ['', '=1'] }],
    ['文字でない', { cells: [menu('v1').slice(0, 20), 5] }],
    ['履歴の内容が違う', { historyCells: ['{}'] }],
    ['JSON でない', { cells: ['{', 'x'], historyCells: ['{', 'x'] }],
    ['バージョンが違う', { version: 'v2' }],
    ['説明が違う', { descriptions: { b1: '++' } }],
    ['アイコンがない', { icons: { 追加_y: 'data:y' } }],
  ])('%s と NG', (_label, patch) => {
    expect(judgeA7({ ...ok, first: observed(patch) }).verdict).toBe('NG');
    expect(judgeA7({ ...ok, second: observed(patch) }).verdict).toBe('NG');
  });
  it.each<[string, Partial<A7Input['cache']>]>([
    ['1回目が失敗', { firstOk: false }],
    ['2回目が失敗', { secondOk: false }],
    ['キャッシュに置かれない', { parts: null }],
    ['キャッシュが1つ', { parts: 1 }],
    ['内容が違う', { same: false }],
    ['アイコンが足りない', { icons: 4 }],
  ])('キャッシュで%sと NG', (_label, patch) => {
    expect(judgeA7({ ...ok, cache: { ...ok.cache, ...patch } }).verdict).toBe('NG');
  });
});

describe('シナリオ: 初期設定から注文の記録までが GAS の上で通る（A8）', () => {
  const created = (name: '_公開の履歴' | '_記録'): TabLook => ({
    name,
    exists: true,
    hidden: true,
    color: expectedLook(name).color.toLowerCase(),
    sheetProtections: [true],
    rangeProtections: [],
  });
  const rows = (n: number, keptKey: string, note: string) =>
    Array.from({ length: n }, (_, i) =>
      i === 0 ? { key: keptKey, note } : { key: `other-${i}`, note: '' },
    );
  const ok: A8Input = {
    tabs: [created('_公開の履歴'), created('_記録')],
    log: { rows: rows(200, 'k', '残るメモ'), keptKey: 'k', keptNote: '残るメモ', goneNote: '消' },
    history: {
      rows: rows(50, 'h', '残るメモ'),
      keptKey: 'h',
      keptNote: '残るメモ',
      goneNote: '消',
    },
    second: { published: true, logRows: 200, historyRows: 50 },
    maxRows: { logBefore: 1000, logAfter: 950, historyBefore: 1000, historyAfter: 999 },
  };
  it('作り直し、行の数、メモ、2回目の公開がそろえば OK。getMaxRows の前後を残す', () => {
    const j = judgeA8(ok);
    expect(j.verdict).toBe('OK');
    expect(j.actual).toContain('1000→950');
    expect(j.actual).toContain('1000→999');
  });
  it.each<[string, Partial<A8Input>]>([
    ['タブが作られない', { tabs: [{ ...created('_記録'), exists: false }] }],
    ['タブの色が違う', { tabs: [{ ...created('_記録'), color: null }] }],
    ['_記録 が200行でない', { log: { ...ok.log, rows: rows(250, 'k', '残るメモ') } }],
    ['履歴が50行でない', { history: { ...ok.history, rows: rows(51, 'h', '残るメモ') } }],
    [
      '消えた行のメモが残る',
      { log: { ...ok.log, rows: [...rows(199, 'k', '残るメモ'), { key: 'z', note: '消' }] } },
    ],
    ['残る行のメモがずれる', { history: { ...ok.history, rows: rows(50, 'x', '残るメモ') } }],
    ['2回目が公開できない', { second: { ...ok.second, published: false } }],
    ['2回目の後の行の数が違う', { second: { ...ok.second, logRows: 201 } }],
  ])('%s と NG', (_label, patch) => {
    expect(judgeA8({ ...ok, ...patch }).verdict).toBe('NG');
  });
});
