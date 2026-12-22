// 「メニューを公開」（T4-2。#27）。公開時の検証エラー・メモ・境界値のテスト（publish.test.ts から分割）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HISTORY,
  PUBLISHED_DATA,
  beanId,
  bookWith,
  cellOf,
  columnOfHeader,
  eightBeans,
} from '../../../test/helpers/publish-book';
import {
  ITEM,
  patch,
  setSetting,
  setValues,
  withValues,
} from '../../../test/helpers/menu-fixtures';
import {
  catalogOf,
  emptyBeanId,
  expectedErrors,
  lines,
  publish,
  ss,
} from '../../../test/helpers/publish-ops';
import type { MenuSheets } from '../../shared/menu/types';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('シナリオ: 誤りがあれば公開せず、場所つきで知らされる', () => {
  const kenyaRoastEmpty = () => {
    const sheets = eightBeans();
    setValues(sheets, 5, { [ITEM.acid]: 3 });
    return sheets;
  };
  const previous = [
    ['前回のメニュー', '前回のバージョン', '2026-01-01T00:00:00+09:00', '{"notifyEmail":""}'],
  ];
  const message = '豆 5行目『ケニア』焙煎度が空です';

  it('豆の表の5行目「ケニア」の焙煎度が空: ダイアログに見出しと「豆 5行目『ケニア』焙煎度が空です」が1行で出る', () => {
    const gas = bookWith(kenyaRoastEmpty());
    publish();
    expect(gas.alerts).toHaveLength(1);
    expect(lines(gas.alerts[0])[0]).toBe(
      '公開できませんでした。誤りが1件あります。直してから、もう一度公開してください。',
    );
    expect(lines(gas.alerts[0])).toContain(message);
    expect(gas.toasts).toEqual([]);
  });

  it('該当のセル（豆タブの「項目の値」の列の5行目）に、「OUCA: 」を付けたメモが付く', () => {
    const gas = bookWith(kenyaRoastEmpty());
    publish();
    expect(gas.tab('豆')!.note(5, columnOfHeader(gas, '豆', '項目の値'))).toBe(`OUCA: ${message}`);
  });

  it('`_公開データ` は変わらず、履歴も記録も足されず、ロックも取らず、キャッシュも置かない', () => {
    const gas = bookWith(kenyaRoastEmpty(), { published: previous });
    publish();
    expect(gas.tab(PUBLISHED_DATA)!.displayRow(1, 4)).toEqual(previous[0]);
    expect(gas.tab(PUBLISHED_DATA)!.lastRow()).toBe(1);
    expect(gas.tab(HISTORY)!.lastRow()).toBe(1);
    expect(gas.writtenValues).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
    expect(gas.cachePuts).toEqual([]);
  });

  it('ID が空の行があっても、誤りがあるときは ID をシートに書かない', () => {
    const sheets = kenyaRoastEmpty();
    emptyBeanId(sheets, [3]);
    const gas = bookWith(sheets);
    publish();
    expect(cellOf(gas, '豆', 3, columnOfHeader(gas, '豆', 'ID'))).toBe('');
  });

  it('前回の公開で付いた「OUCA:」のメモは、誤りがなければ公開の前に消え、オーナーが付けたメモは消えない', () => {
    const gas = bookWith(eightBeans());
    const sheet = ss().getSheetByName('豆')!;
    sheet.getRange(2, 2, 1, 2).setNotes([['OUCA: 豆 2行目 前回の誤り', '来週入荷']]);
    publish();
    expect(gas.toasts).toEqual(['8種類を公開しました']);
    expect(gas.tab('豆')!.note(2, 2)).toBe('');
    expect(gas.tab('豆')!.note(2, 3)).toBe('来週入荷');
  });

  it('誤りを直して公開し直すと、前の誤りのメモが残らず、公開される', () => {
    const gas = bookWith(kenyaRoastEmpty());
    publish();
    const col = columnOfHeader(gas, '豆', '項目の値');
    expect(gas.tab('豆')!.note(5, col)).not.toBe('');
    ss()
      .getSheetByName('豆')!
      .getRange(5, col)
      .setValue(JSON.stringify(withValues({})));
    gas.resetRecords();
    publish();
    expect(gas.tab('豆')!.note(5, col)).toBe('');
    expect(gas.toasts).toEqual(['8種類を公開しました']);
  });

  it('オーナーが同じセルにメモを付けているときは、そのメモを書き換えず、誤りはダイアログにだけ出す', () => {
    const gas = bookWith(kenyaRoastEmpty());
    const col = columnOfHeader(gas, '豆', '項目の値');
    ss()
      .getSheetByName('豆')!
      .getRange(5, col)
      .setNotes([['来週入荷']]);
    publish();
    expect(gas.tab('豆')!.note(5, col)).toBe('来週入荷');
    expect(lines(gas.alerts[0])).toContain(message);
  });

  it('同じセルに複数の誤りがあるときは、1つのメモに文言を改行で並べ、「OUCA: 」は先頭にだけ付く', () => {
    const sheets = eightBeans();
    setValues(sheets, 5, {});
    const errors = expectedErrors(sheets).filter((e) => e.places.some((p) => p.row === 5));
    expect(errors.length).toBeGreaterThan(1);
    const gas = bookWith(sheets);
    publish();
    const note = gas.tab('豆')!.note(5, columnOfHeader(gas, '豆', '項目の値'));
    expect(note).toBe(`OUCA: ${errors.map((e) => e.message).join('\n')}`);
  });

  it('タブ全体の誤り（表示中の豆が0件）は、メモを付けずにダイアログにだけ出す', () => {
    const sheets = eightBeans();
    for (const row of sheets.products.rows) row.visible = false;
    const gas = bookWith(sheets);
    publish();
    expect(lines(gas.alerts[0])).toContain('表示中の豆が0件です');
    const snapshot = gas.snapshot() as unknown as { tabs: { notes: unknown[] }[] };
    expect(snapshot.tabs.every((t) => t.notes.length === 0)).toBe(true);
  });

  it('誤りが60件あるときも、上限を設けずに、60件すべてを1件1行で出す', () => {
    const sheets = eightBeans();
    const template = sheets.products.rows[0]!;
    sheets.products = {
      rows: Array.from({ length: 60 }, (_, i) => ({
        ...template,
        id: beanId(i + 1),
        name: `豆${i + 1}`,
        category: '',
      })),
      rowNumbers: Array.from({ length: 60 }, (_, i) => i + 2),
    };
    const errors = expectedErrors(sheets);
    expect(errors).toHaveLength(60);
    const gas = bookWith(sheets);
    publish();
    expect(lines(gas.alerts[0])[0]).toContain('誤りが60件あります');
    for (const e of errors) expect(lines(gas.alerts[0])).toContain(e.message);
  });
});

describe('シナリオ: 誤りが複数あれば一覧で知らされる', () => {
  it('5行目の焙煎度が空で、7行目の名前が空: 2件の誤りが、ダイアログに1件1行で出て、それぞれのセルにメモが付く', () => {
    const sheets = eightBeans();
    setValues(sheets, 5, { [ITEM.acid]: 3 });
    patch(sheets.products, 7, { name: '' });
    expect(expectedErrors(sheets)).toHaveLength(2);
    const gas = bookWith(sheets);
    publish();
    expect(lines(gas.alerts[0])[0]).toContain('誤りが2件あります');
    expect(lines(gas.alerts[0])).toContain('豆 5行目『ケニア』焙煎度が空です');
    expect(lines(gas.alerts[0])).toContain('豆 7行目 名前が空です');
    expect(gas.tab('豆')!.note(5, columnOfHeader(gas, '豆', '項目の値'))).toBe(
      'OUCA: 豆 5行目『ケニア』焙煎度が空です',
    );
    expect(gas.tab('豆')!.note(7, columnOfHeader(gas, '豆', '名前'))).toBe(
      'OUCA: 豆 7行目 名前が空です',
    );
  });
});

describe('シナリオアウトライン: 検証が誤りとして止める内容', () => {
  const examples: [string, (s: MenuSheets) => void][] = [
    ['豆の名前が空', (s) => patch(s.products, 5, { name: '' })],
    ['カテゴリがカテゴリタブにない名前', (s) => patch(s.products, 5, { category: '存在しない' })],
    [
      '焙煎度が 1〜7 の範囲外（段階の数 7 に対して 8）',
      (s) => setValues(s, 5, withValues({ [ITEM.roast]: 8 })),
    ],
    ['焙煎度が 1〜7 の範囲外（0）', (s) => setValues(s, 5, withValues({ [ITEM.roast]: 0 }))],
    ['豆の名前が重複している', (s) => patch(s.products, 6, { name: 'ケニア' })],
    [
      '段階評価の項目を絞り込みに使っているが区分けがない',
      (s) => {
        s.bands = { rows: [], rowNumbers: [] };
      },
    ],
    ['並べ替えの対象が、段階評価の項目でない', (s) => patch(s.sorts, 3, { target: '産地' })],
    [
      '表示中の豆が0件',
      (s) => {
        for (const r of s.products.rows) r.visible = false;
      },
    ],
    [
      '受け取り方法が0件',
      (s) => {
        for (const r of s.deliveries.rows) r.enabled = false;
      },
    ],
    [
      '使う並べ替えが0件',
      (s) => {
        for (const r of s.sorts.rows) r.enabled = false;
      },
    ],
    ['1種類の最小g が 1種類の上限g より大きい', (s) => setSetting(s, '1種類の最小g', 400)],
    ['合計の上限g が 1種類の最小g より小さい', (s) => setSetting(s, '合計の上限g', 50)],
    ['取扱終了の豆が表示になっている', (s) => patch(s.products, 5, { discontinued: true })],
    [
      '取扱終了にしていない豆が、取扱終了のカテゴリを使っている',
      (s) => patch(s.products, 5, { category: 'LIMITED' }),
    ],
    ['同じタブの ID が重なっている', (s) => patch(s.products, 6, { id: beanId(4) })],
    [
      '複数選択の項目の値に、候補にない値がある',
      (s) => setValues(s, 5, withValues({ [ITEM.taste]: ['存在しない味'] })),
    ],
  ];

  for (const [state, mutate] of examples) {
    it(`${state}: メニュー OUCA の公開が止まり、_公開データが変わらず、ダイアログに誤りが出る`, () => {
      const sheets = eightBeans();
      mutate(sheets);
      const errors = expectedErrors(sheets);
      expect(errors.length, '例の状態が、検証の誤りになっていない').toBeGreaterThan(0);
      const gas = bookWith(sheets);
      publish();
      expect(gas.tab(PUBLISHED_DATA)!.lastRow()).toBe(0);
      expect(gas.tab(HISTORY)!.lastRow()).toBe(1);
      expect(gas.toasts).toEqual([]);
      expect(gas.alerts).toHaveLength(1);
      expect(lines(gas.alerts[0])[0]).toContain(`誤りが${errors.length}件あります`);
      for (const e of errors) expect(lines(gas.alerts[0])).toContain(e.message);
    });
  }
});

describe('シナリオ: 段階の値が範囲の端ちょうどなら誤りにならない', () => {
  it('焙煎度の段階の数が 7 で、ある豆が 1、別の豆が 7: 焙煎度の誤りは出ず、公開される', () => {
    const sheets = eightBeans();
    setValues(sheets, 2, withValues({ [ITEM.roast]: 1 }));
    setValues(sheets, 5, withValues({ [ITEM.roast]: 7 }));
    expect(expectedErrors(sheets)).toEqual([]);
    const gas = bookWith(sheets);
    publish();
    expect(gas.alerts).toEqual([]);
    expect(gas.toasts).toEqual(['8種類を公開しました']);
    const roasts = catalogOf(gas).products.map((p) => p.values['焙煎度']);
    expect(roasts[0]).toBe(1);
    expect(roasts[3]).toBe(7);
  });
});
