// `_コード` タブの保存形式の読み書き（純粋関数。docs/to-be/spec/loader.md §3）。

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

const NAME_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isNonEmptyString = (v: unknown): v is string => typeof v === 'string' && v !== '';
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const isFileType = (v: unknown): v is BundleFileType => v === 'SERVER_JS' || v === 'HTML';
const isSlot = (v: unknown): v is Slot => v === 'A' || v === 'B';
const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff;

/** '' は []。サロゲートペアの途中で切らない。どの片も size 以下。つなぐと元に戻る。 */
export function splitText(text: string, size: number): string[] {
  if (!Number.isInteger(size) || size < 2) throw new RangeError('size');
  const parts: string[] = [];
  let i = 0;
  while (i < text.length) {
    let end = Math.min(i + size, text.length);
    if (end < text.length && isHigh(text.charCodeAt(end - 1)) && isLow(text.charCodeAt(end))) {
      end--;
    }
    parts.push(text.slice(i, end));
    i = end;
  }
  return parts;
}

/** §3.2 の決まりに合うときだけ Bundle を返す。 */
export function validateBundle(value: unknown): Bundle | null {
  if (!isRecord(value)) return null;
  if (value.app !== 'ouca') return null;
  if (!isNonEmptyString(value.version)) return null;
  if (typeof value.schemaVersion !== 'number' || !Number.isInteger(value.schemaVersion)) {
    return null;
  }
  if (typeof value.notes !== 'string') return null;
  if (!Array.isArray(value.files)) return null;
  const files: Bundle['files'] = [];
  const seen = new Set<string>();
  for (const f of value.files as unknown[]) {
    if (!isRecord(f)) return null;
    if (typeof f.name !== 'string' || !NAME_PATTERN.test(f.name) || seen.has(f.name)) return null;
    if (!isFileType(f.type) || typeof f.source !== 'string') return null;
    seen.add(f.name);
    files.push({ name: f.name, type: f.type, source: f.source });
  }
  const code = files.find((f) => f.name === 'Code');
  if (!code || code.type !== 'SERVER_JS') return null;
  return {
    app: 'ouca',
    version: value.version,
    schemaVersion: value.schemaVersion,
    notes: value.notes,
    files,
  };
}

/** 各ファイルの length と cells（CODE_CELL_CHARS で分けた数）。 */
export function makeSlotHeader(bundle: Bundle, id: string): SlotHeader {
  return {
    id,
    app: 'ouca',
    version: bundle.version,
    schemaVersion: bundle.schemaVersion,
    notes: bundle.notes,
    files: bundle.files.map((f) => ({
      name: f.name,
      type: f.type,
      length: f.source.length,
      cells: splitText(f.source, CODE_CELL_CHARS).length,
    })),
  };
}

/** 列に書く値。[ '|' + 見出しの JSON, ...各ファイルの断片に '|' を付けたもの ]。見出しが HEADER_MAX_CHARS を超えれば RangeError。 */
export function encodeSlot(bundle: Bundle, id: string): string[] {
  const header = JSON.stringify(makeSlotHeader(bundle, id));
  if (header.length > HEADER_MAX_CHARS) throw new RangeError('header too long');
  const values = [CELL_PREFIX + header];
  for (const f of bundle.files) {
    for (const part of splitText(f.source, CODE_CELL_CHARS)) values.push(CELL_PREFIX + part);
  }
  return values;
}

/** '|' で始まる文字列で、JSON として読め、決まりに合うときだけ。 */
export function parseSlotHeader(cell: unknown): SlotHeader | null {
  if (typeof cell !== 'string' || !cell.startsWith(CELL_PREFIX)) return null;
  let value: unknown;
  try {
    value = JSON.parse(cell.slice(CELL_PREFIX.length));
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  if (!isNonEmptyString(value.id) || value.app !== 'ouca' || !isNonEmptyString(value.version)) {
    return null;
  }
  if (typeof value.schemaVersion !== 'number' || !Number.isInteger(value.schemaVersion)) {
    return null;
  }
  if (typeof value.notes !== 'string' || !Array.isArray(value.files)) return null;
  const files: SlotHeader['files'] = [];
  const seen = new Set<string>();
  for (const f of value.files as unknown[]) {
    if (!isRecord(f)) return null;
    if (typeof f.name !== 'string' || !NAME_PATTERN.test(f.name) || seen.has(f.name)) return null;
    if (!isFileType(f.type) || !isCount(f.length) || !isCount(f.cells)) return null;
    seen.add(f.name);
    files.push({ name: f.name, type: f.type, length: f.length, cells: f.cells });
  }
  const code = files.find((f) => f.name === 'Code');
  if (!code || code.type !== 'SERVER_JS') return null;
  return {
    id: value.id,
    app: 'ouca',
    version: value.version,
    schemaVersion: value.schemaVersion,
    notes: value.notes,
    files,
  };
}

/** row はシートの行番号（2から）。見出しにない名前は null。 */
export function fileRows(
  header: SlotHeader,
  name: string,
): { row: number; count: number; length: number } | null {
  let row = 2;
  for (const f of header.files) {
    if (f.name === name) return { row, count: f.cells, length: f.length };
    row += f.cells;
  }
  return null;
}

/** すべて '|' で始まる文字列で、つないだ字数が length のときだけ。 */
export function decodeCells(cells: unknown[], length: number): string | null {
  let text = '';
  for (const c of cells) {
    if (typeof c !== 'string' || !c.startsWith(CELL_PREFIX)) return null;
    text += c.slice(CELL_PREFIX.length);
  }
  return text.length === length ? text : null;
}

/** JSON の文字列。§3.4 の決まりに合うときだけ。 */
export function parsePointer(value: unknown): ActivePointer | null {
  if (typeof value !== 'string') return null;
  let v: unknown;
  try {
    v = JSON.parse(value);
  } catch {
    return null;
  }
  if (!isRecord(v) || !isSlot(v.slot) || !isNonEmptyString(v.id)) return null;
  if (v.prev === null) return { slot: v.slot, id: v.id, prev: null };
  if (!isRecord(v.prev)) return null;
  const { slot, id } = v.prev;
  if (!isSlot(slot) || slot === v.slot || !isNonEmptyString(id)) return null;
  return { slot: v.slot, id: v.id, prev: { slot, id } };
}

/** JSON の文字列（'|' は付けない。セルに書くときは書く側が付ける）。 */
export function encodePointer(pointer: ActivePointer): string {
  return JSON.stringify({ slot: pointer.slot, id: pointer.id, prev: pointer.prev });
}

export function headerCacheKey(slot: Slot, id: string): string {
  return `OUCA_L.${slot}.${id}.h`;
}

export function fileCacheKey(slot: Slot, id: string, name: string, index: number | 'n'): string {
  return `OUCA_L.${slot}.${id}.${name}.${index}`;
}

/** ファイルをキャッシュに置く項目（§3.6）。断片の数と、CACHE_CHUNK_CHARS 字以下の断片。 */
export function fileCacheEntries(
  slot: Slot,
  id: string,
  name: string,
  text: string,
): Record<string, string> {
  const chunks = splitText(text, CACHE_CHUNK_CHARS);
  const entries: Record<string, string> = {
    [fileCacheKey(slot, id, name, 'n')]: String(chunks.length),
  };
  chunks.forEach((chunk, i) => {
    entries[fileCacheKey(slot, id, name, i)] = chunk;
  });
  return entries;
}

/** 稼働中のバンドルが読めないときの例外（§5）。種類（name）は CodeUnreadable。 */
export class CodeUnreadableError extends Error {
  constructor() {
    super('code unreadable');
    this.name = 'CodeUnreadable';
  }
}

/** §8.1 の例外の種類（英字だけの 40 字以下の name か typeof の結果）。例外の message は含めない。 */
export function describeError(error: unknown): string {
  try {
    if (error instanceof Error) {
      const name: unknown = error.name; // 1回だけ読む（確かめた値と返す値を同じにする）
      return typeof name === 'string' && /^[A-Za-z]{1,40}$/.test(name) ? name : 'Error';
    }
    return typeof error;
  } catch {
    // 種類を調べる処理が例外になっても、入口は例外を投げない（§8.1）
    return 'Error';
  }
}
