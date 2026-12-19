// メニューのバージョンと公開日時の形（前提 2、3）。時刻と乱数は引数で固定する。
import { describe, expect, it } from 'vitest';
import { formatMenuVersion, formatPublishedAt, randomSuffix } from './version';

describe('公開日時は日本時間の YYYY-MM-DDTHH:mm:ss+09:00', () => {
  it('協定世界時の 00:30:15 は、日本時間の 09:30:15', () => {
    expect(formatPublishedAt(new Date('2026-12-19T00:30:15Z'))).toBe('2026-12-19T09:30:15+09:00');
  });

  it('日本時間で日付が変わる境界（協定世界時の 15:00:00）は、翌日の 00:00:00 になり、年も繰り上がる', () => {
    expect(formatPublishedAt(new Date('2026-12-31T15:00:00Z'))).toBe('2027-01-01T00:00:00+09:00');
    expect(formatPublishedAt(new Date('2026-12-31T14:59:59Z'))).toBe('2026-12-31T23:59:59+09:00');
  });

  it('ミリ秒は切り捨てる（秒を繰り上げない）', () => {
    expect(formatPublishedAt(new Date('2026-12-19T00:30:15.999Z'))).toBe(
      '2026-12-19T09:30:15+09:00',
    );
  });

  it('月、日、時、分、秒が1桁のときは0で埋める', () => {
    expect(formatPublishedAt(new Date('2026-02-03T19:05:07Z'))).toBe('2026-02-04T04:05:07+09:00');
  });
});

describe('メニューのバージョンは YYYYMMDD-HHmmss-xxxx（日本時間の公開日時と4字の乱数）', () => {
  it('公開日時と乱数の4字をつなぐ', () => {
    expect(formatMenuVersion(new Date('2026-12-19T00:30:15Z'), 'ab12')).toBe(
      '20261219-093015-ab12',
    );
  });

  it('日付が変わる境界でも、日本時間の日時になる', () => {
    expect(formatMenuVersion(new Date('2026-12-31T15:00:00Z'), 'zzzz')).toBe(
      '20270101-000000-zzzz',
    );
  });

  it('同じ秒に公開しても、乱数が違えばバージョンが違う', () => {
    const now = new Date('2026-12-19T00:30:15Z');
    expect(formatMenuVersion(now, 'aaaa')).not.toBe(formatMenuVersion(now, 'aaab'));
  });
});

describe('乱数の4字は [0-9a-z]', () => {
  const sequence = (values: number[]) => {
    let i = 0;
    return () => values[i++ % values.length] as number;
  };

  it('乱数が 0 なら 0000、1 に近ければ zzzz（端の文字）', () => {
    expect(randomSuffix(() => 0)).toBe('0000');
    expect(randomSuffix(() => 0.999999)).toBe('zzzz');
  });

  it('36等分した区間の文字を、乱数の順に4字並べる（0、9 の次が a、最後が z）', () => {
    const at = (k: number) => (k + 0.5) / 36;
    expect(randomSuffix(sequence([at(0), at(9), at(10), at(35)]))).toBe('09az');
  });

  it('どの乱数でも、4字で、使える文字だけになる', () => {
    for (let i = 0; i < 200; i++) {
      expect(randomSuffix(() => i / 200)).toMatch(/^[0-9a-z]{4}$/);
    }
  });
});
