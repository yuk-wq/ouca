// #63
import { describe, expect, it } from 'vitest';
import type { ItemRow, OrderChoiceRow } from '../../../shared/types';
import { choiceGroups, itemUnits, move, rearrange } from './ordering';

const item = (name: string, group = ''): ItemRow => ({
  id: name,
  name,
  kind: '段階評価',
  levels: 5,
  endLow: '弱',
  endHigh: '強',
  display: '豆アイコン',
  group,
  onCard: false,
  onDetail: true,
  revision: 1,
});
const choice = (id: string, name: string, enabled = true): OrderChoiceRow => ({
  id,
  name,
  value: id,
  fee: null,
  enabled,
  revision: 1,
});

describe('並び順', () => {
  it('端より先へは動かさない', () => {
    expect(move(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(move(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
    expect(move(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
  });

  it('並べ替えの対象でない行は、元の位置に残す', () => {
    const all = ['a', 'X', 'b', 'c'];
    expect(rearrange(all, (v) => v !== 'X', ['c', 'a', 'b'])).toEqual(['c', 'X', 'a', 'b']);
  });

  it('同じグループの項目は、最初の項目の位置に1つのまとまりで出す', () => {
    const units = itemUnits([item('甘味', 'B'), item('焙煎度'), item('酸味', 'B')]);
    expect(units.map((u) => [u.name, u.items.map((i) => i.name)])).toEqual([
      ['B', ['甘味', '酸味']],
      ['焙煎度', ['焙煎度']],
    ]);
  });

  it('注文時の選択肢は名前でまとめ、候補が1つでも有効なら有効とする', () => {
    const groups = choiceGroups([
      choice('1', '挽き方', false),
      choice('2', '袋', false),
      choice('3', '挽き方'),
    ]);
    expect(groups.map((g) => [g.name, g.rows.map((r) => r.id), g.enabled])).toEqual([
      ['挽き方', ['1', '3'], true],
      ['袋', ['2'], false],
    ]);
  });
});
