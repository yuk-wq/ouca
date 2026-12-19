// 豆の表の初期データ（設計書 §8。現行のメニュー）。データは src/server/sheets/ の下に TypeScript で持ち、
// 現行のサイトの出力（_work/raw/getMenuData_2026-11-21.json。読むだけ）と一致することをここで確かめる。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { INITIAL_BEANS } from './initial-beans';
import { INITIAL_ROWS } from './schema';

type Raw = {
  order: number;
  cat: string;
  emoji: string;
  name: string;
  isNew: boolean;
  tags: string;
  roast: number;
  sweet: number;
  acid: number;
  body: number;
  aroma: number;
  desc: string;
};
const raw = (
  JSON.parse(
    readFileSync(resolve(__dirname, '../../../_work/raw/getMenuData_2026-11-21.json'), 'utf8'),
  ) as {
    items: Raw[];
  }
).items;

describe('シナリオ: 初期設定で現行のメニューが豆の表に入る（初期データ）', () => {
  const NAME = 'シナリオ: 初期設定で現行のメニューが豆の表に入る';

  it(`${NAME}（現行の8種類が、現行の並び（order の順）で入っている）`, () => {
    expect(INITIAL_BEANS).toHaveLength(8);
    expect(INITIAL_BEANS.map((b) => b.name)).toEqual(
      [...raw].sort((a, b) => a.order - b.order).map((r) => r.name),
    );
  });

  it(`${NAME}（名前、カテゴリ、絵文字、タグ、説明、NEW が、現行の値と同じ）`, () => {
    const sorted = [...raw].sort((a, b) => a.order - b.order);
    expect(
      INITIAL_BEANS.map((b) => [b.name, b.category, b.emoji, b.tags, b.description, b.isNew]),
    ).toEqual(sorted.map((r) => [r.name, r.cat, r.emoji, r.tags, r.desc, r.isNew]));
  });

  it(`${NAME}（焙煎度、甘味、酸味、コク、香りの値が、現行の値と同じ。味わいの値は持たない）`, () => {
    const sorted = [...raw].sort((a, b) => a.order - b.order);
    expect(INITIAL_BEANS.map((b) => b.scales)).toEqual(
      sorted.map((r) => ({
        roast: r.roast,
        sweet: r.sweet,
        acid: r.acid,
        body: r.body,
        aroma: r.aroma,
      })),
    );
    for (const bean of INITIAL_BEANS) expect(Object.keys(bean.scales)).not.toContain('taste');
  });

  it(`${NAME}（どの豆のカテゴリも、初期のカテゴリの名前にある。豆に価格を持たず、カテゴリの価格になる）`, () => {
    const names = INITIAL_ROWS.categories.map((c) => c.name);
    for (const bean of INITIAL_BEANS) expect(names).toContain(bean.category);
    for (const bean of INITIAL_BEANS) expect(Object.keys(bean)).not.toContain('price100g');
  });
});
