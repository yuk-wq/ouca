// テスト用の偽の Cache と Sheet（メモリの上。GAS の API のうち、検証のコードが使うものだけ）。
// 本物と違い得る点: 本物の Cache は期限で消え、値の大きさの上限があり、値は文字列に限る。テストダブルは期限も上限もなく、すべて置ける。
import type { CacheLike, SheetLike } from '../../../src/loader/storage';

export type FakeCache = CacheLike & {
  removeAll(keys: string[]): void;
  store: Map<string, string>;
  failPut: boolean;
};

export function makeFakeCache(): FakeCache {
  const store = new Map<string, string>();
  const cache: FakeCache = {
    store,
    failPut: false,
    get: (key) => store.get(key) ?? null,
    getAll: (keys) =>
      Object.fromEntries(keys.filter((k) => store.has(k)).map((k) => [k, store.get(k)!])),
    put: (key, value) => {
      if (cache.failPut) throw new Error('put failed');
      store.set(key, value);
    },
    putAll: (values) => {
      if (cache.failPut) throw new Error('putAll failed');
      for (const [k, v] of Object.entries(values)) store.set(k, v);
    },
    removeAll: (keys) => {
      for (const k of keys) store.delete(k);
    },
  };
  return cache;
}

export type FakeSheet = SheetLike & { touched: number };

/** columns[0] が A 列、columns[1] が B 列。 */
export function makeFakeSheet(columns: string[][]): FakeSheet {
  const sheet: FakeSheet = {
    touched: 0,
    getRange: (row, column, numRows = 1, numColumns = 1) => ({
      getValues: () => {
        sheet.touched++;
        void numColumns;
        const col = columns[column - 1] ?? [];
        return Array.from({ length: numRows }, (_, i) => [col[row - 1 + i] ?? '']);
      },
    }),
  };
  return sheet;
}
