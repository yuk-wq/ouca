// T4-12（#163）。下書きを表すハッシュの入力と16進の、純粋関数のテスト。ダミーデータだけを使う。
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installGas } from '../../../test/fakes/gas';
import { patch } from '../../../test/helpers/menu-fixtures';
import { META, SETTINGS, catalogOf } from '../../../test/helpers/publish-changes';
import type { Catalog } from '../../shared/types';
import { draftHashInput, toHex } from './publish-changes';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** キーの並びを逆にしたコピー（入れ子の中まで） */
function reverseKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(reverseKeys);
  if (typeof v === 'object' && v !== null) {
    return Object.fromEntries(
      Object.entries(v)
        .reverse()
        .map(([k, x]) => [k, reverseKeys(x)]),
    );
  }
  return v;
}

describe('シナリオ: 確認の後に下書きが変わっていたら、公開せず、確認からやり直させる（下書きの照合）', () => {
  it('入力は { catalog, serverSettings } の JSON。キーを入れ子の中まで昇順に並べ、配列の並びは変えず、空白を入れない', () => {
    const catalog = {
      version: 'v1',
      publishedAt: '2026-12-19T09:30:15+09:00',
      b: 1,
      a: { d: 2, c: [3, { z: 1, y: 2 }] },
    } as unknown as Catalog;
    expect(draftHashInput(catalog, { notifyEmail: 'x@example.com' })).toBe(
      '{"catalog":{"a":{"c":[3,{"y":2,"z":1}],"d":2},"b":1},"serverSettings":{"notifyEmail":"x@example.com"}}',
    );
  });

  it('値が undefined のキーは JSON.stringify と同じく落とす', () => {
    const catalog = { version: 'v', publishedAt: 't', a: 1, b: undefined } as unknown as Catalog;
    expect(draftHashInput(catalog, SETTINGS)).toBe(
      '{"catalog":{"a":1},"serverSettings":{"notifyEmail":"owner-notify@example.com"}}',
    );
  });

  it('キーの並びが違うだけの同じ内容は、同じ入力になる', () => {
    const catalog = catalogOf();
    expect(draftHashInput(reverseKeys(catalog) as Catalog, SETTINGS)).toBe(
      draftHashInput(catalog, SETTINGS),
    );
  });

  it('version と publishedAt だけが違えば、同じ入力になる', () => {
    const a = catalogOf();
    const b = catalogOf(() => {}, {
      version: '20270101-000000-zz99',
      publishedAt: '2027-01-01T00:00:00+09:00',
    });
    expect(a.version).not.toBe(b.version);
    expect(draftHashInput(a, SETTINGS)).toBe(draftHashInput(b, SETTINGS));
    expect(draftHashInput(a, SETTINGS)).not.toContain(META.version);
  });

  it('豆の並びだけが違えば、入力が違う（配列の並びは変えない）', () => {
    const catalog = catalogOf();
    const reordered = { ...catalog, products: [...catalog.products].reverse() };
    expect(draftHashInput(reordered, SETTINGS)).not.toBe(draftHashInput(catalog, SETTINGS));
  });

  it('説明が違う、通知先メールが違うと、入力が違う', () => {
    const catalog = catalogOf();
    const edited = catalogOf((s) => patch(s.products, 2, { description: '説明を変えた' }));
    expect(draftHashInput(edited, SETTINGS)).not.toBe(draftHashInput(catalog, SETTINGS));
    expect(draftHashInput(catalog, { notifyEmail: 'other@example.com' })).not.toBe(
      draftHashInput(catalog, SETTINGS),
    );
  });
});

describe('確認の後に下書きが変わっていたら、公開せず、確認からやり直させる（16進への変換）', () => {
  it.each([
    [[0], '00'],
    [[1, 15, 16], '010f10'],
    [[127], '7f'],
    [[-128], '80'],
    [[128], '80'],
    [[-1], 'ff'],
    [[255], 'ff'],
    [[1, -2, 3], '01fe03'],
  ] as const)('%j は小文字の16進 %s になる（-128〜127 でも 0〜255 でも同じ）', (bytes, hex) => {
    expect(toHex(bytes)).toBe(hex);
  });

  it('テストダブルの computeDigest の結果（符号つき）と、0〜255 にそろえた結果が、同じ64字の16進になり、Node の SHA-256 と一致する', () => {
    installGas();
    const text = draftHashInput(catalogOf(), SETTINGS);
    const signed = Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      text,
      Utilities.Charset.UTF_8,
    );
    const unsigned = signed.map((b) => (b < 0 ? b + 256 : b));
    const expected = createHash('sha256').update(text, 'utf8').digest('hex');
    expect(toHex(signed)).toBe(expected);
    expect(toHex(unsigned)).toBe(expected);
    expect(expected).toMatch(/^[0-9a-f]{64}$/);
    expect(signed.some((b) => b < 0)).toBe(true);
  });
});
