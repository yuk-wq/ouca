// `_コード` タブの保存形式の読み書き（docs/to-be/spec/loader.md §3）。D1〜D4、D18 と、キャッシュの鍵。
import { describe, expect, it } from 'vitest';
import { CELL_LIMITS } from '../server/sheets/schema';
import {
  CACHE_CHUNK_CHARS,
  CODE_CELL_CHARS,
  HEADER_MAX_CHARS,
  decodeCells,
  describeError,
  encodePointer,
  encodeSlot,
  fileCacheEntries,
  fileCacheKey,
  fileRows,
  headerCacheKey,
  makeSlotHeader,
  parsePointer,
  parseSlotHeader,
  splitText,
  validateBundle,
  type Bundle,
} from './codec';

const bundleOf = (sources: Record<string, string>, extra: Partial<Bundle> = {}): Bundle => ({
  app: 'ouca',
  version: '1.2.3',
  schemaVersion: 1,
  notes: '',
  files: Object.entries(sources).map(([name, source]) => ({
    name,
    type: name === 'Code' ? ('SERVER_JS' as const) : ('HTML' as const),
    source,
  })),
  ...extra,
});

const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff;

describe('D1 splitText', () => {
  it('D1 空の文字列は空の配列', () => {
    expect(splitText('', 10)).toEqual([]);
  });

  it('D1 size ちょうどは1片、size+1 は2片（size と 1）', () => {
    expect(splitText('a'.repeat(10), 10)).toEqual(['a'.repeat(10)]);
    expect(splitText('a'.repeat(11), 10)).toEqual(['a'.repeat(10), 'a']);
  });

  it('D1 サロゲートペアが境目をまたぐときは、ペアの前で切る（片は size-1 で切れる）', () => {
    const text = 'a'.repeat(9) + '😀' + 'b';
    const parts = splitText(text, 10);
    expect(parts[0]).toBe('a'.repeat(9));
    expect(parts[0]!.length).toBe(9);
    expect(parts[1]).toBe('😀b');
    expect(parts.join('')).toBe(text);
  });

  it('D1 いくつかの長さで、どの片も size 以下、ペアの途中で切れず、つなぐと元に戻る', () => {
    const unit = 'ab😀あ𠮷z';
    for (const length of [1, 2, 9, 10, 11, 29, 30, 31, 100, 1001]) {
      for (const size of [2, 3, 4, 10, 45000]) {
        // コードポイントの単位で切る（文字の途中の下位サロゲートだけの文字列を作らない）
        const text = Array.from(unit.repeat(Math.ceil(length / 4)))
          .slice(0, length)
          .join('');
        const parts = splitText(text, size);
        expect(parts.join(''), `length=${length} size=${size}`).toBe(text);
        for (const p of parts) {
          expect(p.length).toBeLessThanOrEqual(size);
          expect(p.length).toBeGreaterThan(0);
          // ペアの途中で切ると、片が上位サロゲートで終わる
          expect(isHigh(p.charCodeAt(p.length - 1))).toBe(false);
          expect(isLow(p.charCodeAt(0))).toBe(false);
        }
      }
    }
  });
});

describe('D2 encodeSlot と makeSlotHeader', () => {
  const id = 'id-1';

  it('D2 すべての値が | で始まり、1つ目が見出し', () => {
    const values = encodeSlot(bundleOf({ Code: 'x'.repeat(100000), index: '<p>' }), id);
    for (const v of values) expect(v.startsWith('|')).toBe(true);
    expect(parseSlotHeader(values[0])).not.toBeNull();
  });

  it('D2 見出しの length と cells が、ファイルの本文と断片の数に合う', () => {
    const bundle = bundleOf({ Code: 'あ'.repeat(100000), index: '<p>hello</p>' });
    const header = makeSlotHeader(bundle, id);
    expect(header.id).toBe(id);
    expect(header.files.map((f) => [f.name, f.length])).toEqual([
      ['Code', 100000],
      ['index', 12],
    ]);
    expect(header.files.map((f) => f.cells)).toEqual([3, 1]);
    const values = encodeSlot(bundle, id);
    expect(values).toHaveLength(1 + 3 + 1);
  });

  it('D2 0字のファイルは cells が0で、断片の行を持たない', () => {
    const bundle = bundleOf({ Code: 'x', index: '' });
    const header = makeSlotHeader(bundle, id);
    expect(header.files.find((f) => f.name === 'index')).toMatchObject({ length: 0, cells: 0 });
    expect(encodeSlot(bundle, id)).toHaveLength(2);
  });

  it('D2 45,000 字ちょうどは1つ、45,001 字は2つに分かれる', () => {
    expect(
      makeSlotHeader(bundleOf({ Code: 'x'.repeat(CODE_CELL_CHARS) }), id).files[0]!.cells,
    ).toBe(1);
    expect(
      makeSlotHeader(bundleOf({ Code: 'x'.repeat(CODE_CELL_CHARS + 1) }), id).files[0]!.cells,
    ).toBe(2);
  });

  it('D2 見出しが 30,000 字を超えると RangeError', () => {
    const notes = 'n'.repeat(HEADER_MAX_CHARS);
    expect(() => encodeSlot(bundleOf({ Code: 'x' }, { notes }), id)).toThrow(RangeError);
  });

  it('D2 どのセルも | を含めて 45,001 字以下で、シートの定義の上限にも収まる', () => {
    const text = '😀あ'.repeat(70000);
    const values = encodeSlot(bundleOf({ Code: text, index: text.slice(0, 50001) }), id);
    for (const v of values) {
      expect(v.length).toBeLessThanOrEqual(CODE_CELL_CHARS + 1);
      expect(v.length).toBeLessThanOrEqual(CELL_LIMITS.maxChars);
    }
  });

  it('D2 見出しの行と断片の行から、ファイルの本文が元に戻る（fileRows、decodeCells、parseSlotHeader と往復する）', () => {
    const bundle = bundleOf({ Code: '😀あ'.repeat(40000), index: '', admin: 'a'.repeat(45000) });
    const values = encodeSlot(bundle, id);
    const header = parseSlotHeader(values[0]);
    expect(header).toEqual(makeSlotHeader(bundle, id));
    for (const file of bundle.files) {
      const rows = fileRows(header!, file.name)!;
      // row はシートの行番号（2から）。values[0] が1行目
      const cells = values.slice(rows.row - 1, rows.row - 1 + rows.count);
      expect(decodeCells(cells, rows.length), file.name).toBe(file.source);
    }
  });
});

describe('fileRows', () => {
  const header = () =>
    makeSlotHeader(bundleOf({ Code: 'x'.repeat(100000), index: '', admin: 'y' }), 'i');

  it('ファイルの順に、2行目から前のファイルの cells を足した行から始まる', () => {
    expect(fileRows(header(), 'Code')).toEqual({ row: 2, count: 3, length: 100000 });
    expect(fileRows(header(), 'index')).toEqual({ row: 5, count: 0, length: 0 });
    expect(fileRows(header(), 'admin')).toEqual({ row: 5, count: 1, length: 1 });
  });

  it('見出しにない名前は null（継承した名前も）', () => {
    expect(fileRows(header(), 'nope')).toBeNull();
    expect(fileRows(header(), 'toString')).toBeNull();
  });
});

describe('D3 validateBundle', () => {
  const valid = () => bundleOf({ Code: 'c', index: 'i' });

  it('D3 決まりに合うバンドルはそのまま返す', () => {
    expect(validateBundle(valid())).toEqual(valid());
  });

  const mutations: [string, (b: any) => void][] = [
    ['app が違う', (b) => (b.app = 'other')],
    ['version が空', (b) => (b.version = '')],
    ['version が文字列でない', (b) => (b.version = 1)],
    ['schemaVersion が整数でない', (b) => (b.schemaVersion = 1.5)],
    ['schemaVersion が文字列', (b) => (b.schemaVersion = '1')],
    ['notes が文字列でない', (b) => (b.notes = null)],
    ['files に Code がない', (b) => (b.files = b.files.filter((f: any) => f.name !== 'Code'))],
    ['Code の type が SERVER_JS でない', (b) => (b.files[0].type = 'HTML')],
    ['name が空', (b) => (b.files[1].name = '')],
    ['name が41字', (b) => (b.files[1].name = 'a'.repeat(41))],
    ['name に . を含む', (b) => (b.files[1].name = 'a.b')],
    ['name が重なる', (b) => (b.files[1].name = 'Code')],
    ['type が違う', (b) => (b.files[1].type = 'CSS')],
    ['source が文字列でない', (b) => (b.files[1].source = 1)],
    ['files が配列でない', (b) => (b.files = {})],
  ];
  for (const [name, mutate] of mutations) {
    it(`D3 ${name}と null`, () => {
      const b = valid();
      mutate(b);
      expect(validateBundle(b)).toBeNull();
    });
  }

  it('D3 オブジェクトでない値は null', () => {
    for (const v of [null, undefined, 'x', 1, []]) expect(validateBundle(v)).toBeNull();
  });

  it('D3 name は英数字、_、- の1〜40字ちょうどまで通る', () => {
    const b = valid();
    b.files.push({ name: 'a_B-9'.padEnd(40, 'z'), type: 'HTML', source: '' });
    expect(validateBundle(b)).not.toBeNull();
  });
});

describe('D3 parseSlotHeader', () => {
  const header = () => makeSlotHeader(bundleOf({ Code: 'c', index: 'i' }), 'id-1');
  const cell = (h: unknown) => '|' + JSON.stringify(h);

  it('D3 正しい見出しを読める（encodeSlot の1つ目と往復する）', () => {
    expect(parseSlotHeader(cell(header()))).toEqual(header());
  });

  const mutations: [string, (h: any) => void][] = [
    ['id が空', (h) => (h.id = '')],
    ['app が違う', (h) => (h.app = 'x')],
    ['version が空', (h) => (h.version = '')],
    ['schemaVersion が整数でない', (h) => (h.schemaVersion = 1.5)],
    ['notes が文字列でない（null）', (h) => (h.notes = null)],
    ['notes が文字列でない（数）', (h) => (h.notes = 1)],
    ['notes がない', (h) => delete h.notes],
    ['files に Code がない', (h) => (h.files = h.files.slice(1))],
    ['name が形に合わない', (h) => (h.files[1].name = 'a.b')],
    ['name が重なる', (h) => (h.files[1].name = 'Code')],
    ['type が違う', (h) => (h.files[1].type = 'X')],
    ['length が負', (h) => (h.files[1].length = -1)],
    ['length が整数でない', (h) => (h.files[1].length = 1.5)],
    ['cells が負', (h) => (h.files[1].cells = -1)],
    ['cells が整数でない', (h) => (h.files[1].cells = '1')],
  ];
  for (const [name, mutate] of mutations) {
    it(`D3 見出しの${name}と null`, () => {
      const h = JSON.parse(JSON.stringify(header()));
      mutate(h);
      expect(parseSlotHeader(cell(h))).toBeNull();
    });
  }

  it('D3 | で始まらない、JSON として読めない、文字列でないセルは null', () => {
    expect(parseSlotHeader(JSON.stringify(header()))).toBeNull();
    expect(parseSlotHeader('|{')).toBeNull();
    expect(parseSlotHeader('')).toBeNull();
    for (const v of [null, undefined, 1, {}, []]) expect(parseSlotHeader(v)).toBeNull();
  });
});

describe('decodeCells', () => {
  it('すべて | で始まる文字列で、つないだ字数が length のときだけ、つないだ文字列を返す', () => {
    expect(decodeCells(['|abc', '|de'], 5)).toBe('abcde');
    expect(decodeCells([], 0)).toBe('');
  });

  it('| で始まらないセル、文字列でないセル、字数の違いは null', () => {
    expect(decodeCells(['abc'], 3)).toBeNull();
    expect(decodeCells(['|abc', 'de'], 5)).toBeNull();
    expect(decodeCells(['|abc', 5], 4)).toBeNull();
    expect(decodeCells(['|abc'], 4)).toBeNull();
    expect(decodeCells(['|abc'], 2)).toBeNull();
    expect(decodeCells([''], 0)).toBeNull();
  });
});

describe('D4 parsePointer と encodePointer', () => {
  const ok = { slot: 'A', id: 'id-a', prev: { slot: 'B', id: 'id-b' } } as const;

  it('D4 正しい形を読める。prev が null でもよい。encodePointer と往復する', () => {
    expect(parsePointer(JSON.stringify(ok))).toEqual(ok);
    const noPrev = { slot: 'B', id: 'x', prev: null } as const;
    expect(parsePointer(JSON.stringify(noPrev))).toEqual(noPrev);
    expect(parsePointer(encodePointer(ok))).toEqual(ok);
    expect(parsePointer(encodePointer(noPrev))).toEqual(noPrev);
  });

  it('D4 encodePointer の値は | で始まらない（JSON の文字列）', () => {
    expect(encodePointer(ok).startsWith('|')).toBe(false);
    expect(JSON.parse(encodePointer(ok))).toEqual(ok);
  });

  const bad: [string, unknown][] = [
    ['slot が A でも B でもない', { ...ok, slot: 'C' }],
    ['id が空', { ...ok, id: '' }],
    ['id が文字列でない', { ...ok, id: 1 }],
    ['prev.slot が slot と同じ', { ...ok, prev: { slot: 'A', id: 'x' } }],
    ['prev.id が空', { ...ok, prev: { slot: 'B', id: '' } }],
    ['prev がない', { slot: 'A', id: 'x' }],
    ['prev が文字列', { ...ok, prev: 'B' }],
  ];
  for (const [name, value] of bad) {
    it(`D4 ${name}と null`, () => {
      expect(parsePointer(JSON.stringify(value))).toBeNull();
    });
  }

  it('D4 JSON として読めない、文字列でない、オブジェクトでない JSON は null', () => {
    expect(parsePointer('{')).toBeNull();
    expect(parsePointer('')).toBeNull();
    for (const v of [undefined, null, 1, {}, ok]) expect(parsePointer(v)).toBeNull();
    expect(parsePointer('null')).toBeNull();
    expect(parsePointer('[]')).toBeNull();
    expect(parsePointer('"A"')).toBeNull();
  });
});

describe('キャッシュの鍵（§3.6）', () => {
  it('見出しとファイルの鍵は OUCA_L.<保存場所>.<id>... の形', () => {
    expect(headerCacheKey('A', 'id-1')).toBe('OUCA_L.A.id-1.h');
    expect(fileCacheKey('B', 'id-1', 'Code', 3)).toBe('OUCA_L.B.id-1.Code.3');
    expect(fileCacheKey('B', 'id-1', 'Code', 'n')).toBe('OUCA_L.B.id-1.Code.n');
  });

  it('保存場所と id が違えば鍵も違い、ファイル名が40字でも250字以下', () => {
    expect(headerCacheKey('A', 'x')).not.toBe(headerCacheKey('B', 'x'));
    expect(headerCacheKey('A', 'x')).not.toBe(headerCacheKey('A', 'y'));
    const uuid = '6f1c0c2e-0000-4000-8000-000000000001';
    expect(fileCacheKey('A', uuid, 'n'.repeat(40), 99999).length).toBeLessThanOrEqual(250);
  });

  it('1つの値の字数の定数は、断片の字数より小さい（UTF-8 で 100KB に収まる）', () => {
    expect(CACHE_CHUNK_CHARS * 3).toBeLessThanOrEqual(100 * 1024);
  });
  describe('fileCacheEntries（ファイルをキャッシュに置く項目。ローダーと T4-0 の検証が同じものを使う）', () => {
    const text = 'a'.repeat(CACHE_CHUNK_CHARS - 1) + '😀' + 'あ'.repeat(CACHE_CHUNK_CHARS + 5);
    const entries = fileCacheEntries('B', 'id-1', 'Code', text);
    const count = Number(entries[fileCacheKey('B', 'id-1', 'Code', 'n')]);
    const chunks = Array.from({ length: count }, (_, i) => {
      const chunk = entries[fileCacheKey('B', 'id-1', 'Code', i)];
      if (chunk === undefined) throw new Error(`chunk ${i} is missing`);
      return chunk;
    });

    it('断片の数の項目と、0 から数えた断片の項目だけを持ち、断片をつなぐと元に戻る', () => {
      expect(Object.keys(entries).sort()).toEqual(
        [
          fileCacheKey('B', 'id-1', 'Code', 'n'),
          ...chunks.map((_, i) => fileCacheKey('B', 'id-1', 'Code', i)),
        ].sort(),
      );
      expect(chunks.join('')).toBe(text);
    });

    it('どの断片も 1つの値の字数以下で、サロゲートペアの途中で切らない', () => {
      expect(count).toBeGreaterThan(2);
      for (const chunk of chunks) {
        expect(chunk.length).toBeLessThanOrEqual(CACHE_CHUNK_CHARS);
        expect(chunk.charCodeAt(0) >= 0xdc00 && chunk.charCodeAt(0) <= 0xdfff).toBe(false);
      }
    });

    it('空の本文は、断片の数 0 の項目だけ', () => {
      expect(fileCacheEntries('A', 'x', 'index', '')).toEqual({
        [fileCacheKey('A', 'x', 'index', 'n')]: '0',
      });
    });
  });
});

describe('D18 describeError', () => {
  it('D18 TypeError は TypeError', () => {
    expect(describeError(new TypeError('secret@example.com'))).toBe('TypeError');
  });

  it('D18 name が決まりに合わない Error は Error（Bad name! と 41字）', () => {
    const a = new Error('x');
    a.name = 'Bad name!';
    const b = new Error('x');
    b.name = 'A'.repeat(41);
    expect(describeError(a)).toBe('Error');
    expect(describeError(b)).toBe('Error');
    const c = new Error('x');
    c.name = 'A'.repeat(40);
    expect(describeError(c)).toBe('A'.repeat(40));
  });

  it('D18 Error でないものは typeof の結果', () => {
    expect(describeError('secret@example.com')).toBe('string');
    expect(describeError(undefined)).toBe('undefined');
    expect(describeError(1)).toBe('number');
    expect(describeError(null)).toBe('object');
  });

  it('D18 例外の message を含まない', () => {
    expect(describeError(new RangeError('secret@example.com'))).not.toContain('@');
  });
});
