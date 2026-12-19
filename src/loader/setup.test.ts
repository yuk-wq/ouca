// 初期設定のうち、GAS を呼ばない判断（docs/to-be/spec/loader.md §14.3、§14.4、§14.7）。純粋関数だけをテストする。
// ローダーは src/server/ を取り込めないので、判定に含むタブの一覧は SETUP_CHECK_TABS として持ち、定義との一致を1か所で確認する。
import { describe, expect, it } from 'vitest';
import { TABS } from '../server/sheets/schema';
import type { ActivePointer } from './codec';
import {
  buildLinksHtml,
  classifySpreadsheet,
  decideActivePointer,
  escapeHtml,
  parseExecUrl,
  setupPartialText,
} from './setup';
import { SETUP_CHECK_TABS } from './setup-tabs';
import { LOADER_TEXTS } from './texts';

describe('シナリオ: 空のスプレッドシートに初期設定でタブがそろう（判定に含むタブの一覧）', () => {
  it('シナリオ: 空のスプレッドシートに初期設定でタブがそろう（SETUP_CHECK_TABS は、定義の inSetupCheck が true のタブの名前と、同じ集合）', () => {
    const fromDefinition = TABS.filter((t) => t.inSetupCheck).map((t) => t.name);
    expect([...SETUP_CHECK_TABS].sort()).toEqual([...fromDefinition].sort());
    expect(new Set(SETUP_CHECK_TABS).size).toBe(SETUP_CHECK_TABS.length);
  });

  it('シナリオ: 空のスプレッドシートに初期設定でタブがそろう（SETUP_CHECK_TABS は、定義の並びと同じ順）', () => {
    const fromDefinition = TABS.filter((t) => t.inSetupCheck).map((t) => t.name);
    expect([...SETUP_CHECK_TABS]).toEqual(fromDefinition);
  });
});

describe('シナリオ: タブの一部だけがあるときは、何もせずに止まる（スプレッドシートの形の判定）', () => {
  const all = [...SETUP_CHECK_TABS];
  const without = (...names: string[]) => all.filter((n) => !names.includes(n));

  const empty: [string, string[]][] = [
    ['既定の空のタブだけ', ['シート1']],
    ['タブの名前がない', []],
    ['_コード だけ', ['_コード']],
    ['_コード、_公開の履歴、_記録', ['_コード', '_公開の履歴', '_記録']],
    ['定義にないタブ「メモ」だけ', ['メモ']],
  ];
  for (const [name, tabs] of empty) {
    it(`シナリオ: 空のスプレッドシートに初期設定でタブがそろう（${name}は空）`, () => {
      expect(classifySpreadsheet(tabs)).toEqual({ shape: 'empty' });
    });
  }

  const copy: [string, string[]][] = [
    ['一覧のタブがすべて', all],
    ['一覧のタブがすべてで、_コード はない', all],
    ['一覧のタブがすべてと、定義にないタブ「メモ」', [...all, 'メモ']],
    [
      '一覧のタブがすべてと、_コード、_公開の履歴、_記録',
      [...all, '_コード', '_公開の履歴', '_記録'],
    ],
  ];
  for (const [name, tabs] of copy) {
    it(`シナリオ: テンプレートのコピーでは、稼働バンドルの指定だけが作られる（${name}はコピー）`, () => {
      expect(classifySpreadsheet(tabs)).toEqual({ shape: 'copy' });
    });
  }

  it('シナリオ: タブの一部だけがあるときは、何もせずに止まる（「項目」だけがない）', () => {
    expect(classifySpreadsheet(without('項目'))).toEqual({ shape: 'partial', missing: ['項目'] });
  });

  it('シナリオ: タブの一部だけがあるときは、何もせずに止まる（足りないタブは、定義の並びで返す）', () => {
    const result = classifySpreadsheet(without('DB', '豆'));
    expect(result).toEqual({ shape: 'partial', missing: ['豆', 'DB'] });
  });

  it('シナリオ: タブの一部だけがあるときは、何もせずに止まる（一覧の「豆」だけがあるときは、「豆」以外のすべてが足りない）', () => {
    expect(classifySpreadsheet(['豆'])).toEqual({
      shape: 'partial',
      missing: all.filter((n) => n !== '豆'),
    });
  });

  it('シナリオ: タブの一部だけがあるときは、何もせずに止まる（後のリリースで足したタブ、_公開の履歴、_記録、_コード がなくても、一部だけにはならない）', () => {
    const noOptional = TABS.filter((t) => !t.inSetupCheck).map((t) => t.name as string);
    expect(noOptional).toContain('_公開の履歴');
    expect(classifySpreadsheet(all.filter((n) => !noOptional.includes(n)))).toEqual({
      shape: 'copy',
    });
  });

  it('シナリオ: タブの一部だけがあるときは、何もせずに止まる（足りないタブを、「、」でつないだ固定の文にする）', () => {
    expect(setupPartialText(['項目', 'DB'])).toBe(
      '初期設定を止めました。次のタブがありません: 項目、DB。消したタブを元に戻してから、もう一度押してください。戻せないときは、開発者に連絡してください。',
    );
    expect(LOADER_TEXTS.setupPartial).toContain('{足りないタブ}');
  });
});

describe('稼働中の保存場所を決める順（純粋関数）', () => {
  type Slot = { id: string; version: string } | null;
  const slot = (id: string, version: string): Slot => ({ id, version });
  const ptr = (s: 'A' | 'B', id: string, prev: ActivePointer['prev'] = null): ActivePointer => ({
    slot: s,
    id,
    prev,
  });
  const decide = (property: ActivePointer | null, cell: ActivePointer | null, a: Slot, b: Slot) =>
    decideActivePointer({ property, cell, slots: { A: a, B: b } });

  it('シナリオ: スクリプトのプロパティとセルが違うとき、セルを直す（プロパティが読める保存場所を指していれば、そのまま。prev も変えない。B のほうが新しくても）', () => {
    const prev = { slot: 'B' as const, id: 'id-b' };
    const result = decide(
      ptr('A', 'id-a', prev),
      ptr('B', 'id-b'),
      slot('id-a', '1.0.0'),
      slot('id-b', '2.0.0'),
    );
    expect(result).toEqual({ from: 'property', pointer: ptr('A', 'id-a', prev) });
  });

  it('シナリオ: 稼働バンドルの指定がないとき、セルの指定が読める保存場所を指していれば、その保存場所にする（プロパティがなく、セルが B を指し、B が読める。A のほうが新しくても B。prev は null）', () => {
    const result = decide(null, ptr('B', 'id-b'), slot('id-a', '2.0.0'), slot('id-b', '1.0.0'));
    expect(result).toEqual({ from: 'cell', pointer: ptr('B', 'id-b') });
  });

  it('シナリオ: 稼働バンドルの指定がないとき、セルの指定が読める保存場所を指していれば、その保存場所にする（プロパティの id が見出しと違うときも、セルの指定が読めればセル）', () => {
    const result = decide(
      ptr('A', 'id-old'),
      ptr('B', 'id-b'),
      slot('id-a', '1.0.0'),
      slot('id-b', '1.0.0'),
    );
    expect(result).toEqual({ from: 'cell', pointer: ptr('B', 'id-b') });
  });

  it('シナリオ: セルの指定がないか読めないとき、読める保存場所のうちシステムのバージョンが新しい方にする（1.10.0 は 1.9.0 より新しい）', () => {
    const result = decide(null, null, slot('id-a', '1.9.0'), slot('id-b', '1.10.0'));
    expect(result).toEqual({ from: 'newest', pointer: ptr('B', 'id-b') });
  });

  it('シナリオ: セルの指定がないか読めないとき、読める保存場所のうちシステムのバージョンが新しい方にする（A のほうが新しければ A）', () => {
    expect(decide(null, null, slot('id-a', '2.0.0'), slot('id-b', '1.0.0')).pointer).toEqual(
      ptr('A', 'id-a'),
    );
  });

  it('シナリオ: セルの指定がないか読めないとき、読める保存場所のうちシステムのバージョンが新しい方にする（1.2 と 1.2.0 は同じなので A）', () => {
    expect(decide(null, null, slot('id-a', '1.2'), slot('id-b', '1.2.0')).pointer).toEqual(
      ptr('A', 'id-a'),
    );
    expect(decide(null, null, slot('id-a', '1.2.0'), slot('id-b', '1.2')).pointer).toEqual(
      ptr('A', 'id-a'),
    );
  });

  it('シナリオ: セルの指定がないか読めないとき、読める保存場所のうちシステムのバージョンが新しい方にする（セルの指定が読めない保存場所を指していれば、新しい方）', () => {
    const result = decide(null, ptr('B', 'id-b'), slot('id-a', '1.0.0'), null);
    expect(result).toEqual({ from: 'newest', pointer: ptr('A', 'id-a') });
  });

  it('シナリオ: セルの指定がないか読めないとき、読める保存場所のうちシステムのバージョンが新しい方にする（セルの id が見出しと違うときも、新しい方）', () => {
    const result = decide(null, ptr('B', 'id-other'), slot('id-a', '1.0.0'), slot('id-b', '1.1.0'));
    expect(result).toEqual({ from: 'newest', pointer: ptr('B', 'id-b') });
  });

  it('シナリオ: セルの指定がないか読めないとき、読める保存場所のうちシステムのバージョンが新しい方にする（プロパティの id が見出しと違い、セルもなければ、読める方の A）', () => {
    const result = decide(ptr('A', 'id-old'), null, slot('id-a', '1.0.0'), null);
    expect(result).toEqual({ from: 'newest', pointer: ptr('A', 'id-a') });
  });

  it('シナリオ: セルの指定がないか読めないとき、読める保存場所のうちシステムのバージョンが新しい方にする（字数が合わない A と読める B なら B）', () => {
    expect(decide(null, null, null, slot('id-b', '1.0.0')).pointer).toEqual(ptr('B', 'id-b'));
  });

  it('シナリオ: セルの指定がないか読めないとき、読める保存場所のうちシステムのバージョンが新しい方にする（形に合わないバージョンは、合うバージョンより古い）', () => {
    expect(decide(null, null, slot('id-a', 'v9.9.9'), slot('id-b', '0.0.1')).pointer).toEqual(
      ptr('B', 'id-b'),
    );
  });

  it('シナリオ: 読める保存場所がなければ、最新のリリースのバンドルを A に保存する（どちらも読めなければ取得する。指定は決まらない）', () => {
    expect(decide(null, null, null, null)).toEqual({ from: 'fetch', pointer: null });
    expect(decide(ptr('A', 'id-a'), ptr('B', 'id-b'), null, null)).toEqual({
      from: 'fetch',
      pointer: null,
    });
  });
});

describe('シナリオ: デプロイの後に押して /exec の URL を貼ると、管理画面と復旧用のページの2つの URL がダイアログに出る（URL の確認）', () => {
  const OK = 'https://script.google.com/macros/s/AKfycbx-_1/exec';

  it('シナリオ: デプロイの後に押して /exec の URL を貼ると、管理画面と復旧用のページの2つの URL がダイアログに出る（形に合う URL は、そのまま返る）', () => {
    expect(parseExecUrl(OK)).toEqual({ kind: 'ok', url: OK });
  });

  it('シナリオ: デプロイの後に押して /exec の URL を貼ると、管理画面と復旧用のページの2つの URL がダイアログに出る（前後の半角と全角の空白、改行を取り除く）', () => {
    expect(parseExecUrl(` 　${OK}　 \n`)).toEqual({ kind: 'ok', url: OK });
  });

  for (const blank of ['', ' ', '　', ' 　\n\t ']) {
    it(`シナリオ: デプロイがまだないときは、デプロイを作るよう案内する（${JSON.stringify(blank)} は空）`, () => {
      expect(parseExecUrl(blank)).toEqual({ kind: 'empty' });
    });
  }

  const invalid: [string, string][] = [
    ['末尾が /dev', 'https://script.google.com/macros/s/AKfycbx/dev'],
    ['クエリつき', 'https://script.google.com/macros/s/AKfycbx/exec?a=1'],
    ['ハッシュつき', 'https://script.google.com/macros/s/AKfycbx/exec#x'],
    ['末尾に /', 'https://script.google.com/macros/s/AKfycbx/exec/'],
    ['http', 'http://script.google.com/macros/s/AKfycbx/exec'],
    ['ID が空', 'https://script.google.com/macros/s//exec'],
    ['/u/0/ を含む', 'https://script.google.com/macros/u/0/s/AKfycbx/exec'],
    ['別のサイト', 'https://example.com/macros/s/AKfycbx/exec'],
    ['ドメインの後ろに別の文字', 'https://script.google.com.evil.example/macros/s/AKfycbx/exec'],
    ['ID に使えない文字', 'https://script.google.com/macros/s/AK fycbx/exec'],
    ['間に全角の空白', 'https://script.google.com/macros/s/AK　fycbx/exec'],
    ['2つ貼った', `${OK} ${OK}`],
    ['URL でない文字', 'デプロイしました'],
    ['/exec の前が s ではない', 'https://script.google.com/macros/d/AKfycbx/exec'],
  ];
  for (const [name, text] of invalid) {
    it(`シナリオ: 貼った URL の形が違うときは、URL を出さずに知らせる（${name}）`, () => {
      expect(parseExecUrl(text)).toEqual({ kind: 'invalid' });
    });
  }
});

describe('シナリオ: デプロイの後に押して /exec の URL を貼ると、管理画面と復旧用のページの2つの URL がダイアログに出る（リンクの画面）', () => {
  const URL = 'https://script.google.com/macros/s/AKfycbx-_1/exec';
  const anchors = (html: string) =>
    [...html.matchAll(/<a\b([^>]*)>/g)].map((m) => ({
      href: /\bhref="([^"]*)"/.exec(m[1]!)?.[1],
      target: /\btarget="([^"]*)"/.exec(m[1]!)?.[1],
      rel: /\brel="([^"]*)"/.exec(m[1]!)?.[1],
    }));

  it('シナリオ: デプロイの後に押して /exec の URL を貼ると、管理画面と復旧用のページの2つの URL がダイアログに出る（リンクは2つで、管理画面と復旧用のページの順。引数は page だけ）', () => {
    const links = anchors(buildLinksHtml(URL));
    expect(links.map((l) => l.href)).toEqual([`${URL}?page=admin`, `${URL}?page=recovery`]);
  });

  it('シナリオ: デプロイの後に押して /exec の URL を貼ると、管理画面と復旧用のページの2つの URL がダイアログに出る（リンクは新しいタブで開き、rel に noopener がある）', () => {
    for (const link of anchors(buildLinksHtml(URL))) {
      expect(link.target).toBe('_blank');
      expect(link.rel).toContain('noopener');
    }
  });

  it('シナリオ: デプロイの後に押して /exec の URL を貼ると、管理画面と復旧用のページの2つの URL がダイアログに出る（本文に、ブックマークの案内の文がある）', () => {
    expect(buildLinksHtml(URL)).toContain('ブックマーク');
  });

  it('シナリオ: デプロイの後に押して /exec の URL を貼ると、管理画面と復旧用のページの2つの URL がダイアログに出る（HTML の特別な文字は置き換えて入れる）', () => {
    const html = buildLinksHtml(`https://x/?a=1&b="2"<'>`);
    expect(html).not.toContain("<'>");
    expect(html).not.toContain('"2"');
    expect(html).toContain('&amp;');
  });

  it('シナリオ: デプロイの後に押して /exec の URL を貼ると、管理画面と復旧用のページの2つの URL がダイアログに出る（escapeHtml は & < > " \' を置き換え、ほかの文字は変えない）', () => {
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
    expect(escapeHtml('abc あ')).toBe('abc あ');
    expect(escapeHtml('&amp;')).toBe('&amp;amp;');
  });
});
