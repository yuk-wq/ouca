// push:test の補助の純粋関数（docs/to-be/spec/loader.md §2）。D22。
import { describe, expect, it } from 'vitest';
// @ts-expect-error .mjs には型がない
import { makeTestClaspConfig, padHtml, parsePadIndexKb } from '../scripts/test-push-plan.mjs';

describe('D22 parsePadIndexKb', () => {
  it('D22 --pad-index-kb がなければ null', () => {
    expect(parsePadIndexKb([])).toBeNull();
    expect(parsePadIndexKb(['--other=1'])).toBeNull();
  });

  it('D22 --pad-index-kb=1000 は 1000', () => {
    expect(parsePadIndexKb(['--pad-index-kb=1000'])).toBe(1000);
    expect(parsePadIndexKb(['--x', '--pad-index-kb=3'])).toBe(3);
  });

  for (const bad of ['0', '-1', 'abc', '1.5', '', '1e3', ' 5']) {
    it(`D22 --pad-index-kb=${JSON.stringify(bad)} は理由を含む例外`, () => {
      expect(() => parsePadIndexKb([`--pad-index-kb=${bad}`])).toThrow(/pad-index-kb/);
    });
  }
});

describe('D22 padHtml', () => {
  const html = '<!doctype html><p>x</p>';

  it('D22 足した後の字数が、ちょうど kb * 1024 字増える', () => {
    for (const kb of [1, 2, 10]) {
      expect(padHtml(html, kb).length - html.length).toBe(kb * 1024);
    }
  });

  it('D22 元の HTML が先頭に残り、足した部分は HTML のコメント（ASCII）', () => {
    const out = padHtml(html, 1) as string;
    expect(out.startsWith(html)).toBe(true);
    const added = out.slice(html.length);
    expect(added.startsWith('<!--')).toBe(true);
    expect(added.endsWith('-->')).toBe(true);
    expect(added).toMatch(/^[\x20-\x7e]+$/);
    expect(added.slice(4, -3)).not.toContain('--');
  });
});

describe('D22 makeTestClaspConfig', () => {
  it('D22 scriptId を持ち、rootDir は dist/gas', () => {
    expect(makeTestClaspConfig('abc123')).toEqual({ scriptId: 'abc123', rootDir: 'dist/gas' });
  });
});
