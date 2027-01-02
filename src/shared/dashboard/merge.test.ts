// #292
// 名寄せの組と、保存する changes を作る純粋関数（docs/to-be/spec/admin-api.md §5.7）。ダミーデータだけを使う。
import { describe, expect, it } from 'vitest';
import { customer } from '../../../test/helpers/dashboard-fixtures';
import type { ListedCustomer } from '../admin-api';
import { mergeChanges, mergeGroups, mergePersons, renameChanges } from './merge';

/** 一覧の行。候補は名前で指定する（手がかりの種類は組の計算に使わない） */
const row = (
  orderName: string,
  candidates: string[] = [],
  over: Partial<ListedCustomer> = {},
): ListedCustomer => ({
  ...customer(orderName, {
    orderCount: 1,
    reason: candidates.length > 0 ? 'あり' : '',
  }),
  candidates: candidates.map((name) => ({ orderName: name, clue: 'prefix' as const })),
  firstOrderedOn: '',
  lastOrderedOn: '',
  ...over,
});
const done = (orderName: string, mergedName = orderName): ListedCustomer =>
  row(orderName, [], { confirmed: true, mergedName });

const names = (rows: ListedCustomer[]) =>
  mergeGroups(rows).map((g) => g.map((p) => [p.name, p.rows.map((r) => r.orderName)]));
const change = (orderName: string, mergedName: string) => ({
  orderName,
  mergedName,
  confirmed: true,
});

describe('名寄せの組', () => {
  it('互いに候補の名前を1組にし、候補のない名前と、確認済みだけの名前は出さない', () => {
    const rows = [
      row('佐藤', ['佐藤花子']),
      row('山田'),
      done('田中'),
      row('佐藤花子', ['佐藤']),
      row('岡本', ['岡本太郎']),
      row('岡本太郎', ['岡本']),
    ];
    expect(names(rows)).toEqual([
      [
        ['佐藤', ['佐藤']],
        ['佐藤花子', ['佐藤花子']],
      ],
      [
        ['岡本', ['岡本']],
        ['岡本太郎', ['岡本太郎']],
      ],
    ]);
  });

  it('候補をたどってつながる名前は、1つの組にする', () => {
    const rows = [row('a', ['b']), row('b', ['a', 'c']), row('c', ['b'])];
    expect(names(rows)).toHaveLength(1);
    expect(names(rows)[0]!.map(([n]) => n)).toEqual(['a', 'b', 'c']);
  });

  it('統合済みの名前は、集計に使う名前が同じ行をまとめて1人にする', () => {
    const rows = [done('佐藤'), done('佐藤花子', '佐藤'), row('さとう', ['佐藤花子'])];
    expect(names(rows)).toEqual([
      [
        ['佐藤', ['佐藤', '佐藤花子']],
        ['さとう', ['さとう']],
      ],
    ]);
  });

  it('候補を読み取れない確認待ちの行は、1人だけの組にする（確認待ちの件数と食い違わない）', () => {
    const rows = [row('佐藤', [], { reason: 'シートで直した理由' })];
    expect(names(rows)).toEqual([[['佐藤', ['佐藤']]]]);
  });

  it('注文0回の未確認の行は、組を作らない', () => {
    expect(mergeGroups([row('佐藤', ['佐藤花子'], { orderCount: 0 })])).toEqual([]);
  });
});

describe('保存する changes', () => {
  const pair = () => [row('佐藤', ['佐藤花子']), row('佐藤花子', ['佐藤'])];
  const groupOf = (rows: ListedCustomer[]) => mergeGroups(rows)[0]!;

  it('同じ人に選んだ名前は、代表の名前を集計に使う名前にして、確認を付ける（代表の名前の行も含む）', () => {
    const rows = pair();
    expect(
      mergeChanges(rows, groupOf(rows), { persons: ['佐藤', '佐藤花子'], name: '佐藤' }),
    ).toEqual([change('佐藤', '佐藤'), change('佐藤花子', '佐藤')]);
  });

  it('別の人（誰も選ばない）は、未確認の行を自分の名前のまま確認する', () => {
    const rows = pair();
    expect(mergeChanges(rows, groupOf(rows), null)).toEqual([
      change('佐藤', '佐藤'),
      change('佐藤花子', '佐藤花子'),
    ]);
  });

  it('別の人にしても、以前の統合（確認済みの行）は解除しない', () => {
    const rows = [done('佐藤'), done('佐藤花子', '佐藤'), row('さとう', ['佐藤花子'])];
    expect(mergeChanges(rows, groupOf(rows), null)).toEqual([change('さとう', 'さとう')]);
  });

  it('3名以上の一部だけを同じ人にすると、選ばなかった未確認の名前も別の人として確認する', () => {
    const rows = [
      row('佐藤', ['佐藤花子', '佐藤太郎']),
      row('佐藤花子', ['佐藤']),
      row('佐藤太郎', ['佐藤']),
    ];
    expect(
      mergeChanges(rows, groupOf(rows), { persons: ['佐藤', '佐藤花子'], name: '佐藤' }),
    ).toEqual([change('佐藤', '佐藤'), change('佐藤花子', '佐藤'), change('佐藤太郎', '佐藤太郎')]);
  });

  it('代表の名前を変えると、選んだ人に含まれる名前をすべて新しい代表にする（1人が2人に分かれない）', () => {
    const rows = [done('佐藤'), done('佐藤花子', '佐藤'), row('さとう', ['佐藤花子'])];
    for (const name of ['さとう', '佐藤花子', '佐藤様']) {
      expect(mergeChanges(rows, groupOf(rows), { persons: ['佐藤', 'さとう'], name })).toEqual([
        change('佐藤', name),
        change('佐藤花子', name),
        change('さとう', name),
      ]);
    }
  });

  it('代表の名前に組の外の統合済みの名前を入れると、その名前の統合先にまとめる', () => {
    const rows = [done('鈴木'), done('すずき', '鈴木'), ...pair()];
    expect(
      mergeChanges(rows, groupOf(rows), { persons: ['佐藤', '佐藤花子'], name: 'すずき' }),
    ).toEqual([
      change('鈴木', '鈴木'),
      change('すずき', '鈴木'),
      change('佐藤', '鈴木'),
      change('佐藤花子', '鈴木'),
    ]);
  });

  it('代表の名前に選ばなかった未確認の名前を入れると、その名前も同じ人にする', () => {
    const rows = [
      row('佐藤', ['佐藤花子', '佐藤太郎']),
      row('佐藤花子', ['佐藤']),
      row('佐藤太郎', ['佐藤']),
    ];
    expect(
      mergeChanges(rows, groupOf(rows), {
        persons: ['佐藤花子', '佐藤太郎'],
        name: '佐藤',
      }),
    ).toEqual([change('佐藤', '佐藤'), change('佐藤花子', '佐藤'), change('佐藤太郎', '佐藤')]);
  });

  it('同じ注文の名前の行が2つあっても、changes には1回だけ入れる（重なりは confirmCustomer が知らせる）', () => {
    const rows = [...pair(), row('佐藤', ['佐藤花子'])];
    for (const same of [{ persons: ['佐藤', '佐藤花子'], name: '佐藤' }, null]) {
      expect(mergeChanges(rows, groupOf(rows), same).map((c) => c.orderName)).toEqual([
        '佐藤',
        '佐藤花子',
      ]);
    }
  });

  it('シートで2段につながった名前があっても、選んでいない行の以前の統合は解除しない', () => {
    const rows = [done('A', 'B'), done('B', 'C'), ...pair()];
    expect(mergeChanges(rows, groupOf(rows), { persons: ['佐藤', '佐藤花子'], name: 'A' })).toEqual(
      [change('A', 'B'), change('佐藤', 'B'), change('佐藤花子', 'B')],
    );
  });

  it('2段につながったシートでも、選んだ人の名前を集計に使う名前にすると、その名前のままにする', () => {
    const rows = [done('A', 'B'), done('B', 'C'), row('D', ['A'])];
    expect(mergeChanges(rows, groupOf(rows), { persons: ['B', 'D'], name: 'B' })).toEqual([
      change('A', 'B'),
      change('D', 'B'),
    ]);
  });
});

// #64
describe('名前の編集で保存する changes', () => {
  const rows = () => [done('佐藤'), done('佐藤花子', '佐藤'), row('さとう'), done('鈴木')];
  const personOf = (list: ListedCustomer[], name: string) =>
    mergePersons(list).find((p) => p.name === name)!;
  const edit = (name: string, removed: string[] = []) =>
    renameChanges(rows(), personOf(rows(), '佐藤'), name, removed);

  it('含まれる名前のすべてを新しい名前にし、ほかの人の行には書かない', () => {
    expect(edit('佐藤さん')).toEqual([change('佐藤', '佐藤さん'), change('佐藤花子', '佐藤さん')]);
  });

  it('外した名前は自分の名前に戻し、残りだけを新しい名前にする', () => {
    expect(edit('佐藤', ['佐藤花子'])).toEqual([
      change('佐藤', '佐藤'),
      change('佐藤花子', '佐藤花子'),
    ]);
    expect(edit('鈴木', ['佐藤花子'])).toEqual([
      change('佐藤', '鈴木'),
      change('佐藤花子', '佐藤花子'),
      change('鈴木', '鈴木'),
    ]);
  });

  it('未確認の名前にまとめると、その名前にも確認を付ける', () => {
    expect(edit('さとう')).toContainEqual(change('さとう', 'さとう'));
  });
});
