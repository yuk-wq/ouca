// DESIGN.md §3 の判定のテスト。ログの行から、L1〜L3 ごとに「待った」「待たなかった」「未確定」を決める。
import { describe, expect, it } from 'vitest';
import { LOG_HEADER, judgeLockPairs, logRowOf, parseLogRows, type LockLogRow } from '../src/judge';

const held = (from: 'menu' | 'web', acquiredAt: number, releasedAt: number): LockLogRow[] => [
  { at: acquiredAt, from, action: 'acquired', result: null, ms: null },
  { at: releasedAt, from, action: 'released', result: null, ms: null },
];
const tried = (from: 'menu' | 'web', at: number, result: boolean, ms: number): LockLogRow => ({
  at,
  from,
  action: 'try',
  result,
  ms,
});

describe('待った: 取りに行く側の行が、持つ側の取ったと外すの間にあり、結果が偽で、9,000 ミリ秒以上', () => {
  it('L1（メニューとメニュー）', () => {
    const rows = [...held('menu', 0, 60000), tried('menu', 10000, false, 10000)];
    expect(judgeLockPairs(rows).L1).toBe('waited');
  });

  it('L2（持つ側がメニュー、取りに行く側が Web アプリ）', () => {
    const rows = [...held('menu', 0, 60000), tried('web', 5000, false, 10000)];
    expect(judgeLockPairs(rows).L2).toBe('waited');
  });

  it('L3（持つ側が Web アプリ、取りに行く側がメニュー）', () => {
    const rows = [...held('web', 0, 60000), tried('menu', 5000, false, 10000)];
    expect(judgeLockPairs(rows).L3).toBe('waited');
  });

  it('ちょうど 9,000 ミリ秒は待った。8,999 ミリ秒は待ったとしない', () => {
    expect(judgeLockPairs([...held('menu', 0, 60000), tried('menu', 1000, false, 9000)]).L1).toBe(
      'waited',
    );
    expect(judgeLockPairs([...held('menu', 0, 60000), tried('menu', 1000, false, 8999)]).L1).toBe(
      'undetermined',
    );
  });
});

describe('待たなかった: 取りに行く側の行が、持つ側の取ったと外すの間に始まり、結果が真で、持つ側が外す前に終わっている', () => {
  it('待たずに取れたら、ミリ秒が長くても待たなかった', () => {
    const rows = [...held('menu', 0, 60000), tried('web', 5000, true, 120)];
    expect(judgeLockPairs(rows).L2).toBe('not-waited');
    expect(judgeLockPairs([...held('menu', 0, 60000), tried('web', 5000, true, 20000)]).L2).toBe(
      'not-waited',
    );
  });

  it('待った行と待たなかった行の両方があれば、待たなかった', () => {
    const rows = [
      ...held('menu', 0, 60000),
      tried('menu', 5000, false, 10000),
      tried('menu', 20000, true, 5),
    ];
    expect(judgeLockPairs(rows).L1).toBe('not-waited');
  });
});

describe('待たなかったの境界: 取れた時刻（始めた時刻 + ミリ秒）が、持つ側が外した時刻より前のときだけ', () => {
  it('外した時刻の1ミリ秒前に取れたら、待たなかった。外した時刻ちょうどは未確定', () => {
    expect(judgeLockPairs([...held('menu', 0, 60000), tried('menu', 50000, true, 9999)]).L1).toBe(
      'not-waited',
    );
    expect(judgeLockPairs([...held('menu', 0, 60000), tried('menu', 50000, true, 10000)]).L1).toBe(
      'undetermined',
    );
  });

  it('持つ側が持っている間に始めて、外した後に取れた行は、待ったとも待たなかったともしない（未確定）', () => {
    expect(judgeLockPairs([...held('menu', 0, 60000), tried('web', 55000, true, 8000)]).L2).toBe(
      'undetermined',
    );
  });
});

describe('未確定: 上のどちらでもない', () => {
  it('持つ側が外した後に押したときは、未確定', () => {
    const rows = [...held('menu', 0, 60000), tried('menu', 61000, true, 5)];
    expect(judgeLockPairs(rows).L1).toBe('undetermined');
  });

  it('持つ側が取る前に押したときは、未確定', () => {
    const rows = [...held('menu', 10000, 70000), tried('menu', 5000, true, 5)];
    expect(judgeLockPairs(rows).L1).toBe('undetermined');
  });

  it('行がない組は未確定。取りに行く側の行がなくても、持つ側の行だけなら未確定', () => {
    expect(judgeLockPairs([])).toEqual({
      L1: 'undetermined',
      L2: 'undetermined',
      L3: 'undetermined',
    });
    expect(judgeLockPairs(held('menu', 0, 60000)).L1).toBe('undetermined');
  });
});

describe('組の見分け: どこから動かしたかで、L1、L2、L3 に分ける', () => {
  it('3つの組の行が混ざっていても、組ごとに判定する', () => {
    const rows = [
      ...held('menu', 0, 60000),
      tried('menu', 10000, false, 10000),
      tried('web', 20000, true, 5),
      ...held('web', 100000, 160000),
      tried('menu', 110000, false, 10000),
    ];
    expect(judgeLockPairs(rows)).toEqual({ L1: 'waited', L2: 'not-waited', L3: 'waited' });
  });

  it('持つ側がメニューで、取りに行く側もメニューの行は、L2 にも L3 にも入らない', () => {
    const rows = [...held('menu', 0, 60000), tried('menu', 5000, false, 10000)];
    const result = judgeLockPairs(rows);
    expect(result.L2).toBe('undetermined');
    expect(result.L3).toBe('undetermined');
  });
});

describe('ログの行（シートの1行）と LockLogRow の相互の変換', () => {
  const row: LockLogRow = {
    at: 1766200000000,
    from: 'web',
    action: 'try',
    result: false,
    ms: 10002,
  };

  it('書いた行を読み直すと、元の行に戻る（取れた、取れない、持つ側の行）', () => {
    const rows: LockLogRow[] = [
      row,
      { ...row, result: true, ms: 7 },
      { at: 5, from: 'menu', action: 'acquired', result: null, ms: null },
      { at: 9, from: 'menu', action: 'released', result: null, ms: null },
    ];
    expect(parseLogRows(rows.map((r) => logRowOf(r)))).toEqual(rows);
  });

  it('1行目の見出しと、形の違う行（時刻が数でない、どこから動かしたかが違う、処理が違う）は読み飛ばす', () => {
    const good = logRowOf(row);
    const parsed = parseLogRows([
      [...LOG_HEADER],
      good,
      ['x', '', 'menu', 'try', 'got', 1],
      [1, '', 'cli', 'try', 'got', 1],
      [1, '', 'menu', 'sleep', 'got', 1],
    ]);
    expect(parsed).toEqual([row]);
  });

  it('try の行の結果が got、timeout のどちらでもない、ミリ秒が数でないときは読み飛ばす', () => {
    expect(parseLogRows([[1, '', 'menu', 'try', 'maybe', 1]])).toEqual([]);
    expect(parseLogRows([[1, '', 'menu', 'try', 'got', 'x']])).toEqual([]);
  });

  it('持つ側が失敗した行（holdFailed）は、判定に使わない', () => {
    const failed = [1, '', 'menu', 'holdFailed', '', ''];
    expect(judgeLockPairs(parseLogRows([failed]))).toEqual({
      L1: 'undetermined',
      L2: 'undetermined',
      L3: 'undetermined',
    });
  });

  it('メールアドレスや例外の文を入れる欄がない。行は時刻、時刻の文字、どこから、処理、結果、ミリ秒の6つだけ', () => {
    expect(LOG_HEADER).toHaveLength(6);
    expect(logRowOf(row)).toHaveLength(6);
  });
});
