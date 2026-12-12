// build.mjs の「一番外側の名前」の確認のテスト。
import { describe, expect, it } from 'vitest';
// @ts-expect-error .mjs には型がない
import { checkOuterNames, OUTER_NAMES, outerNames } from '../build.mjs';

const outer = (names: string[]): string =>
  `var T40_ = (() => {\n  function inner() {}\n  return {};\n})();\n` +
  names.map((n) => `function ${n}() { return T40_.${n}(); }`).join('\n');

describe('checkOuterNames', () => {
  it('onOpen とメニューの関数と T40_ だけなら null', () => {
    expect(checkOuterNames(outer(OUTER_NAMES))).toBeNull();
  });
  it('入れ子の関数は一番外側に数えない', () => {
    expect(outerNames(outer(OUTER_NAMES))).not.toContain('inner');
  });
  it('決まりにない名前があれば、その名前を含む理由を返す', () => {
    expect(checkOuterNames(outer([...OUTER_NAMES, 'extraEntry']))).toMatch(/extraEntry/);
  });
  it('メニューの関数が欠ければ、その名前を含む理由を返す', () => {
    expect(checkOuterNames(outer(OUTER_NAMES.slice(1)))).toMatch(new RegExp(OUTER_NAMES[0]));
  });
});
