// Issue #151（非表示のコメントを除き、タスクの Issue の節の欠けを見つける）のテスト。
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkIssueTexts,
  checkTaskSections,
  visibleComments,
  // @ts-expect-error .mjs には型がない
} from '../scripts/check-docs.mjs';
import rules from '../scripts/doc-rules.json';

type V = { file: string; line: number; rule: string; message: string };

const REAL_ROOT = resolve(import.meta.dirname, '..');
const BEFORE_AFTER = '## 目的\n\n中身\n\n';
const SECTIONS = '## 前提条件一覧\n\n- なし\n\n## 参照範囲\n\n- なし\n';

describe('シナリオ: 非表示のコメントを点検しない', () => {
  const nodes = [
    { isMinimized: true, body: 'Oka が使う（非表示）\n' },
    { isMinimized: false, body: '利用者が使う（表示）\n' },
  ];
  it('非表示でないコメントの本文だけを、Issue の上での位置（1 から）とともに返す', () => {
    expect(visibleComments(nodes)).toEqual([{ position: 2, body: '利用者が使う（表示）\n' }]);
    expect(visibleComments([])).toEqual([]);
  });
  it('非表示のコメントの違反は出ず、表示のコメントは今までどおり違反になる', () => {
    const v = checkIssueTexts(
      { number: 151, body: '', comments: visibleComments(nodes) },
      REAL_ROOT,
      rules,
      { retired: [] },
    ) as V[];
    expect(v.map((x) => x.message.match(/Oka|利用者/)?.[0])).toEqual(['利用者']);
  });
  it('違反のコメントの番号は、非表示のコメントも数えた Issue の上での位置にする', () => {
    const v = checkIssueTexts(
      { number: 151, body: '', comments: visibleComments(nodes) },
      REAL_ROOT,
      rules,
      { retired: [] },
    ) as V[];
    expect(v.map((x) => x.file)).toEqual(['(Issue #151 コメント 2)']);
  });
});

describe('シナリオ: タスクの Issue の節の欠けを見つける', () => {
  const check = (body: string, labels: string[]) => checkTaskSections(body, labels) as V[];
  it('「参照範囲」がないと、その節の名前が違反として出る', () => {
    const v = check(`${BEFORE_AFTER}## 前提条件一覧\n\n- なし\n`, ['タスク']);
    expect(v).toHaveLength(1);
    expect(v[0]?.message).toContain('参照範囲');
    expect(v[0]?.message).not.toContain('前提条件一覧');
  });
  it('両方ないと、2つの節の名前が出る', () => {
    const v = check(BEFORE_AFTER, ['タスク', '進め方']);
    expect(v).toHaveLength(2);
    expect(v.map((x) => x.message).join('\n')).toMatch(
      /前提条件一覧[\s\S]*参照範囲|参照範囲[\s\S]*前提条件一覧/,
    );
  });
  it('両方あれば出ない', () => {
    expect(check(BEFORE_AFTER + SECTIONS, ['タスク'])).toEqual([]);
  });
  it('ラベルが「タスク」でなければ、欠けていても出ない', () => {
    expect(check(BEFORE_AFTER, ['進め方'])).toEqual([]);
    expect(check(BEFORE_AFTER, [])).toEqual([]);
  });
  it('コードブロックの中の見出しは数えない', () => {
    const body = `${BEFORE_AFTER}\`\`\`md\n## 前提条件一覧\n## 参照範囲\n\`\`\`\n`;
    expect(check(body, ['タスク'])).toHaveLength(2);
  });
  it('チルダのフェンスの中の見出しも数えず、中のバッククォートの行では閉じない', () => {
    const body = `${BEFORE_AFTER}~~~\n\`\`\`\n## 前提条件一覧\n## 参照範囲\n~~~\n`;
    expect(check(body, ['タスク'])).toHaveLength(2);
  });
  it('字下げした（行頭から3文字まで）フェンスの中の見出しも数えない', () => {
    const body = `${BEFORE_AFTER}   \`\`\`\n## 前提条件一覧\n## 参照範囲\n   \`\`\`\n`;
    expect(check(body, ['タスク'])).toHaveLength(2);
  });
  it('行頭でない「## 参照範囲」や別の見出しの名前は数えない', () => {
    const body = `${BEFORE_AFTER}本文の途中の ## 参照範囲\n### 参照範囲\n## 参照範囲の補足\n${'## 前提条件一覧\n'}`;
    const v = check(body, ['タスク']);
    expect(v).toHaveLength(1);
    expect(v[0]?.message).toContain('参照範囲');
  });
  it('checkIssueTexts は、ラベルがあれば節の欠けを本文の違反（出どころは Issue の本文）として返す', () => {
    const v = checkIssueTexts(
      { number: 151, body: BEFORE_AFTER, comments: [], labels: ['タスク'] },
      REAL_ROOT,
      rules,
      { retired: [] },
    ) as V[];
    expect(v).toHaveLength(2);
    expect(v.every((x) => x.file === '(Issue #151)')).toBe(true);
  });
  it('checkIssueTexts は、ラベルを渡さない既存の呼び出しでは節を確認しない', () => {
    const v = checkIssueTexts({ number: 151, body: BEFORE_AFTER, comments: [] }, REAL_ROOT, rules, {
      retired: [],
    }) as V[];
    expect(v).toEqual([]);
  });
});
