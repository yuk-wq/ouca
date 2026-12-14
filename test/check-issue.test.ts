import { describe, expect, it } from 'vitest';
// @ts-expect-error .mjs には型がない
import { parseIssueArgs } from '../scripts/check-docs.mjs';

describe('Issue の番号の読み取り', () => {
  it('数の引数を番号として順に返す', () => {
    expect(parseIssueArgs(['112', '113'])).toEqual({
      numbers: [112, 113],
      comments: false,
      error: null,
    });
  });
  it('引数がなければ番号は空（標準入力を読む）', () => {
    expect(parseIssueArgs([])).toEqual({ numbers: [], comments: false, error: null });
  });
  it('数でない引数は誤りで、その引数が出る', () => {
    for (const bad of ['abc', '#12', '1a', '0', '-3', '1.5', '']) {
      const r = parseIssueArgs(['5', bad]);
      expect(r.error, bad).toContain(bad === '' ? '空' : bad);
    }
  });
  it('同じ番号は 1 回にする', () => {
    expect(parseIssueArgs(['7', '7']).numbers).toEqual([7]);
  });
});
