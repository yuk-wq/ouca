import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error .mjs には型がない
import { checkRoot, checkText, collectTargets } from '../scripts/check-docs.mjs';
import rules from '../scripts/doc-rules.json';

type V = { line: number; rule: string; message: string; replace?: string };
const check = (text: string, opts: Record<string, unknown> = {}): V[] =>
  checkText(text, { kind: 'joutai', rules, ...opts });
const ruleIds = (text: string, opts: Record<string, unknown> = {}) =>
  check(text, opts).map((v) => v.rule);

describe('使わない語の一覧', () => {
  it('各項目が word、replace、note を持つ', () => {
    for (const r of rules as Record<string, unknown>[]) {
      expect(typeof r.word).toBe('string');
      expect(typeof r.replace).toBe('string');
      expect(typeof r.note).toBe('string');
    }
  });
});

describe('「確認る」「確認た」の誤字', () => {
  it('「する」「し」が抜けた形は違反になる', () => {
    for (const text of ['設定を確認る。', '設定を確認た。']) {
      expect(ruleIds(text), text).toContain('word');
    }
  });
  it('「確認する」「確認した」「確認ための」と、「確認」だけの文は違反にならない', () => {
    for (const text of ['設定を確認する。', '設定を確認した。', '設定の確認ため', '確認']) {
      expect(ruleIds(text), text).not.toContain('word');
    }
  });
});

describe('用語集の「使わない語」の表と一覧', () => {
  const glossary = readFileSync(resolve(import.meta.dirname, '../docs/to-be/glossary.md'), 'utf8');
  const section = glossary.split('\n').filter((l) => l.startsWith('|'));
  const start = section.findIndex((l) => l.startsWith('| 使わない語 '));
  const cells = section
    .slice(start + 2)
    .map((l) => l.split('|')[1]!.trim())
    .slice(
      0,
      section.slice(start + 2).findIndex((l) => l.startsWith('| 用語 ')),
    );
  const rows = cells.length > 0 ? cells : [];
  // 表の語から、一覧の word への対応（表の語が複数の言い方を含むもの）
  const wordsOf: Record<string, string[]> = {
    '豆とカテゴリの区分としての「使わない」': ['使わない（区分）'],
    '項目の種類としての「段階」「分類」「はい・いいえ」': ['項目の種類の言い方'],
    '持ち主の確かめ、守り': ['持ち主', '守り'],
    '確かめる、確かめ': ['確かめ'],
    '人を指す「ユーザー」': ['ユーザー'],
    '「実装役」': ['実装役'],
    '下書きの印など、造語として使う「印」': ['下書きの印'],
  };
  // 一覧にだけあり、表に載せない語
  const onlyInRules = new Set([
    'Oka',
    'Yu',
    'デザイン担当',
    '所有者',
    '利用者',
    '稼働先設定',
    '定期実行入口',
    'アプリのバージョン',
    'まとめた確認の回',
    '使用中の保存場所',
    '稼働している保存場所',
    '版',
    '確認る・確認た',
  ]);
  const words = new Set((rules as { word: string }[]).map((r) => r.word));

  it('表を読み取れる', () => {
    expect(rows.length).toBeGreaterThan(10);
  });
  it('表の各行の語が一覧にある', () => {
    for (const cell of rows) {
      for (const w of wordsOf[cell] ?? [cell]) {
        expect(words.has(w), `「${w}」が一覧にない`).toBe(true);
      }
    }
  });
  it('一覧の各語が、表にあるか、表に載せない語の一覧にある', () => {
    const inTable = new Set(rows.flatMap((c) => wordsOf[c] ?? [c]));
    for (const w of words) {
      expect(inTable.has(w) || onlyInRules.has(w), `「${w}」が表にも許す一覧にもない`).toBe(true);
    }
  });
});

// #261
describe('豆とカテゴリの区分としての「使わない」', () => {
  it('シナリオ: 旧い区分の語を書くと、点検が削除への言い換えを出す', () => {
    for (const text of ['豆を「使わない」にする', '豆の区分は使わない']) {
      const v = check(`${text}\n`);
      expect(v, text).toHaveLength(1);
      expect(v[0]!.replace).toContain('豆の削除');
      expect(v[0]!.replace).toContain('カテゴリの削除');
      expect(`${v[0]!.replace}${v[0]!.message}`).not.toContain('取扱終了');
    }
  });
  it('シナリオ: 用語集の置き換えの表と、点検が出す置き換え先がそろっている', () => {
    const glossary = readFileSync(
      resolve(import.meta.dirname, '../docs/to-be/glossary.md'),
      'utf8',
    );
    const row = glossary
      .split('\n')
      .find((l) => l.startsWith('| 豆とカテゴリの区分としての「使わない」 |'));
    const rule = rules.find((r) => r.word === '使わない（区分）');
    expect(rule).toBeDefined();
    expect(row?.split('|')[2]!.trim()).toBe(rule!.replace);
  });
});

describe('ダッシュ記号', () => {
  it.each(['—', '―', '──'])('「%s」を見つけ、行と理由を出す', (d) => {
    const v = check(`一行目\n前${d}後\n`);
    expect(v).toHaveLength(1);
    expect(v[0]!.rule).toBe('dash');
    expect(v[0]!.line).toBe(2);
    expect(v[0]!.message).not.toBe('');
  });
  it('長音記号やハイフンは違反にしない', () => {
    expect(check('サーバー - 説明 ー\n')).toEqual([]);
  });
  it('コードブロックの中は違反にしない', () => {
    expect(check('```\n┌──┐\n```\n')).toEqual([]);
  });
});

describe('コードブロックの開始と終了の記号', () => {
  it('``` で開いたブロックは ~~~ で閉じない', () => {
    expect(check('```\n~~~\n前―後\n```\n')).toEqual([]);
  });
  it('~~~ で開いたブロックは ``` で閉じない', () => {
    const v = check('~~~\n```\n前―後\n~~~\n後―前\n');
    expect(v.map((x) => [x.rule, x.line])).toEqual([['dash', 5]]);
  });
  it('閉じていないブロックは、開いた行を違反にする', () => {
    const v = check('本文\n```\n前―後\n');
    expect(v.map((x) => [x.rule, x.line])).toEqual([['unclosed-code-block', 2]]);
    expect(v[0]!.message).not.toBe('');
  });
});

describe('見出しの末尾のコロン', () => {
  it.each(['## 背景：', '## 背景:', '### 手順：  '])('「%s」を見つける', (h) => {
    expect(ruleIds(h)).toEqual(['heading-colon']);
  });
  it('見出しの途中と本文のコロンは違反にしない', () => {
    expect(check('## 背景：概要\n本文：説明\n結論:\n')).toEqual([]);
  });
  it('見出しがインラインのコードで終わるときは、コードの前のコロンを違反にしない', () => {
    expect(check('## 例：`a`\n## 例:`b:`\n')).toEqual([]);
  });
  it('コードブロックの中の # は見出しにしない', () => {
    expect(check('```sh\n# 手順:\n```\n')).toEqual([]);
  });
});

describe('常体の文書の「です」「ます」', () => {
  it('「です。」「ます。」を見つける', () => {
    const v = check('これは正しいです。\n動きます。\n');
    expect(v.map((x) => [x.rule, x.line])).toEqual([
      ['desu-masu', 1],
      ['desu-masu', 2],
    ]);
  });
  it.each([
    'できません。',
    'しました。',
    '見てください。',
    '動くでしょう。',
    '動きませんでした。',
    'そうでした。',
    '始めましょう。',
    '動きますか。',
    'そうですか？',
    'できませんか?',
  ])('「%s」を見つける', (t) => {
    expect(ruleIds(`${t}\n`)).toEqual(['desu-masu']);
  });
  it('常体の「でしょう」「ですか」の途中の語は違反にしない', () => {
    expect(check('ますます増える。素直ですかわいい。\n')).toEqual([]);
  });
  it('常体の文は違反にしない', () => {
    expect(check('これは正しい。動く。\n')).toEqual([]);
  });
  it('敬体の文書（kind: keitai）では見ない', () => {
    expect(check('動きます。\n', { kind: 'keitai' })).toEqual([]);
  });
  it('コードブロック、インラインのコード、引用の中は違反にしない', () => {
    expect(check('```\n動きます。\n```\n')).toEqual([]);
    expect(check('`動きます。` と書く\n')).toEqual([]);
    expect(check('> 動きます。\n')).toEqual([]);
  });
  it('表の中の「」で囲んだ画面の文言は違反にしない', () => {
    expect(check('| 画面 | 「保存します。」と出す |\n')).toEqual([]);
  });
  it('表の外の「」で囲んだ画面の文言も違反にしない', () => {
    expect(check('- 「保存します。」と出す\n「動きます。」と書く\n')).toEqual([]);
  });
  it('「」の外の文末は、「」のある行でも違反にする', () => {
    expect(ruleIds('「保存」と出します。\n')).toEqual(['desu-masu']);
  });
  it('改行が CRLF の本文も、LF と同じ行番号と結果にする', () => {
    const v = check('一行目\r\n前―後\r\n動きます。\r\n## 背景：\r\n');
    expect(v.map((x) => [x.rule, x.line])).toEqual([
      ['dash', 2],
      ['desu-masu', 3],
      ['heading-colon', 4],
    ]);
  });
});

describe('使わない語', () => {
  it('語、置き換えの候補、理由を出す', () => {
    const v = check('Oka が使う\n');
    expect(v).toHaveLength(1);
    expect(v[0]!.rule).toBe('word');
    expect(v[0]!.replace).toBe('オーナー');
    expect(v[0]!.message).toContain('Oka');
  });
  it.each([
    ['Yu が開発する', '開発者'],
    ['デザイン担当に頼む', '開発者'],
    ['所有者を見る', '所有アカウント'],
    ['利用者が注文する', 'お客さん'],
    ['使用中の指定を書く', '稼働バンドルの指定'],
    ['汎用の入口を置く', '時間主導トリガーの入口関数'],
    ['純粋な関数にする', '純粋関数'],
    ['持ち主を見る', '所有アカウント'],
    ['内容を確かめる', '確認する'],
    ['逃げ道を作る', '復旧手段'],
    ['要求を断る', '拒否する'],
    ['要求を断って終える', '拒否する'],
    ['要求が断られる', '拒否する'],
    ['要求の断りを返す', '拒否する'],
    ['稼働先設定を見る', '稼働バンドルの指定'],
    ['定期実行入口を置く', '時間主導トリガーの入口関数'],
    ['守りを固める', 'セキュリティ対策'],
    ['「使わない」にする', '豆の削除、カテゴリの削除'],
    ['区分は使わない', '豆の削除、カテゴリの削除'],
    ['区分が使わない', '豆の削除、カテゴリの削除'],
    ['項目の種類は分類で決める', '段階評価、選択式、有無'],
    ['分類の項目を作る', '段階評価、選択式、有無'],
    ['種類は「分類」とする', '段階評価、選択式、有無'],
    ['段階の項目を作る', '段階評価、選択式、有無'],
    ['種類は段階とする', '段階評価、選択式、有無'],
    ['はい・いいえで答える', '段階評価、選択式、有無'],
    ['1往復で済む', '通信'],
    ['見せ方の設定を直す', '表示設定'],
    ['保存の枠を使う', '保存場所'],
    ['ユーザーに依頼する', '開発者'],
    ['下書きの印を付ける', '下書きを表す値'],
    ['アプリのバージョンを見る', 'システムのバージョン'],
    ['実装役に渡す', '実行役'],
    ['まとめた確認の回を設ける', '実機確認'],
    ['使用中の保存場所を見る', '稼働中の保存場所'],
    ['稼働している保存場所を見る', '稼働中の保存場所'],
  ])('「%s」を見つけ、「%s」を候補に出す', (text, replace) => {
    const v = check(`${text}\n`);
    expect(v.length).toBeGreaterThan(0);
    expect(v.map((x) => x.replace).join('')).toContain(replace);
  });
  it.each([
    '守ります',
    '判断する',
    '診断する',
    '中断する',
    '切断する',
    '横断する',
    '決断する',
    '稼働先の設定',
    '定期的に実行する入口',
    'ここでは使わない',
    '豆を分類する',
    '段階評価の項目',
    '種類は段階評価',
    '段階の数',
  ])('「%s」は違反にしない', (t) => {
    expect(check(`${t}\n`)).toEqual([]);
  });
  it('語の境界を見る（Okayama、Yuki、枠組みは違反にしない）', () => {
    expect(check('Okayama と Yuki と枠組み\n')).toEqual([]);
  });
  it('一般の語の外枠は違反にしない', () => {
    expect(check('Google の外枠ページ\n')).toEqual([]);
  });
  it('Google の画面の文言のユーザーは違反にしない', () => {
    expect(check('「次のユーザーとして実行」を選ぶ\n')).toEqual([]);
    expect(check('「アクセスできるユーザー」を選ぶ\n')).toEqual([]);
    expect(check('「同じユーザーと共有する」を外す\n')).toEqual([]);
  });
  it('コードブロックとインラインのコードの中は違反にしない', () => {
    expect(check('```\nOka\n```\n')).toEqual([]);
    expect(check('`Oka` と書く\n')).toEqual([]);
  });
  it('skipWordHeadings の節の中は、語を見ない（ほかの規則は見る）', () => {
    const text = '## 1. 書き分けの決まり\nOka は使わない\n前―後\n## 2. 次\nOka\n';
    const v = check(text, { skipWordHeadings: ['書き分けの決まり'] });
    expect(v.map((x) => [x.rule, x.line])).toEqual([
      ['dash', 3],
      ['word', 5],
    ]);
  });
});

// 根拠の一覧がない仮のリポジトリは違反になるので、空の表の一覧を置く
const EMPTY_SOURCES =
  '## 一覧\n\n| ID | 資料と節 | URL | 取得日 | 原文 | 主張 |\n| --- | --- | --- | --- | --- | --- |\n';

describe('用語集の書き分けの節', () => {
  it('checkRoot は用語集の「書き分けの決まり」の節の語を違反にせず、ほかの節は見る', () => {
    const root = mkdtempSync(join(tmpdir(), 'check-docs-'));
    mkdirSync(join(root, 'docs/to-be'), { recursive: true });
    writeFileSync(join(root, 'docs/to-be/sources.md'), EMPTY_SOURCES);
    writeFileSync(
      join(root, 'docs/to-be/glossary.md'),
      '## 1. 書き分けの決まり\nOka は使わない\n## 2. 次\nOka\n',
    );
    const v = checkRoot(root, rules);
    expect(
      v.map((x: { file: string; line: number; rule: string }) => [x.file, x.line, x.rule]),
    ).toEqual([['docs/to-be/glossary.md', 4, 'word']]);
  });
});

describe('違反がない場合', () => {
  it('空の配列を返す', () => {
    expect(check('# 題\n\nオーナーが管理画面を使う。\n')).toEqual([]);
  });
});

describe('対象の集め方', () => {
  it('対象外の文書を含まない', () => {
    const root = mkdtempSync(join(tmpdir(), 'check-docs-'));
    for (const d of ['docs/to-be', 'docs/to-be/spec', 'docs/as-is', '_work', 'spikes/x']) {
      mkdirSync(join(root, d), { recursive: true });
    }
    for (const f of [
      'docs/to-be/design.md',
      'docs/to-be/spikes.md',
      'docs/to-be/spec/a.md',
      'docs/as-is/x.md',
      '_work/x.md',
      'spikes/x/README.md',
      'README.md',
    ]) {
      writeFileSync(join(root, f), '');
    }
    const files: string[] = collectTargets(root).map((p: string) => p.replace(root + '/', ''));
    expect(files.sort()).toEqual([
      'README.md',
      'docs/to-be/design.md',
      'docs/to-be/spec/a.md',
      'spikes/x/README.md',
    ]);
  });
  it('シナリオ: チェックツールが GEMINI.md を対象にする', () => {
    const root = mkdtempSync(join(tmpdir(), 'check-docs-'));
    writeFileSync(join(root, 'GEMINI.md'), '');
    const files: string[] = collectTargets(root).map((p: string) => p.replace(root + '/', ''));
    expect(files).toEqual(['GEMINI.md']);
  });
  // #253
  it('シナリオ: 英語化したルール文書を check:docs が点検できる', () => {
    const root = mkdtempSync(join(tmpdir(), 'check-docs-'));
    mkdirSync(join(root, 'docs/to-be/rules'), { recursive: true });
    mkdirSync(join(root, '.claude/agents'), { recursive: true });
    writeFileSync(join(root, 'docs/to-be/sources.md'), EMPTY_SOURCES);
    const dupRule =
      'Validate all external inputs before processing requests from sheet cells or clients.';
    writeFileSync(
      join(root, 'CLAUDE.md'),
      `# Rules\n\nAlways respond to the user in Japanese.\n\n## Rules\n- Follow \`docs/to-be/rules/workflow.md\`.\n- ${dupRule}\n`,
    );
    writeFileSync(join(root, 'GEMINI.md'), '# Gemini\n\nUse `CLAUDE.md` の「Missing」.\n');
    writeFileSync(
      join(root, 'docs/to-be/rules/workflow.md'),
      `# Workflow\n\n## Heading\n## Heading\n- Bad path \`src/missing.ts\`.\n- ${dupRule}\n`,
    );
    writeFileSync(
      join(root, '.claude/agents/implementer.md'),
      '# Implementer\n\nAlways write clear specifications for Oka and team.\n',
    );
    const vs = checkRoot(root, rules) as (V & { file: string })[];
    expect(vs.map((v) => [v.file, v.rule]).sort()).toEqual([
      ['.claude/agents/implementer.md', 'word'],
      ['GEMINI.md', 'broken-ref'],
      ['docs/to-be/rules/workflow.md', 'duplicate-heading'],
      ['docs/to-be/rules/workflow.md', 'duplicate-rule'],
      ['docs/to-be/rules/workflow.md', 'missing-path'],
    ]);
    expect(vs.some((v) => v.rule === 'desu-masu')).toBe(false);
  });
  // #257
  it('シナリオ: 使わなくなった言い回しの検査をテストが守る', () => {
    const root = mkdtempSync(join(tmpdir(), 'check-docs-'));
    mkdirSync(join(root, 'docs/to-be/rules'), { recursive: true });
    mkdirSync(join(root, '.claude/agents'), { recursive: true });
    writeFileSync(join(root, 'docs/to-be/sources.md'), EMPTY_SOURCES);
    const retired = [{ pattern: 'old gate', issue: 999, note: 'Use the new gate' }];
    // 作業の決まりの文書（英語）と、そのほかの文書の両方で見つける
    const files = [
      '.claude/agents/implementer.md',
      'CLAUDE.md',
      'GEMINI.md',
      'docs/to-be/design.md',
      'docs/to-be/rules/workflow.md',
    ];
    for (const f of files) writeFileSync(join(root, f), '# Title\n\nRun the old gate.\n');
    const vs = checkRoot(root, rules, retired) as (V & { file: string })[];
    expect(vs.map((v) => [v.file, v.line, v.rule]).sort()).toEqual(
      files.map((f) => [f, 3, 'retired']),
    );
    expect(vs[0]!.message).toContain('#999');
    expect(checkRoot(root, rules)).toEqual([]);
  });
  it('checkRoot は CLAUDE.md と GEMINI.md に同じ決まりの文があれば duplicate-rule にする', () => {
    const root = mkdtempSync(join(tmpdir(), 'check-docs-'));
    const dupLine =
      'お客さんやオーナーが入力した値は、シートに書くとき数式にならないようにし、HTML として描画しない。';
    writeFileSync(join(root, 'CLAUDE.md'), `${dupLine}\n`);
    writeFileSync(join(root, 'GEMINI.md'), `${dupLine}\n`);
    const vs: (V & { file: string })[] = checkRoot(root, []);
    expect(vs.find((v) => v.rule === 'duplicate-rule')).toMatchObject({ file: 'GEMINI.md' });
  });
  // #214
  it('シナリオ: 移した先の文書も、書き方と決まりの重複を点検する', () => {
    const root = mkdtempSync(join(tmpdir(), 'check-docs-'));
    mkdirSync(join(root, 'docs/to-be/rules'), { recursive: true });
    const dupLine =
      'お客さんやオーナーが入力した値は、シートに書くとき数式にならないようにし、HTML として描画しない。';
    writeFileSync(join(root, 'CLAUDE.md'), `${dupLine}\n`);
    writeFileSync(join(root, 'docs/to-be/rules/x.md'), `${dupLine}\n`);
    const files: string[] = collectTargets(root).map((p: string) => p.replace(root + '/', ''));
    expect(files).toContain('docs/to-be/rules/x.md');
    const vs: (V & { file: string })[] = checkRoot(root, []);
    expect(vs.find((v) => v.rule === 'duplicate-rule')).toMatchObject({
      file: 'docs/to-be/rules/x.md',
    });
  });
  it('spec の下のフォルダの文書も対象に含む', () => {
    const root = mkdtempSync(join(tmpdir(), 'check-docs-'));
    mkdirSync(join(root, 'docs/to-be/spec/sub'), { recursive: true });
    writeFileSync(join(root, 'docs/to-be/spec/sub/x.md'), '');
    const files: string[] = collectTargets(root).map((p: string) => p.replace(root + '/', ''));
    expect(files).toEqual(['docs/to-be/spec/sub/x.md']);
  });
  it('.md 以外と、.claude/agents の下のフォルダは対象にしない', () => {
    const root = mkdtempSync(join(tmpdir(), 'check-docs-'));
    for (const d of ['docs/to-be/spec', '.claude/agents/sub', '.github/ISSUE_TEMPLATE']) {
      mkdirSync(join(root, d), { recursive: true });
    }
    for (const f of [
      'docs/to-be/spec/a.md',
      'docs/to-be/spec/b.txt',
      '.claude/agents/c.md',
      '.claude/agents/c.txt',
      '.claude/agents/sub/d.md',
      '.github/ISSUE_TEMPLATE/e.md',
      '.github/ISSUE_TEMPLATE/f.yml',
    ]) {
      writeFileSync(join(root, f), '');
    }
    const files: string[] = collectTargets(root).map((p: string) => p.replace(root + '/', ''));
    expect(files.sort()).toEqual([
      '.claude/agents/c.md',
      '.github/ISSUE_TEMPLATE/e.md',
      'docs/to-be/spec/a.md',
    ]);
  });
});

describe('コマンドの終了コード', () => {
  const script = resolve(import.meta.dirname, '../scripts/check-docs.mjs');
  const make = (body: string) => {
    const root = mkdtempSync(join(tmpdir(), 'check-docs-'));
    writeFileSync(join(root, 'README.md'), body);
    mkdirSync(join(root, 'docs/to-be'), { recursive: true });
    writeFileSync(join(root, 'docs/to-be/sources.md'), EMPTY_SOURCES);
    return root;
  };
  it('違反がなければ 0 で終わる', () => {
    const out = execFileSync('node', [script, '--root', make('# 題\n\n動く。\n')], {
      encoding: 'utf8',
    });
    expect(out).toContain('違反なし');
  });
  it('違反があれば 1 で終わり、ファイル、行、理由、候補を出す', () => {
    const r = spawnSync('node', [script, '--root', make('# 題\n\nOka が使う\n')], {
      encoding: 'utf8',
    });
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('README.md:3');
    expect(r.stdout).toContain('オーナー');
    expect(r.stdout).toContain('置き換えの候補: オーナー');
  });
  it('知らない引数は、使い方を出して 2 で終わる', () => {
    const r = spawnSync('node', [script, '--stdn'], { encoding: 'utf8' });
    expect(r.status).toBe(2);
    expect(r.stderr + r.stdout).toContain('使い方');
  });
  it('npm run check:docs --stdin の打ち間違い（npm_config_stdin）は、使い方を出して 2 で終わる', () => {
    const r = spawnSync('node', [script, '--root', make('# 題\n')], {
      encoding: 'utf8',
      env: { ...process.env, npm_config_stdin: 'true' },
    });
    expect(r.status).toBe(2);
    expect(r.stderr + r.stdout).toContain('使い方');
    expect(r.stderr + r.stdout).toContain('check:issue');
  });
  it('package.json に check:issue がある', () => {
    const pkg = JSON.parse(readFileSync(resolve(import.meta.dirname, '../package.json'), 'utf8'));
    expect(pkg.scripts['check:issue']).toBe('node scripts/check-docs.mjs --stdin');
  });
  it('--root に値がなければ、使い方を出して 2 で終わる', () => {
    const r = spawnSync('node', [script, '--root'], { encoding: 'utf8' });
    expect(r.status).toBe(2);
    expect(r.stderr + r.stdout).toContain('使い方');
    expect(r.stderr).not.toContain('TypeError');
  });
  it('--stdin は標準入力の文章を検査する', () => {
    const bad = spawnSync('node', [script, '--stdin'], {
      input: '# 題\n\nOka が使う\n',
      encoding: 'utf8',
    });
    expect(bad.status).toBe(1);
    expect(bad.stdout).toContain(':3');
    expect(bad.stdout).toContain('オーナー');
    const ok = spawnSync('node', [script, '--stdin'], {
      input: '# 題\n\n動く。\n',
      encoding: 'utf8',
    });
    expect(ok.status).toBe(0);
    expect(ok.stdout).toContain('違反なし');
  });
});
