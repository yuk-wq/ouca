// #64
import { expect, it } from 'vitest';
import { barPercent } from './analytics';

it('棒の長さは最大の値に対する割合にし、すべて0なら0にする', () => {
  expect(barPercent(3, [3, 12])).toBe(25);
  expect(barPercent(0, [0, 0])).toBe(0);
});
