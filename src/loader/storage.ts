// 保存場所（`_コード` タブの列）とキャッシュからの読み込み（docs/to-be/spec/loader.md §3.5、§3.6）。
// GAS のグローバルを使わず、Sheet と Cache を引数で受け取る（spikes/T4-0-storage/ の検証コードも使う）。
import {
  CACHE_CHUNK_CHARS,
  HEADER_MAX_CHARS,
  decodeCells,
  fileCacheKey,
  fileRows,
  headerCacheKey,
  parseSlotHeader,
  splitText,
  type Slot,
  type SlotHeader,
} from './codec';

export const CODE_TAB_NAME = '_コード';
export const CACHE_SECONDS = 21600;
export const SLOT_COLUMN = { A: 1, B: 2, C: 3 } as const;

/** Sheet のうち、使うメソッド。 */
export type SheetLike = {
  getRange(
    row: number,
    column: number,
    numRows?: number,
    numColumns?: number,
  ): { getValues(): unknown[][] };
};
/** Sheet か、必要になったときに Sheet を返す関数（キャッシュから読めるときはシートに触れないため）。 */
export type SheetSource = SheetLike | (() => SheetLike | null);
/** Cache のうち、使うメソッド。 */
export type CacheLike = {
  get(key: string): string | null;
  getAll(keys: string[]): Record<string, string>;
  put(key: string, value: string, seconds?: number): void;
  putAll(values: Record<string, string>, seconds?: number): void;
};

const resolveSheet = (source: SheetSource): SheetLike | null =>
  typeof source === 'function' ? source() : source;

function cacheGet(cache: CacheLike, key: string): string | null {
  try {
    return cache.get(key);
  } catch {
    return null;
  }
}

function cachePutAll(cache: CacheLike, values: Record<string, string>): void {
  try {
    cache.putAll(values, CACHE_SECONDS);
  } catch {
    // 置けなくても、読んだ内容で続ける（§3.6）
  }
}

/** 保存場所の見出し。キャッシュ、なければシート。§3.5 で読めなければ null（id が違う場合を含む）。 */
export function readSlotHeader(
  sheet: SheetSource,
  cache: CacheLike,
  slot: Slot,
  id: string,
): SlotHeader | null {
  const key = headerCacheKey(slot, id);
  const cached = cacheGet(cache, key);
  if (cached !== null) {
    const header = parseSlotHeader('|' + cached);
    if (header && header.id === id) return header;
  }
  const target = resolveSheet(sheet);
  if (!target) return null;
  const cell = target.getRange(1, SLOT_COLUMN[slot], 1, 1).getValues()[0]?.[0];
  const header = parseSlotHeader(cell);
  if (!header || header.id !== id) return null;
  const json = JSON.stringify(header);
  if (json.length <= HEADER_MAX_CHARS) cachePutAll(cache, { [key]: json });
  return header;
}

/** 保存場所の1つのファイル。見出しにない名前は null。あるのに読めない（§3.5）ときは例外。 */
export function readSlotFile(
  sheet: SheetSource,
  cache: CacheLike,
  slot: Slot,
  header: SlotHeader,
  name: string,
): string | null {
  const rows = fileRows(header, name);
  if (!rows) return null;
  const nKey = fileCacheKey(slot, header.id, name, 'n');
  const count = cacheGet(cache, nKey);
  if (count !== null && /^\d+$/.test(count)) {
    const keys = Array.from({ length: Number(count) }, (_, i) =>
      fileCacheKey(slot, header.id, name, i),
    );
    let all: Record<string, string> = {};
    try {
      all = keys.length > 0 ? cache.getAll(keys) : {};
    } catch {
      all = {};
    }
    if (keys.every((k) => typeof all[k] === 'string')) {
      const text = keys.map((k) => all[k]).join('');
      if (text.length === rows.length) return text;
    }
  }
  let text: string | null;
  if (rows.count === 0) {
    text = decodeCells([], rows.length);
  } else {
    const target = resolveSheet(sheet);
    if (!target) throw new Error('code tab is missing');
    const values = target.getRange(rows.row, SLOT_COLUMN[slot], rows.count, 1).getValues();
    text = decodeCells(
      values.map((r) => r[0]),
      rows.length,
    );
  }
  if (text === null) throw new Error('file is unreadable');
  const chunks = splitText(text, CACHE_CHUNK_CHARS);
  const entries: Record<string, string> = { [nKey]: String(chunks.length) };
  chunks.forEach((c, i) => {
    entries[fileCacheKey(slot, header.id, name, i)] = c;
  });
  cachePutAll(cache, entries);
  return text;
}
