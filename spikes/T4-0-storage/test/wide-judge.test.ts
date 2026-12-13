// DESIGN.md §5 の V1c（5万字のセル）の判定のテスト。
import { describe, expect, it } from 'vitest';
import { factsFromLogRows, logRowFromFact } from '../src/log';
import { judge, type Fact, type Judgment } from '../src/judge';
import { allOk, wide, without } from './facts';

const v1c = (facts: Fact[]): Judgment => judge(facts).find((j) => j.check === 'V1c')!;
const base = (): Fact[] => without(allOk(), (f) => f.item.startsWith('wide'));
const E = 'Exception';

describe('V1c 一致する', () => {
  it('1行目と2行目が書けて、同じ実行と別の実行で元に戻れば「一致する」', () => {
    const j = v1c([...base(), ...wide()]);
    expect(j.verdict).toBe('match');
    expect(j.missing).toEqual([]);
  });
  it('3行目だけが書けない（5万字の上限の位置の手がかり）なら、「一致する」のまま、記録に出る', () => {
    const j = v1c([
      ...base(),
      ...wide({ error: { cell3: E }, matched: { cell3: false }, chars3: 0 }),
    ]);
    expect(j.verdict).toBe('match');
    expect(j.evidence['writeError.cell3']).toBe(E);
  });
  it('3行目が書けて字数が減って返っても、「一致する」のまま、字数が記録に出る', () => {
    const j = v1c([...base(), ...wide({ matched: { cell3: false }, chars3: 50000 })]);
    expect(j.verdict).toBe('match');
    expect(j.evidence['chars.cell3']).toBe(50000);
  });
  it('3行目の事実がなくても、「一致する」（判定に使わない）', () => {
    const f = without([...base(), ...wide()], (x) => x.target === 'cell3');
    expect(v1c(f).verdict).toBe('match');
  });
});

describe('V1c 書けない', () => {
  it('1行目（5万字）を書く処理が例外なら「書けない」', () => {
    expect(
      v1c([...base(), ...wide({ error: { cell1: E }, matched: { cell1: false } })]).verdict,
    ).toBe('cannot-write');
  });
  it('2行目（日本語と絵文字）を書く処理が例外なら「書けない」', () => {
    expect(
      v1c([...base(), ...wide({ error: { cell2: E }, matched: { cell2: false } })]).verdict,
    ).toBe('cannot-write');
  });
  it('書けなかった行は、読み直しの事実がなくても「書けない」（未確定にしない）', () => {
    const f = without(
      [...base(), ...wide({ error: { cell1: E } })],
      (x) => ['wideMatched', 'wideRereadMatched'].includes(x.item) && x.target === 'cell1',
    );
    expect(v1c(f).verdict).toBe('cannot-write');
  });
});

describe('V1c 書けない（順）', () => {
  it('1行目は書けず、2行目は書けたが 3a の読み直しの事実がなければ、「未確定」でなく「書けない」', () => {
    const f = without(
      [...base(), ...wide({ error: { cell1: E } })],
      (x) => x.item === 'wideRereadMatched',
    );
    expect(v1c(f).verdict).toBe('cannot-write');
  });
});

describe('V1c 一致しない', () => {
  it('同じ実行での読み直しで、1行目が元と違えば「一致しない」', () => {
    expect(v1c([...base(), ...wide({ matched: { cell1: false } })]).verdict).toBe('mismatch');
  });
  it('同じ実行での読み直しで、2行目が元と違えば「一致しない」', () => {
    expect(v1c([...base(), ...wide({ matched: { cell2: false } })]).verdict).toBe('mismatch');
  });
  it('別の実行（3a）の読み直しで、1行目か2行目が元と違えば「一致しない」', () => {
    expect(v1c([...base(), ...wide({ reread: { cell1: false } })]).verdict).toBe('mismatch');
    expect(v1c([...base(), ...wide({ reread: { cell2: false } })]).verdict).toBe('mismatch');
  });
  it('1行目が書けて2行目が例外なら、「書けない」が先（表の順）', () => {
    const f = [...base(), ...wide({ error: { cell2: E }, matched: { cell1: false } })];
    expect(v1c(f).verdict).toBe('cannot-write');
  });
});

describe('V1c 未確定', () => {
  it('事実が1つもなければ「未確定」で、1c と 3a を押し直す', () => {
    const j = v1c(base());
    expect(j.verdict).toBe('unsettled');
    expect(j.redo).toEqual(['1c', '3a']);
    expect(j.missing.length).toBeGreaterThan(0);
  });
  it('1c の事実だけで 3a の読み直しの事実がなければ「未確定」で、3a を押し直す', () => {
    const f = without([...base(), ...wide()], (x) => x.item === 'wideRereadMatched');
    const j = v1c(f);
    expect(j.verdict).toBe('unsettled');
    expect(j.redo).toEqual(['3a']);
    expect(j.missing).toEqual(['wideRereadMatched:cell1', 'wideRereadMatched:cell2']);
  });
  it('3a の事実だけで 1c の事実がなければ「未確定」で、1c を押し直す', () => {
    const f = without(
      [...base(), ...wide()],
      (x) => x.item === 'wideMatched' && x.target === 'cell2',
    );
    const j = v1c(f);
    expect(j.verdict).toBe('unsettled');
    expect(j.redo).toEqual(['1c']);
  });
  it('値の型が違う（字数でなく文字列、真偽でなく数）事実は、ないものとして「未確定」', () => {
    const f = [
      ...without([...base(), ...wide()], (x) => x.item === 'wideMatched' && x.target === 'cell1'),
      { item: 'wideMatched', target: 'cell1', value: 1 } as Fact,
    ];
    expect(v1c(f).verdict).toBe('unsettled');
  });
  it('書く処理の例外の種類の値が文字列でない（数）なら、ないものとして「未確定」', () => {
    const f = [
      ...without(
        [...base(), ...wide()],
        (x) => x.item === 'wideWriteError' && x.target === 'cell1',
      ),
      { item: 'wideWriteError', target: 'cell1', value: 1 } as Fact,
    ];
    expect(v1c(f).verdict).toBe('unsettled');
  });
  it('「未確定」は、「一致しない」より先（表の順）', () => {
    const f = without(
      [...base(), ...wide({ matched: { cell1: false } })],
      (x) => x.item === 'wideRereadMatched',
    );
    expect(v1c(f).verdict).toBe('unsettled');
  });
});

describe('V1c の事実はログの行を通して取り出せる', () => {
  it('logRowFromFact で書いた行から factsFromLogRows が同じ事実を返す', () => {
    const facts = wide();
    const rows = facts.map((f) => logRowFromFact(new Date(0), f));
    expect(factsFromLogRows(rows)).toEqual(facts);
  });
});
