// `_コード` タブの保存形式の読み書き（純粋関数。docs/to-be/spec/loader.md §3）。
// 1回目の依頼では形だけ。中身は2回目に実装する。

/** 断片の字数（UTF-16 の単位）。 */
export const CODE_CELL_CHARS = 45000;
/** キャッシュの1つの値の字数。 */
export const CACHE_CHUNK_CHARS = 30000;
/** 見出しの JSON の字数の上限。 */
export const HEADER_MAX_CHARS = 30000;
export const CELL_PREFIX = '|';

export type Slot = 'A' | 'B';
export type BundleFileType = 'SERVER_JS' | 'HTML';
export type Bundle = {
  app: 'ouca';
  version: string;
  schemaVersion: number;
  notes: string;
  files: { name: string; type: BundleFileType; source: string }[];
};
export type SlotHeader = {
  id: string;
  app: 'ouca';
  version: string;
  schemaVersion: number;
  notes: string;
  files: { name: string; type: BundleFileType; length: number; cells: number }[];
};
export type ActivePointer = {
  slot: Slot;
  id: string;
  prev: { slot: Slot; id: string } | null;
};

const TODO = (): never => {
  throw new Error('未実装');
};

/** '' は []。サロゲートペアの途中で切らない。どの片も size 以下。つなぐと元に戻る。 */
export function splitText(text: string, size: number): string[] {
  void text;
  void size;
  return TODO();
}

/** §3.2 の決まりに合うときだけ Bundle を返す。 */
export function validateBundle(value: unknown): Bundle | null {
  void value;
  return TODO();
}

/** 各ファイルの length と cells（CODE_CELL_CHARS で分けた数）。 */
export function makeSlotHeader(bundle: Bundle, id: string): SlotHeader {
  void bundle;
  void id;
  return TODO();
}

/** 列に書く値。[ '|' + 見出しの JSON, ...各ファイルの断片に '|' を付けたもの ]。見出しが HEADER_MAX_CHARS を超えれば RangeError。 */
export function encodeSlot(bundle: Bundle, id: string): string[] {
  void bundle;
  void id;
  return TODO();
}

/** '|' で始まる文字列で、JSON として読め、決まりに合うときだけ。 */
export function parseSlotHeader(cell: unknown): SlotHeader | null {
  void cell;
  return TODO();
}

/** row はシートの行番号（2から）。見出しにない名前は null。 */
export function fileRows(
  header: SlotHeader,
  name: string,
): { row: number; count: number; length: number } | null {
  void header;
  void name;
  return TODO();
}

/** すべて '|' で始まる文字列で、つないだ字数が length のときだけ。 */
export function decodeCells(cells: unknown[], length: number): string | null {
  void cells;
  void length;
  return TODO();
}

/** JSON の文字列。§3.4 の決まりに合うときだけ。 */
export function parsePointer(value: unknown): ActivePointer | null {
  void value;
  return TODO();
}

/** JSON の文字列（'|' は付けない。セルに書くときは書く側が付ける）。 */
export function encodePointer(pointer: ActivePointer): string {
  void pointer;
  return TODO();
}

export function headerCacheKey(slot: Slot, id: string): string {
  void slot;
  void id;
  return TODO();
}

export function fileCacheKey(slot: Slot, id: string, name: string, index: number | 'n'): string {
  void slot;
  void id;
  void name;
  void index;
  return TODO();
}

/** §8.1 の例外の種類（英字だけの 40 字以下の name か typeof の結果）。例外の message は含めない。 */
export function describeError(error: unknown): string {
  void error;
  return TODO();
}
