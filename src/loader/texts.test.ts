// 固定の文（docs/to-be/spec/loader.md §8.2）。D19。
// オーナーとお客さんに見える決定なので、文書の表の文と1か所で比べる（CLAUDE.md「テスト駆動」の例外）。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOADER_TEXTS } from './texts';

describe('D19 固定の文', () => {
  const doc = readFileSync(resolve(__dirname, '../../docs/to-be/spec/loader.md'), 'utf8');
  const section = doc.slice(doc.indexOf('### 8.2 固定の文'), doc.indexOf('## 9.'));
  // 表の行の、最後の列にある `...` の文を、表の順に読む
  const documented = [...section.matchAll(/^\|[^|]+\| `([^`]+)` \|$/gm)].map((m) => m[1]);

  it('D19 文書の表に5つの文がある', () => {
    expect(documented).toHaveLength(5);
  });

  it('D19 LOADER_TEXTS の5つの文が、文書の表の文と同じ（表の順）', () => {
    expect(Object.values(LOADER_TEXTS)).toEqual(documented);
  });

  it('D19 画面の文言に「所有アカウント」を使わず、メールアドレスを含まない', () => {
    for (const text of Object.values(LOADER_TEXTS)) {
      expect(text).not.toContain('所有アカウント');
      expect(text).not.toContain('@');
    }
  });
});
