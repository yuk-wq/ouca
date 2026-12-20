import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error .mjs には型がない
import { checkRoot, collectTargets } from '../scripts/check-docs.mjs';
import {
  checkCitations,
  checkDuplicateHeadings,
  checkLinks,
  checkMissingPaths,
  checkSourceByName,
  checkUnsourcedLimits,
  GAS_SERVICES,
  parseSpikes,
  // @ts-expect-error .mjs には型がない
} from '../scripts/check-docs-refs.mjs';
import rules from '../scripts/doc-rules.json';

type V = { line: number; rule: string; message: string; file?: string };

const spikes = parseSpikes(
  [
    '## T1-3 シート',
    '### S10、S14 メール',
    '### S15〜S18 管理',
    '## T1-6 管理画面',
    '### A2 拒否',
    '',
  ].join('\n'),
);
const cite = (text: string): V[] =>
  checkCitations(text, { spikes, sourceIds: new Set(['cache-limit']) });

describe('unknown-spike の読み方（項目の並び）', () => {
  it('「T1-3 の S10、T1-6 の A2」の T1-6 を項目と読まず、A2 を T1-6 で照らす', () => {
    expect(cite('T1-3 の S10、T1-6 の A2')).toEqual([]);
    const vs = cite('T1-3 の S10、T1-6 の A9');
    expect(vs).toHaveLength(1);
    expect(vs[0]!.message).toContain('A9');
    expect(vs[0]!.message).toContain('T1-6');
  });
  it('節の後ろに括弧の説明があっても、「の」の前後に空白がなくても読む', () => {
    expect(cite('T1-3（シートの機能）の S10')).toEqual([]);
    expect(cite('T1-3（シートの機能）の S99').map((v) => v.rule)).toEqual(['unknown-spike']);
    expect(cite('T1-3のS10')).toEqual([]);
    const vs = cite('T1-3のS99');
    expect(vs).toHaveLength(1);
    expect(vs[0]!.message).toContain('S99');
  });
  it('「と」でつながる項目も照らす', () => {
    const vs = cite('T1-3 の S10 と S98');
    expect(vs).toHaveLength(1);
    expect(vs[0]!.message).toContain('S98');
    expect(cite('T1-3 の S99 と S98')).toHaveLength(2);
    expect(cite('T1-3 の S10 と S14')).toEqual([]);
  });
  it('「と」の後ろが項目でなければ読まない', () => {
    expect(cite('T1-3 の S10 と他の話')).toEqual([]);
    expect(cite('T1-3 の S10 と 設計')).toEqual([]);
  });
  it('範囲の誤りは、1 行で 1 件にまとめる', () => {
    const vs = cite('T1-3 の S1〜S99');
    expect(vs).toHaveLength(1);
    expect(vs[0]!.message).toContain('S1〜S99');
    expect(cite('T1-3 の S15〜S18')).toEqual([]);
    expect(cite('T1-3 の S15〜S19')).toHaveLength(1);
  });
});

describe('unknown-source の読み方の揺れ', () => {
  it('インラインのコードに入れた ID と、「資料: ID」も引用として読む', () => {
    for (const t of ['資料 `no-such`', '資料: no-such', '資料：no-such', '資料 `no-such` による']) {
      const vs = cite(t);
      expect(
        vs.map((v) => v.rule),
        t,
      ).toEqual(['unknown-source']);
      expect(vs[0]!.message).toContain('no-such');
    }
  });
  it('一覧にある ID は、どの書き方でも違反にならない', () => {
    for (const t of ['資料 `cache-limit`', '資料: cache-limit', '資料：cache-limit']) {
      expect(cite(t), t).toEqual([]);
    }
  });
  it('ID は「-」を1つ以上含むものに限る（小文字の英単語は ID と読まない）', () => {
    expect(cite('google.script.run の資料: form は…')).toEqual([]);
    expect(cite('資料 form を見る。資料 `nope`。資料：cache')).toEqual([]);
    expect(cite('資料: form-x').map((v) => v.rule)).toEqual(['unknown-source']);
    expect(cite('資料 a-b').map((v) => v.rule)).toEqual(['unknown-source']);
  });
  it('「資料:」の後ろが ID でなければ引用に読まない', () => {
    expect(cite('資料: 一覧を見る。資料: Nope')).toEqual([]);
  });
});

describe('broken-ref の読み方（同 §、節の名前）', () => {
  const docs: Record<string, string> = {
    'docs/to-be/design.md':
      '## 2. 構成\n### 7.3 画面\n本文に短い語がある。\n本文に十分に長い一文がここにある。\n',
    'docs/to-be/delivery-flow.md': '## 6. 流れ\n',
    'CLAUDE.md': '## テスト駆動\n## 判断の根拠\n',
    'docs/to-be/r.md': '## 2. ローダーの確認（V4〜V7）\n## 3. 名前(補足)\n## 4. 前（A）後\n',
  };
  const resolve = (p: string) => {
    for (const b of ['', 'docs/to-be/']) if (docs[b + p] !== undefined) return docs[b + p]!;
    return null;
  };
  const self = '## 1. 自分\n';
  const link = (t: string): V[] => checkLinks(t, { resolve, self });

  it('「同 §N」は直前のパスの文書を指す', () => {
    expect(link('`docs/to-be/design.md` §2、同 §7.3')).toEqual([]);
    const vs = link('`docs/to-be/design.md` §2。同 §99');
    expect(vs).toHaveLength(1);
    expect(vs[0]!.message).toContain('design.md');
    expect(link('設計書 §2 と同 §7.3')).toEqual([]);
  });
  it('「同 §N」は、前に参照がなければその文書自身を指す', () => {
    expect(link('同 §1')).toEqual([]);
    expect(link('同 §9')).toHaveLength(1);
  });
  it('「A」「B」の並びをすべて照らす', () => {
    expect(link('`CLAUDE.md` の「テスト駆動」「判断の根拠」')).toEqual([]);
    const vs = link('`CLAUDE.md` の「テスト駆動」「ない節」「もう一つない節」');
    expect(vs).toHaveLength(2);
    expect(vs[0]!.message).toContain('ない節');
    expect(vs[1]!.message).toContain('もう一つない節');
  });
  it('本文の部分一致で通すのは、引いた文が 10 字以上のときだけ', () => {
    // 見出しにはなく、本文の中にだけある
    expect(link('`design.md` の「短い語」')).toHaveLength(1);
    expect(link('`design.md` の「十分に長い一文がここにある」')).toEqual([]);
    expect(link('`design.md` の「十分に長い一文がここ」')).toEqual([]); // 10 字ちょうど
    expect(link('`design.md` の「十分に長い一文がこ」')).toHaveLength(1); // 9 字
  });
  it('見出しの末尾の括弧書きを除いた文との完全一致も通る', () => {
    expect(link('`r.md` の「ローダーの確認」')).toEqual([]);
    expect(link('`r.md` の「ローダーの確認（V4〜V7）」')).toEqual([]);
    expect(link('`r.md` の「名前」')).toEqual([]);
    expect(link('`r.md` の「ローダー」')).toHaveLength(1); // 一部だけでは一致にしない
    expect(link('`r.md` の「前後」')).toHaveLength(1); // 括弧は末尾のものだけ除く
  });
  it('見出しとの完全な一致は、短くても通る（番号を除いた見出しの文でもよい）', () => {
    expect(link('`CLAUDE.md` の「テスト駆動」')).toEqual([]);
    expect(link('`design.md` の「画面」')).toEqual([]); // 「### 7.3 画面」
    expect(link('`design.md` の「面」')).toHaveLength(1); // 一部だけでは一致にしない
    expect(link('`design.md` の「7.3 画面」')).toEqual([]);
  });
});

describe('duplicate-heading', () => {
  it('同じファイルに同じ階層と文の見出しが 2 つあれば、後ろの行が違反になる', () => {
    const vs = checkDuplicateHeadings('## 判断の根拠\n本文\n## 別\n## 判断の根拠\n') as V[];
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ line: 4, rule: 'duplicate-heading' });
    expect(vs[0]!.message).toContain('1');
  });
  it('階層が違えば、重ならない', () => {
    expect(checkDuplicateHeadings('## 判断の根拠\n### 判断の根拠\n')).toEqual([]);
  });
  it('末尾の空白の違いは同じ見出しとして数える', () => {
    expect(checkDuplicateHeadings('## 判断の根拠\n## 判断の根拠  \n')).toHaveLength(1);
  });
  it('コードブロックの中の見出しは数えない', () => {
    expect(checkDuplicateHeadings('## 判断の根拠\n```\n## 判断の根拠\n```\n')).toEqual([]);
  });
  it('3 つあれば、2 つ目と 3 つ目が違反になる', () => {
    expect(checkDuplicateHeadings('# a\n# a\n# a\n')).toHaveLength(2);
  });
});

describe('source-by-name', () => {
  const sbn = (t: string): V[] => checkSourceByName(t);
  it('「資料」の列のセルに「資料 <ID>」がなければ違反になる', () => {
    const table = (cell: string) => `| 項目 | 資料 |\n| --- | --- |\n| a | ${cell} |\n`;
    const vs = sbn(table('公式のページ'));
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ line: 3, rule: 'source-by-name' });
    expect(sbn(table('資料 cache-limit'))).toEqual([]);
    expect(sbn(table('未確認'))).toEqual([]);
    expect(sbn(table('未確認（資料にない）'))).toEqual([]);
  });
  it('「資料」の列がない表は見ない', () => {
    expect(sbn('| 項目 | 備考 |\n| --- | --- |\n| a | 公式のページ |\n')).toEqual([]);
  });
  it('Class 名で書いた行に「資料 <ID>」も「未確認」もなければ違反になる', () => {
    expect(sbn('Class CacheService の上限は 100KB')).toHaveLength(1);
    expect(sbn('Class CacheService の上限は 100KB（資料 cache-limit）')).toEqual([]);
    expect(sbn('Class CacheService の上限は 未確認')).toEqual([]);
    expect(sbn('class cacheService と書く')).toEqual([]);
  });
  it('「〜の資料」「資料（…）」で書いた行も同じ', () => {
    expect(sbn('公式の資料に書いてある')).toHaveLength(1);
    expect(sbn('資料（公式）に書いてある')).toHaveLength(1);
    expect(sbn('公式の資料に書いてある。資料 cache-limit')).toEqual([]);
    expect(sbn('公式の資料に書いてあるが、未確認')).toEqual([]);
  });
  it('見出しの行は見ない', () => {
    expect(sbn('### 10.2 資料にある（Google の公式の資料）')).toEqual([]);
    expect(sbn('## Class CacheService')).toEqual([]);
    expect(sbn('本文は公式の資料にある\n### 見出しは公式の資料')).toHaveLength(1);
  });
  it('「資料」だけの語と、コードブロックの中は見ない', () => {
    expect(sbn('資料集を作る。資料の一覧を見る')).toEqual([]);
    expect(sbn('```\nClass CacheService\n公式の資料\n```')).toEqual([]);
  });
});

describe('missing-path', () => {
  const existing = new Set([
    'src',
    'src/server',
    'src/server/main.ts',
    'docs',
    'docs/to-be',
    'test',
  ]);
  const exists = (p: string) => existing.has(p.replace(/\/$/, ''));
  const mp = (t: string): V[] => checkMissingPaths(t, { exists });
  it('実在しないパスのインラインのコードは違反になり、パスが出る', () => {
    const vs = mp('a\n`src/server/nope.ts` を見る');
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ line: 2, rule: 'missing-path' });
    expect(vs[0]!.message).toContain('src/server/nope.ts');
  });
  it('実在するパス、フォルダ（末尾の /）は違反にならない', () => {
    expect(mp('`src/server/main.ts` と `src/server/`')).toEqual([]);
  });
  it('glob と <名前> は、その手前のフォルダが実在すればよい', () => {
    expect(mp('`src/server/*.ts` と `test/<名前>.test.ts` と `src/**/x.ts`')).toEqual([]);
    expect(mp('`src/nope/*.ts`')).toHaveLength(1);
    expect(mp('`docs/nope/<名前>.ts`')).toHaveLength(1);
  });
  it('対象の先頭のパス以外、空白を含むコード、コードブロックの中は見ない', () => {
    expect(mp('`npm run build` と `README.md` と `src/nope.ts を足す`')).toEqual([]);
    expect(mp('```\n`src/nope.ts`\nsrc/nope.ts\n```')).toEqual([]);
    expect(mp('src/nope.ts（コードにしていない）')).toEqual([]);
  });
  it('onlySection を渡すと、その番号の節の中だけを見る', () => {
    const text =
      '## 1. 方針\n`src/nope.ts`\n### 1.1 小\n`src/nope2.ts`\n## 2. 予定\n`src/nope3.ts`\n';
    const vs = checkMissingPaths(text, { exists, onlySection: '1' }) as V[];
    expect(vs.map((v) => v.line)).toEqual([2, 4]);
    expect(checkMissingPaths(text, { exists })).toHaveLength(3);
    expect(checkMissingPaths(text, { exists, onlySection: '3' })).toEqual([]);
  });
  it('scripts、test、docs、.claude、.github で始まるものも見る', () => {
    expect(
      mp('`scripts/x.mjs` `test/x.ts` `docs/x.md` `.claude/x.md` `.github/x.md`'),
    ).toHaveLength(5);
  });
});

describe('npm run check:docs への組み込み（仮のリポジトリ、追加分）', () => {
  const EMPTY =
    '## 一覧\n\n| ID | 資料と節 | URL | 取得日 | 原文 | 主張 |\n| --- | --- | --- | --- | --- | --- |\n';
  const make = (files: Record<string, string>) => {
    const root = mkdtempSync(join(tmpdir(), 'ouca-harness-'));
    const all = { 'docs/to-be/sources.md': EMPTY, 'docs/to-be/spikes.md': '', ...files };
    for (const [p, t] of Object.entries(all)) {
      mkdirSync(dirname(join(root, p)), { recursive: true });
      writeFileSync(join(root, p), t);
    }
    return root;
  };
  const run = (files: Record<string, string>) => checkRoot(make(files), rules) as V[];

  it('sources.md も書き方の確認の対象に入る', () => {
    const root = make({});
    const files: string[] = collectTargets(root).map((p: string) => p.replace(root + '/', ''));
    expect(files).toContain('docs/to-be/sources.md');
    const row =
      '| a-b | 節 | https://developers.google.com/x | 2026-12-10 | The maximum size is 100KB. | Oka は使わない |';
    const vs = run({ 'docs/to-be/sources.md': `${EMPTY}${row}\n` });
    expect(vs.map((v) => [v.file, v.rule])).toEqual([['docs/to-be/sources.md', 'word']]);
  });
  it('source-by-name は design.md と spec/ だけに働く', () => {
    const vs = run({
      'docs/to-be/design.md': '## 1. 設計\nClass CacheService の上限\n',
      'docs/to-be/spec/x.md': '## 1. 仕様\n公式の資料にある\n',
      'docs/to-be/work-plan.md': '## 1. 計画\nClass CacheService の上限\n',
      'README.md': 'Class CacheService の上限\n',
    });
    expect(
      vs
        .filter((v) => v.rule === 'source-by-name')
        .map((v) => v.file)
        .sort(),
    ).toEqual(['docs/to-be/design.md', 'docs/to-be/spec/x.md']);
  });
  it('missing-path と duplicate-heading は作業の決まりの文書だけに働く', () => {
    const vs = run({
      'CLAUDE.md': '## 判断の根拠\n`src/nope.ts`\n## 判断の根拠\n',
      'docs/to-be/design.md': '## 1. 設計\n`src/nope.ts`\n## 1. 設計\n',
    });
    expect(vs.map((v) => [v.file, v.rule]).sort()).toEqual([
      ['CLAUDE.md', 'duplicate-heading'],
      ['CLAUDE.md', 'missing-path'],
    ]);
  });
  it('work-plan.md の missing-path は §1 の中だけに働き、duplicate-heading は全体に働く', () => {
    const vs = run({
      'docs/to-be/work-plan.md':
        '## 1. 方針\n`src/nope.ts`\n## 2. 予定\n`src/nope2.ts`\n## 3. 別\n## 3. 別\n',
    });
    expect(vs.map((v) => [v.rule, v.line]).sort()).toEqual([
      ['duplicate-heading', 6],
      ['missing-path', 2],
    ]);
  });
});

describe('unsourced-limit', () => {
  const ul = (t: string): V[] => checkUnsourcedLimits(t);
  const units = ['通', '回', '件', 'KB', 'MB', '秒', '分', '時間', '字'];
  it('GAS のサービス名と数と単位が同じ行にあり、根拠がなければ違反になる', () => {
    const vs = ul('a\n`MailApp` は 1 日に 100 通まで送れる');
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ line: 2, rule: 'unsourced-limit' });
    expect(vs[0]!.message).toContain('MailApp');
  });
  it('一覧のどのサービス名でも違反になる', () => {
    expect(GAS_SERVICES.length).toBeGreaterThan(0);
    for (const name of GAS_SERVICES as string[]) {
      expect(ul(`${name} は 5 回まで`), name).toHaveLength(1);
    }
  });
  it('どの単位でも違反になる（数と単位の間の空白はあってもなくてもよい）', () => {
    for (const u of units) {
      expect(ul(`CacheService の上限は 100${u}`), u).toHaveLength(1);
      expect(ul(`CacheService の上限は 100 ${u}`), u).toHaveLength(1);
    }
  });
  it('漢数字の位を含む数（5万字、4万5千字、1万件）も数として読む', () => {
    for (const n of ['5万字', '4万5千字', '1万件', '3千件', '2百字', '１万字', '5 万字']) {
      expect(ul(`SpreadsheetApp のセルは ${n} まで`), n).toHaveLength(1);
    }
    expect(ul('SpreadsheetApp のセルは 万字 まで')).toEqual([]); // 数がない
    expect(ul('SpreadsheetApp のセルは 5万日 まで')).toEqual([]); // 単位が対象外
  });
  it('「資料 <ID>」、spikes.md の項目の引用、「未確認」のどれかがあれば違反にならない', () => {
    expect(ul('CacheService の値は 100KB まで（資料 cache-limit）')).toEqual([]);
    expect(ul('CacheService の値は 100KB まで（T1-3 の S12）')).toEqual([]);
    expect(ul('CacheService の値は 100KB まで（読み込み方式 2）')).toEqual([]);
    expect(ul('CacheService の値は 100KB まで。上限は未確認')).toEqual([]);
  });
  it('サービス名か、数と単位のどちらかだけなら違反にならない', () => {
    expect(ul('CacheService に値を入れる')).toEqual([]);
    expect(ul('注文は 100 件まで')).toEqual([]);
    expect(ul('CacheService の期限は 2 日')).toEqual([]); // 日は対象の単位ではない
    expect(ul('CacheServiceX は 100 件')).toEqual([]); // サービス名の一部ではない
    expect(ul('数字だけの 100 と CacheService')).toEqual([]);
  });
  it('上限を言う言葉（まで、以内、以下の直後、上限、最大、最長、最小）があるときだけ違反にする', () => {
    expect(ul('CacheService の値は 100KB まで')).toHaveLength(1);
    expect(ul('CacheService の値は 100KB以内')).toHaveLength(1);
    expect(ul('CacheService の値は 100 KB 以下')).toHaveLength(1);
    expect(ul('MailApp は1日100通が上限')).toHaveLength(1);
    expect(ul('MailApp の最大は 100 通')).toHaveLength(1);
    expect(ul('CacheService の最長は 6時間')).toHaveLength(1);
    expect(ul('MailApp の最小は 1 通')).toHaveLength(1);
  });
  it('プロジェクトが自分で決めた数（上限を言う言葉がないもの）は違反にしない', () => {
    expect(ul('| PropertiesService のテストダブル | どの値も 200 字に収まる |')).toEqual([]);
    expect(ul('PropertiesService の値はどれも 200 字に収まる')).toEqual([]);
    expect(ul('CacheService に6時間置く')).toEqual([]);
    expect(ul('MailApp で 3 通送る')).toEqual([]);
  });
  it('サービス名の前に英数字や _ が続くものは、サービス名と読まない', () => {
    expect(ul('myMailApp は 5 回まで')).toEqual([]);
    expect(ul('_MailApp は 5 回まで')).toEqual([]);
    expect(ul('1MailApp は 5 回まで')).toEqual([]);
    expect(ul('の MailApp は 5 回まで')).toHaveLength(1);
  });
  it('表の行は対象にする', () => {
    const vs = ul('| 項目 | 値 |\n| --- | --- |\n| MailApp | 100 通まで |\n');
    expect(vs.map((v) => v.line)).toEqual([3]);
  });
  it('コードブロックと見出しは対象にしない', () => {
    expect(ul('```\nMailApp 100 通\n```')).toEqual([]);
    expect(ul('### MailApp の 100 通')).toEqual([]);
    expect(ul('本文 MailApp の 100 通まで\n### MailApp の 100 通まで')).toHaveLength(1);
  });
  it('npm run check:docs では design.md と spec/ だけに働く', () => {
    const root = mkdtempSync(join(tmpdir(), 'ouca-ul-'));
    const sources =
      '## 一覧\n\n| ID | 資料と節 | URL | 取得日 | 原文 | 主張 |\n| --- | --- | --- | --- | --- | --- |\n';
    const files: Record<string, string> = {
      'docs/to-be/sources.md': sources,
      'docs/to-be/spikes.md': '',
      'docs/to-be/design.md': '## 1. 設計\nMailApp は 100 通まで\n',
      'docs/to-be/spec/x.md': '## 1. 仕様\nMailApp は 100 通まで\n',
      'docs/to-be/work-plan.md': '## 1. 計画\nMailApp は 100 通まで\n',
      'README.md': 'MailApp は 100 通まで\n',
    };
    for (const [p, t] of Object.entries(files)) {
      mkdirSync(dirname(join(root, p)), { recursive: true });
      writeFileSync(join(root, p), t);
    }
    const vs = checkRoot(root, rules) as V[];
    expect(
      vs
        .filter((v) => v.rule === 'unsourced-limit')
        .map((v) => v.file)
        .sort(),
    ).toEqual(['docs/to-be/design.md', 'docs/to-be/spec/x.md']);
  });
});
