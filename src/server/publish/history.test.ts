// `_公開の履歴` の1行の作り方（設計書 §2.13）。
import { describe, expect, it } from 'vitest';
import { CELL_LIMITS, historyHeaders } from '../sheets/schema';
import { historyRow } from './history';

const entry = (content: string) => ({
  publishedAt: '2026-12-19T09:30:15+09:00',
  schemaVersion: 1,
  catalogVersion: '20261219-093015-ab12',
  content,
});

describe('シナリオ: 公開のたびに、`_公開の履歴` タブに1回1行が残る（1行の作り方）', () => {
  it('公開日時、形式のバージョン、メニューのバージョン、内容の順に、文字で並べる', () => {
    expect(historyRow(entry('{"a":1}'))).toEqual([
      '2026-12-19T09:30:15+09:00',
      '1',
      '20261219-093015-ab12',
      '{"a":1}',
    ]);
  });
});

describe('シナリオ: 公開の履歴の内容が5万字を超えるときは、右の列に分けて書く（1行の作り方）', () => {
  it('ちょうど5万字なら、内容は1つのセルに入る', () => {
    const row = historyRow(entry('a'.repeat(CELL_LIMITS.maxChars)));
    expect(row).toHaveLength(4);
    expect(row[3]).toHaveLength(CELL_LIMITS.maxChars);
  });

  it('5万1字なら、4万5千字と残りの2つのセルに右へ分け、つなぐと元に戻る', () => {
    const content = 'a'.repeat(CELL_LIMITS.maxChars + 1);
    const row = historyRow(entry(content));
    expect(row).toHaveLength(5);
    expect(row[3]).toHaveLength(CELL_LIMITS.chunkChars);
    expect(row[4]).toHaveLength(CELL_LIMITS.maxChars + 1 - CELL_LIMITS.chunkChars);
    expect(row.slice(3).join('')).toBe(content);
  });

  it('10万字なら、3つのセルに分かれ、見出しの「内容1」〜「内容3」の数と合う', () => {
    const content = 'あ'.repeat(100000);
    const row = historyRow(entry(content));
    expect(row.slice(3).map((c) => c.length)).toEqual([45000, 45000, 10000]);
    expect(historyHeaders(row.length - 3).slice(3)).toEqual(['内容1', '内容2', '内容3']);
  });
});
