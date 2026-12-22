// build.mjs の「一番外側の名前」の確認のテスト（T4-0 の build.test.ts と同じ作り）。
import { describe, expect, it } from 'vitest';
// @ts-expect-error .mjs には型がない
import { checkOuterNames, OUTER_NAMES, outerNames } from '../build.mjs';

const outer = (names: string[]): string =>
  `var T47_ = (() => {\n  function inner() {}\n  return {};\n})();\n` +
  names.map((n) => `function ${n}() { return T47_.${n}(); }`).join('\n');

describe('checkOuterNames', () => {
  it('onOpen とメニューの関数と doGet と T47_ だけなら null', () => {
    expect(checkOuterNames(outer(OUTER_NAMES))).toBeNull();
  });
  it('入れ子の関数は一番外側に数えない', () => {
    expect(outerNames(outer(OUTER_NAMES))).not.toContain('inner');
  });
  it('決まりにない名前があれば、その名前を含む理由を返す', () => {
    expect(checkOuterNames(outer([...OUTER_NAMES, 'extraEntry']))).toMatch(/extraEntry/);
  });
  it('決めた名前が欠ければ、その名前を含む理由を返す', () => {
    expect(checkOuterNames(outer(OUTER_NAMES.slice(1)))).toMatch(new RegExp(OUTER_NAMES[0]));
  });
});
