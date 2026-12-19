// 最新のリリースの取得と、`_コード` への書き込み・読み直し（docs/to-be/spec/loader.md §14.4、§14.5）。T4-7 の「システムを更新」も使う関数。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installGas, makeBundle, type Gas } from '../../test/fakes/gas';
import { COLOR_CODES } from '../server/sheets/schema';
import { encodePointer, encodeSlot, parseSlotHeader, type ActivePointer } from './codec';
import {
  CODE_TAB_COLOR,
  RELEASE_BUNDLE_URL,
  fetchLatestBundle,
  inspectSlot,
  readCellPointer,
  writeActivePointer,
  writeSlot,
} from './bundle-store';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const bundle = (version = '1.2.3', notes = '') => makeBundle({ version, notes });
const ready = () => {
  const gas = installGas();
  gas.addTab('シート1');
  return { gas, ss: SpreadsheetApp.getActive()! };
};
const SCENARIO = 'シナリオ: 読める保存場所がなければ、最新のリリースのバンドルを A に保存する';

describe(`${SCENARIO}（最新のリリースの取得）`, () => {
  it(`${SCENARIO}（固定の URL を、muteHttpExceptions つきで取り、応答の番号が 200 で、形に合うバンドルを返す）`, () => {
    const gas = installGas();
    gas.config.fetchResponse = { code: 200, body: JSON.stringify(bundle('3.1.0')) };
    const got = fetchLatestBundle();
    expect(got.version).toBe('3.1.0');
    expect(got.files.map((f: { name: string }) => f.name)).toEqual(['Code', 'index']);
    expect(gas.fetchCalls).toEqual([
      { url: RELEASE_BUNDLE_URL, params: { muteHttpExceptions: true } },
    ]);
  });

  it(`${SCENARIO}（取得先は GitHub の最新のリリースの ouca-bundle.json）`, () => {
    expect(RELEASE_BUNDLE_URL).toBe(
      'https://github.com/yuk-wq/ouca/releases/latest/download/ouca-bundle.json',
    );
  });

  const bad: [string, { code: number; body: string } | 'throw'][] = [
    ['応答の番号が 404', { code: 404, body: JSON.stringify(bundle()) }],
    ['応答の番号が 500', { code: 500, body: JSON.stringify(bundle()) }],
    ['応答の番号が 302', { code: 302, body: JSON.stringify(bundle()) }],
    ['本文が JSON でない', { code: 200, body: '<html>Not Found</html>' }],
    ['本文が空', { code: 200, body: '' }],
    ['JSON だが形に合わない（空のオブジェクト）', { code: 200, body: '{}' }],
    [
      'JSON だが形に合わない（app が違う）',
      { code: 200, body: JSON.stringify({ ...bundle(), app: 'x' }) },
    ],
    [
      'JSON だが形に合わない（Code がない）',
      { code: 200, body: JSON.stringify({ ...bundle(), files: [] }) },
    ],
    ['JSON だが配列', { code: 200, body: '[]' }],
    ['通信の失敗（例外）', 'throw'],
  ];
  for (const [name, response] of bad) {
    it(`${SCENARIO}（${name}は例外にする）`, () => {
      const gas = installGas();
      gas.config.fetchResponse = response;
      expect(() => fetchLatestBundle()).toThrow();
    });
  }
});

describe(`${SCENARIO}（_コード への書き込みと読み直し）`, () => {
  it(`${SCENARIO}（_コード がなければ、一番後ろに足し、隠し、タブ全体を警告つきで保護し、青に塗る）`, () => {
    const { gas, ss } = ready();
    gas.addTab('豆');
    writeSlot(ss, 'A', bundle());
    expect(gas.tabNames()).toEqual(['シート1', '豆', '_コード']);
    const tab = gas.tab('_コード')!;
    expect(tab.hidden).toBe(true);
    expect(tab.tabColor).toBe(CODE_TAB_COLOR);
    expect(tab.protections).toHaveLength(1);
    expect(tab.protections[0]).toMatchObject({ scope: 'sheet', warningOnly: true });
  });

  it('シナリオ: 空のスプレッドシートに初期設定でタブがそろう（_コード の色のコードは、定義の青と同じ）', () => {
    expect(CODE_TAB_COLOR).toBe(COLOR_CODES.blue);
  });

  it(`${SCENARIO}（_コード が既にあるときは、作り直さず、保護も足さない）`, () => {
    const { gas, ss } = ready();
    writeSlot(ss, 'A', bundle());
    gas.resetRecords();
    writeSlot(ss, 'B', bundle('2.0.0'));
    expect(gas.sheetWrites.filter((w) => w.startsWith('insertSheet'))).toEqual([]);
    expect(gas.tab('_コード')!.protections).toHaveLength(1);
  });

  it(`${SCENARIO}（保存場所の列に、新しい id の encodeSlot の値を書き、その id を返す。id は Utilities.getUuid() の値）`, () => {
    const { gas, ss } = ready();
    const b = bundle('1.2.3');
    const id = writeSlot(ss, 'A', b);
    expect(gas.uuids).toContain(id);
    expect(gas.readColumn('A')).toEqual(encodeSlot(b, id));
    expect(parseSlotHeader(gas.readColumn('A')[0])?.id).toBe(id);
  });

  it(`${SCENARIO}（B に書くときは B の列だけを書き、A の列は変えない）`, () => {
    const { gas, ss } = ready();
    const idA = writeSlot(ss, 'A', bundle('1.0.0'));
    const before = gas.readColumn('A');
    const idB = writeSlot(ss, 'B', bundle('2.0.0'));
    expect(idB).not.toBe(idA);
    expect(gas.readColumn('A')).toEqual(before);
    expect(gas.readColumn('B')).toEqual(encodeSlot(bundle('2.0.0'), idB));
  });

  it(`${SCENARIO}（書く前に、列の中身を消す。前の保存場所のほうが長くても、残らない）`, () => {
    const { gas, ss } = ready();
    gas.setColumn(
      'A',
      Array.from({ length: 50 }, (_, i) => `|junk${i}`),
    );
    const id = writeSlot(ss, 'A', bundle());
    const expected = encodeSlot(bundle(), id);
    expect(gas.readColumn('A').slice(0, expected.length)).toEqual(expected);
    expect(
      gas
        .readColumn('A')
        .slice(expected.length)
        .every((v) => v === ''),
    ).toBe(true);
  });

  it(`${SCENARIO}（書式を書式なしテキスト @ にしてから書く）`, () => {
    const { gas, ss } = ready();
    const b = bundle();
    const id = writeSlot(ss, 'A', b);
    const tab = gas.tab('_コード')!;
    for (let row = 1; row <= encodeSlot(b, id).length; row++) {
      expect(tab.numberFormat(row, 1), `A${row}`).toBe('@');
    }
    const formatAt = gas.events.findIndex((e) => e.startsWith('sheet:_コード:setNumberFormat:A'));
    const writeAt = gas.events.findIndex((e) => e.startsWith('sheet:_コード:setValues:A'));
    expect(formatAt).toBeGreaterThanOrEqual(0);
    expect(formatAt).toBeLessThan(writeAt);
  });

  it(`${SCENARIO}（読み直して、書いた値と合わなければ例外にする）`, () => {
    const { gas, ss } = ready();
    gas.config.codeWriteMangles = true;
    expect(() => writeSlot(ss, 'A', bundle())).toThrow();
  });

  it(`${SCENARIO}（見出しの JSON が 30,000 字を超えるバンドルは、書く前に例外にする。保存場所の列を変えない）`, () => {
    const { gas, ss } = ready();
    const idA = writeSlot(ss, 'A', bundle('1.0.0'));
    const before = gas.readColumn('A');
    expect(() => writeSlot(ss, 'A', bundle('2.0.0', 'x'.repeat(31000)))).toThrow();
    expect(gas.readColumn('A')).toEqual(before);
    expect(parseSlotHeader(before[0])?.id).toBe(idA);
  });

  it(`${SCENARIO}（書く値の先頭に | が付く。= で始まる本文でも、数式にならない）`, () => {
    const { gas, ss } = ready();
    const b = makeBundle({ code: '=1+1\nreturn {};' });
    writeSlot(ss, 'A', b);
    expect(gas.tab('_コード')!.formula(2, 1)).toBe('');
    expect(String(gas.readColumn('A')[1]).startsWith('|=1+1')).toBe(true);
  });
});

describe('シナリオ: スクリプトのプロパティとセルが違うとき、セルを直す（稼働バンドルの指定の書き込み）', () => {
  const pointer: ActivePointer = { slot: 'A', id: 'id-a', prev: { slot: 'B', id: 'id-b' } };

  it('シナリオ: スクリプトのプロパティとセルが違うとき、セルを直す（プロパティ OUCA_L_ACTIVE_BUNDLE、C1 の順に書く。C1 の先頭に | を付け、書式は @）', () => {
    const { gas, ss } = ready();
    writeSlot(ss, 'A', bundle());
    gas.resetRecords();
    writeActivePointer(ss, {}, pointer);
    expect(JSON.parse(gas.properties().OUCA_L_ACTIVE_BUNDLE!)).toEqual(pointer);
    expect(gas.readPointerCell()).toBe(`|${encodePointer(pointer)}`);
    expect(gas.tab('_コード')!.numberFormat(1, 3)).toBe('@');
    const propAt = gas.events.indexOf('prop:set:OUCA_L_ACTIVE_BUNDLE');
    const cellAt = gas.events.findIndex((e) => /^sheet:_コード:setValues?:C1$/.test(e));
    expect(propAt).toBeGreaterThanOrEqual(0);
    expect(cellAt).toBeGreaterThan(propAt);
  });

  it('シナリオ: スクリプトのプロパティとセルが違うとき、セルを直す（プロパティの値が今と同じなら書かない。セルだけが違えば、セルだけを直す）', () => {
    const { gas, ss } = ready();
    writeSlot(ss, 'A', bundle());
    gas.setPointerCell(`|${encodePointer({ slot: 'B', id: 'id-b', prev: null })}`);
    gas.setProperty('OUCA_L_ACTIVE_BUNDLE', encodePointer(pointer));
    gas.resetRecords();
    writeActivePointer(ss, { OUCA_L_ACTIVE_BUNDLE: encodePointer(pointer) }, pointer);
    expect(gas.propertyWrites).toEqual([]);
    expect(gas.readPointerCell()).toBe(`|${encodePointer(pointer)}`);
  });

  it('シナリオ: 何度押しても同じ結果になる（プロパティもセルも今と同じなら、どちらも書かない）', () => {
    const { gas, ss } = ready();
    writeSlot(ss, 'A', bundle());
    writeActivePointer(ss, {}, pointer);
    gas.resetRecords();
    writeActivePointer(ss, { OUCA_L_ACTIVE_BUNDLE: encodePointer(pointer) }, pointer);
    expect(gas.propertyWrites).toEqual([]);
    expect(gas.sheetWrites).toEqual([]);
  });

  it('シナリオ: スクリプトのプロパティとセルが違うとき、セルを直す（C1 の指定を読む。| を除いて読め、読めなければ null）', () => {
    const { gas, ss } = ready();
    expect(readCellPointer(ss)).toBeNull(); // _コード がない
    writeSlot(ss, 'A', bundle());
    expect(readCellPointer(ss)).toBeNull(); // C1 が空
    gas.setPointerCell(`|${encodePointer(pointer)}`);
    expect(readCellPointer(ss)).toEqual(pointer);
    gas.setPointerCell(encodePointer(pointer)); // | がない
    expect(readCellPointer(ss)).toBeNull();
    gas.setPointerCell('|{broken');
    expect(readCellPointer(ss)).toBeNull();
  });
});

describe('シナリオ: 読める保存場所がなければ、最新のリリースのバンドルを A に保存する（保存場所が読めるかの判定）', () => {
  const slotsOf = (gas: Gas) => ({ A: inspectSlot(SpreadsheetApp.getActive()!, 'A'), gas });

  it('シナリオ: 読める保存場所がなければ、最新のリリースのバンドルを A に保存する（_コード がなければ null。シートも作らない）', () => {
    const { gas, ss } = ready();
    expect(inspectSlot(ss, 'A')).toBeNull();
    expect(gas.sheetWrites).toEqual([]);
  });

  it('シナリオ: セルの指定がないか読めないとき、読める保存場所のうちシステムのバージョンが新しい方にする（読める保存場所は、見出しの id と version を返す。指定の id は要らない）', () => {
    const { gas, ss } = ready();
    gas.putSlot('B', bundle('1.10.0'), 'id-b');
    expect(inspectSlot(ss, 'B')).toEqual({ id: 'id-b', version: '1.10.0' });
    expect(inspectSlot(ss, 'A')).toBeNull();
    expect(slotsOf(gas).A).toBeNull();
  });

  const broken: [string, (gas: Gas) => void][] = [
    ['見出しが | で始まらない', (gas) => gas.setColumn('A', ['not a header'])],
    ['見出しが JSON として読めない', (gas) => gas.setColumn('A', ['|{broken'])],
    [
      'ファイルの断片が足りない（保存した文字数が合わない）',
      (gas) => gas.setColumn('A', encodeSlot(bundle(), 'id-a').slice(0, -1)),
    ],
    [
      '断片の字数が見出しの length と違う',
      (gas) => {
        const cells = encodeSlot(bundle(), 'id-a');
        cells[1] = `${String(cells[1])}x`;
        gas.setColumn('A', cells);
      },
    ],
    [
      '断片が | で始まらない',
      (gas) => {
        const cells = encodeSlot(bundle(), 'id-a');
        cells[1] = String(cells[1]).slice(1);
        gas.setColumn('A', cells);
      },
    ],
  ];
  for (const [name, apply] of broken) {
    it(`シナリオ: 読める保存場所がなければ、最新のリリースのバンドルを A に保存する（${name}と、読めない）`, () => {
      const { gas, ss } = ready();
      apply(gas);
      expect(inspectSlot(ss, 'A')).toBeNull();
    });
  }
});
