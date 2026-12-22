// Issue #160（PR 本文のコード表記内にある Closes を CI の対象外にする）のテスト。
import { describe, expect, it, vi } from 'vitest';
import {
  checkClosesLine,
  evaluatePr,
  parseClosedIssues,
  // @ts-expect-error .mjs には型がない
} from '../scripts/check-trace.mjs';
// @ts-expect-error .mjs には型がない
import { checkU2Handoff } from '../scripts/check-docs-refs.mjs';

describe('シナリオ: インラインのコードの中の Closes は閉じる Issue にしない', () => {
  it('1行目が Closes #157 で、説明の文にインラインのコードで書いた Closes #30 があるとき、閉じる Issue は #157 だけになる', () => {
    expect(parseClosedIssues('Closes #157\n\n説明の文に `Closes #30` と書いた')).toEqual([157]);
  });

  it('複数のバッククォートで囲んだインラインのコードの中の Closes も閉じる Issue にしない', () => {
    expect(parseClosedIssues('Closes #157\n\n例: `` `Closes #30` `` と ``Fixes #31``')).toEqual([
      157,
    ]);
  });

  it('インラインのコードの中の Fixes や Resolves も閉じる Issue にしない', () => {
    expect(parseClosedIssues('Closes #157\n\n`Fixes #30` と `Resolves #31` は例')).toEqual([157]);
  });

  it('インラインのコードを除いた前後の文字がつながって閉じるキーワードにならない（境界）', () => {
    expect(parseClosedIssues('Close`x`s #30\nCloses #157')).toEqual([157]);
  });

  it('閉じていないバッククォートの後ろにある通常の Closes は閉じる Issue として読む（境界）', () => {
    expect(parseClosedIssues('メモに ` を1つ書いた\n\nCloses #157')).toEqual([157]);
    expect(parseClosedIssues('メモ `a`` Closes #157')).toEqual([157]);
  });

  it('インラインのコードの中にしか Closes がなければ、evaluatePr は閉じる Issue がないとして違反にする', () => {
    const r = evaluatePr({
      prBody: '`Closes #30`\n\n## 見出しA\n',
      issues: [],
      files: [],
      templateText: '## 見出しA\n',
    });
    expect(r.violations.join('\n')).toContain('閉じる Issue がない');
  });

  it('離れた段落にバッククォートが1つずつあっても、間の通常の Closes を読む（境界）', () => {
    expect(parseClosedIssues('メモに ` を1つ\n\nCloses #157\n\n別の段落の ` 記号')).toEqual([157]);
  });

  it('キーワードと番号の間にコードがあるときは、閉じる Issue にしない', () => {
    expect(parseClosedIssues('Closes #157\n\nCloses `x` #30')).toEqual([157]);
  });
});

describe('シナリオ: コードブロックの中の Closes は閉じる Issue にしない', () => {
  it('バッククォートのコードブロックの中の Closes #30 は閉じる Issue にしない', () => {
    expect(
      parseClosedIssues(['Closes #157', '', '```markdown', 'Closes #30', '```'].join('\n')),
    ).toEqual([157]);
  });

  it('チルダ（~~~）のコードブロックの中の Closes も閉じる Issue にしない', () => {
    expect(parseClosedIssues(['Closes #157', '', '~~~', 'Fixes #30', '~~~'].join('\n'))).toEqual([
      157,
    ]);
  });

  it('4つのバッククォートのコードブロックの中に3つのバッククォートがあっても、ブロックを途中で閉じない', () => {
    expect(
      parseClosedIssues(
        ['Closes #157', '', '````markdown', '```', '例', '```', 'Closes #30', '````'].join('\n'),
      ),
    ).toEqual([157]);
  });

  it('コードブロックが終わった後の通常の Closes は閉じる Issue として読む（境界）', () => {
    expect(parseClosedIssues(['```', 'Closes #30', '```', '', 'Closes #157'].join('\n'))).toEqual([
      157,
    ]);
  });

  it('HTML コメントの中にコードブロックの開始記号があっても、後ろの通常の Closes を消さない（境界）', () => {
    expect(
      parseClosedIssues(['<!-- 例:', '```', 'Closes #30', '-->', '', 'Closes #157'].join('\n')),
    ).toEqual([157]);
  });

  it('コードブロックの中にしか Closes がなければ、evaluatePr は閉じる Issue がないとして違反にする', () => {
    const r = evaluatePr({
      prBody: ['```', 'Closes #30', '```', '', '## 見出しA'].join('\n'),
      issues: [],
      files: [],
      templateText: '## 見出しA\n',
    });
    expect(r.violations.join('\n')).toContain('閉じる Issue がない');
  });

  it('改行が CRLF でも、コードブロックの中を除き、後ろの Closes を読む', () => {
    expect(
      parseClosedIssues('Closes #157\r\n\r\n```\r\nCloses #30\r\n```\r\n\r\nCloses #158'),
    ).toEqual([157, 158]);
  });
});

describe('コードブロックの外にある Closes を読み落とさない（境界）', () => {
  it('箇条書きの行で始まり中に空行があるコードブロックの、中は除き、後ろの Closes は読む', () => {
    const block = ['- ```', '  Closes #30', '', '  Closes #31', '  ```', ''];
    expect(parseClosedIssues(['Closes #1', '', ...block, 'Closes #5'].join('\n'))).toEqual([1, 5]);
    expect(
      parseClosedIssues(
        ['Closes #1', '', ...block, 'Closes #5', '', ...block, 'Closes #6'].join('\n'),
      ),
    ).toEqual([1, 5, 6]);
    expect(
      parseClosedIssues(
        ['1. ```', '   Closes #30', '', '   例', '   ```', '', 'Closes #5'].join('\n'),
      ),
    ).toEqual([5]);
  });

  it('終わりの記号がないコードブロックは、後ろの Closes を読む（調べる Issue が増える側に倒す）', () => {
    expect(parseClosedIssues(['- ```', '  例', '', 'Closes #5'].join('\n'))).toEqual([5]);
  });

  it('引用の中のコードブロックは除き、後ろの Closes は読む', () => {
    expect(
      parseClosedIssues(
        ['> ```', '> Closes #30', '>', '> 例', '> ```', '', 'Closes #5'].join('\n'),
      ),
    ).toEqual([5]);
  });
});

describe('コード表記の終わりを、開始と同じ記号で決める（境界）', () => {
  it('個数の違うバッククォートでは、インラインのコードを終えない', () => {
    expect(parseClosedIssues('Closes #157\n\n``a ` Closes #30``')).toEqual([157]);
  });

  it('4つのバッククォートで始めたコードブロックは、3つのバッククォート1つでは終わらない', () => {
    expect(
      parseClosedIssues(['Closes #157', '', '````', '```', '', 'Closes #30', '````'].join('\n')),
    ).toEqual([157]);
  });

  it('改行が CRLF で終わりの記号が開始より長いコードブロックも除く', () => {
    expect(
      parseClosedIssues(
        ['Closes #157', '', '```', '例', '', 'Closes #30', '````', '', 'Closes #158'].join('\r\n'),
      ),
    ).toEqual([157, 158]);
  });
});

describe('1行目の閉じる Issue の確認（checkClosesLine）もコード表記の中を除く', () => {
  it('1行目のインラインのコードの中にある番号は、閉じるキーワードのない番号として違反にしない', () => {
    expect(checkClosesLine('Closes #157（例: `#30`）\n')).toBeNull();
    expect(checkClosesLine('Closes #157（例: `Closes #30`）\n')).toBeNull();
  });

  it('1行目全体がインラインのコードのときは、番号の読み取り違反にしない', () => {
    expect(checkClosesLine('`Closes #30`\n\n本文')).toBeNull();
  });

  it('1行目がコードブロックの開始で、中身に閉じるキーワードがあっても、1行目の違反にしない', () => {
    expect(checkClosesLine(['```', 'Closes #30', '```'].join('\n'))).toBeNull();
  });

  it('1行目のインラインのコードの後ろに、キーワードのない裸の番号があれば違反にする（境界）', () => {
    const v = checkClosesLine('Closes #157（例: `#30`）, #40\n');
    expect(v).toContain('#40');
    expect(v).not.toContain('#30');
  });
});

describe('checkU2Handoff も parseClosedIssues と同じ読み方をする', () => {
  it('二重バッククォートや4つのバッククォートのコードブロックの中の Closes を閉じる Issue にしない', async () => {
    const pr = [
      'Closes #29',
      '',
      '## 説明',
      '',
      '例: ``Closes #30``',
      '',
      '````markdown',
      '```',
      '例',
      '```',
      'Closes #31',
      '````',
      '',
      '## テストは十分か',
      '',
      '- 確認していないことと、その理由',
      '  - U-2（#71）で確認する',
    ].join('\n');
    const fetchBody = vi.fn(async (n: number) => {
      if (n === 71) {
        return '## 受け入れ基準\n\n- [ ] T4-4（#29）から送られた確認を行っている\n';
      }
      throw new Error(`unexpected issue ${n}`);
    });
    expect(await checkU2Handoff(pr, fetchBody)).toEqual([]);
  });
});
