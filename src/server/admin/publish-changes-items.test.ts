// #291
// 項目の並び順、項目の削除、絞り込みの見出しの同期の、変更点の出方。ダミーデータだけを使う。
import { describe, expect, it } from 'vitest';
import { ITEM, addRow, patch, removeRow, rowOf } from '../../../test/helpers/menu-fixtures';
import { changesOf, only, type Edit } from '../../../test/helpers/publish-changes';
import { changeRows } from '../../shared/admin-destinations';

const swapItems: Edit = (s) => {
  const [a, b] = [s.items.rows[2]!, s.items.rows[3]!];
  s.items.rows[2] = b;
  s.items.rows[3] = a;
};

describe('シナリオ: 項目の並び順だけの変更は商品管理の変更点として出る', () => {
  it('orderChanged に「項目」が入り、表示設定には出ない', () => {
    expect(changesOf(swapItems)).toEqual(only({ count: 1, orderChanged: ['項目'] }));
  });

  it('行は商品管理の「項目の並び順」の1つで、商品の共通設定の「項目」へ移る', () => {
    expect(changeRows(changesOf(swapItems))).toEqual([
      {
        section: '商品管理',
        destination: { screen: '商品の共通設定', part: '項目' },
        field: 'orderChanged',
        name: '項目',
      },
    ]);
  });

  it('並びと出し方の両方を変えると、並び順と表示設定の2行になる', () => {
    const changes = changesOf((s) => {
      patch(s.items, 4, { onCard: true });
      swapItems(s);
    });
    expect(changes).toEqual(only({ count: 2, orderChanged: ['項目'], display: ['項目の出し方'] }));
  });

  it('項目を消しただけでは、並び順の変更にしない', () => {
    expect(changesOf((s) => removeRow(s.items, 6)).orderChanged).toEqual([]);
  });
});

describe('区分けと一緒に足した項目の変更点', () => {
  it('項目の1行だけで、表示設定の行は出ない', () => {
    const changes = changesOf((s) => {
      addRow(s.items, 7, { ...rowOf(s.items, 2), id: 'i7b6t5r4k', name: '苦味' });
      addRow(s.bands, 5, {
        id: 'r6q7w8e9r',
        item: '苦味',
        name: '弱め',
        from: 1,
        to: 2,
        revision: 0,
      });
      // 段階評価の項目は、表示中の全部の豆に値が要る
      s.products.rows.forEach((r) => {
        const current = JSON.parse(r.valuesText) as Record<string, unknown>;
        r.valuesText = JSON.stringify({ ...current, i7b6t5r4k: 2 });
      });
    });
    expect(changes.display).toEqual([]);
    expect(changes.items).toEqual([{ id: 'i7b6t5r4k', name: '苦味', state: 'added' }]);
    expect(changes.products.every((p) => p.state === 'changed')).toBe(true);
  });
});

describe('項目の削除の変更点', () => {
  it('区分けのある項目を消しても、項目の1行だけで、表示設定の行は出ない', () => {
    const changes = changesOf((s) => {
      removeRow(s.items, 2);
      removeRow(s.bands, 3);
      removeRow(s.bands, 4);
      removeRow(s.filters, 4);
      removeRow(s.sorts, 3);
    });
    expect(changes.display).toEqual(['絞り込み', '並べ替え']);
  });

  it('使っていない区分けのある項目の削除は、項目の1行だけ', () => {
    const base: Edit = (s) => {
      removeRow(s.filters, 4);
      removeRow(s.sorts, 3);
    };
    const changes = changesOf((s) => {
      removeRow(s.items, 2);
      removeRow(s.bands, 3);
      removeRow(s.bands, 4);
    }, base);
    expect(changes).toEqual(
      only({ count: 1, items: [{ id: ITEM.roast, name: '焙煎度', state: 'deleted' }] }),
    );
  });
});

describe('シナリオ: 項目名の変更で元の項目名と同じ絞り込み見出しも同期する', () => {
  const renameRoast: Edit = (s) => {
    patch(s.items, 2, { name: '煎り' });
    for (const row of [3, 4]) patch(s.bands, row, { item: '煎り' });
    patch(s.filters, 4, { target: '煎り' });
    patch(s.sorts, 3, { target: '煎り' });
  };
  const renamed = {
    id: ITEM.roast,
    name: '煎り',
    state: 'changed' as const,
    renamedFrom: '焙煎度',
    fields: [],
  };

  it('同期した見出しの差は数えない（変更点は項目の1行だけ）', () => {
    const changes = changesOf((s) => {
      renameRoast(s);
      patch(s.filters, 4, { label: '煎り' });
    });
    expect(changes).toEqual(only({ count: 1, items: [renamed] }));
  });

  it('見出しを別の文にしたときは、絞り込みの変更に数える', () => {
    const changes = changesOf((s) => {
      renameRoast(s);
      patch(s.filters, 4, { label: '煎りの深さ' });
    });
    expect(changes.display).toEqual(['絞り込み']);
  });

  it('公開中の見出しが元の項目名と違っていたものを新しい項目名にしたときは、数える', () => {
    const base: Edit = (s) => patch(s.filters, 4, { label: '深さ' });
    const changes = changesOf((s) => {
      renameRoast(s);
      patch(s.filters, 4, { label: '煎り' });
    }, base);
    expect(changes.display).toEqual(['絞り込み']);
  });

  it('見出しを変えていないシートでは、差を作らない', () => {
    expect(changesOf(renameRoast).display).toEqual([]);
  });
});
