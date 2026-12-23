// #34 UUID の作成のテスト
import { describe, expect, it, vi } from 'vitest';
import { createUuid } from './uuid';

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const fill = (byte: number) =>
  vi.spyOn(crypto, 'getRandomValues').mockImplementation((a) => {
    (a as Uint8Array).fill(byte);
    return a;
  });

describe('createUuid', () => {
  it.each([
    [0x00, '00000000-0000-4000-8000-000000000000'],
    [0xff, 'ffffffff-ffff-4fff-bfff-ffffffffffff'],
  ])('乱数がすべて %i でも version 4 の形になる', (byte, expected) => {
    const spy = fill(byte);
    expect(createUuid()).toBe(expected);
    spy.mockRestore();
  });

  it('呼ぶたびに違う UUID を作る', () => {
    const a = createUuid();
    expect(a).toMatch(V4);
    expect(createUuid()).not.toBe(a);
  });
});
