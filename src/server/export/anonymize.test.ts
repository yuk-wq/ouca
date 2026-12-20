// T4-6（#31）。調査用の書き出しの、個人情報の置き換え（設計書 §2.14「調査用に書き出す」）。純粋関数。
import { describe, expect, it } from 'vitest';
import { MASKED_TEXT, buildAliases, replaceNamesInReason } from './anonymize';

describe('置き換えの割り当て（名前を「お客さん1」…、端末ID を「端末1」…）', () => {
  it('同じ値は同じ別名、違う値は違う別名。1から連番で、最初に出た順', () => {
    const aliases = buildAliases(['岡本', '佐藤', '岡本', '岡本太郎', '佐藤'], 'お客さん');
    expect([...aliases]).toEqual([
      ['岡本', 'お客さん1'],
      ['佐藤', 'お客さん2'],
      ['岡本太郎', 'お客さん3'],
    ]);
  });

  it('端末ID は「端末」を付けた連番にする', () => {
    expect([...buildAliases(['dev-a', 'dev-b'], '端末')]).toEqual([
      ['dev-a', '端末1'],
      ['dev-b', '端末2'],
    ]);
  });

  it('空の値には別名を割り当てない（端末ID が空の注文を、端末として数えない）', () => {
    const aliases = buildAliases(['', 'dev-a', ''], '端末');
    expect(aliases.has('')).toBe(false);
    expect([...aliases.values()]).toEqual(['端末1']);
  });

  it('値が0件なら、空の割り当て', () => {
    expect(buildAliases([], 'お客さん').size).toBe(0);
  });

  it('別名には、元の値を含めない', () => {
    const aliases = buildAliases(['岡本', 'dev-secret'], 'お客さん');
    for (const [original, alias] of aliases) expect(alias).not.toContain(original);
  });
});

describe('候補の理由の文の中の名前の置き換え', () => {
  const aliases = (names: string[]) => buildAliases(names, 'お客さん');

  it('「岡本」と「岡本太郎」があるとき、「岡本太郎」の中の「岡本」を別の名前として置き換えない（どちらの順で割り当てても同じ）', () => {
    const text = '同じ端末から「岡本太郎」の注文あり、「岡本」と名前の始まりが同じ';
    for (const names of [
      ['岡本', '岡本太郎'],
      ['岡本太郎', '岡本'],
    ]) {
      const map = aliases(names);
      const out = replaceNamesInReason(text, map);
      expect(out).toBe(
        `同じ端末から「${map.get('岡本太郎')}」の注文あり、「${map.get('岡本')}」と名前の始まりが同じ`,
      );
      expect(out).not.toContain('岡本');
      expect(out).not.toContain('太郎');
    }
  });

  it('置き換えた後の文字をもう一度置き換えない（1回の走査）', () => {
    // 実在する名前が「お客さん1」「お客さん2」で、割り当てが入れ替わるとき、順に置き換えると2つが同じ別名になる
    const map = new Map([
      ['お客さん2', 'お客さん1'],
      ['お客さん1', 'お客さん2'],
    ]);
    expect(
      replaceNamesInReason('同じ端末から「お客さん2」の注文あり、「お客さん1」と同じ', map),
    ).toBe('同じ端末から「お客さん1」の注文あり、「お客さん2」と同じ');
  });

  it('候補が複数あるときの理由（「、」でつないだ文）の名前を、すべて置き換える', () => {
    const map = aliases(['岡本', '岡本太郎', '岡本花子']);
    const text = '「岡本太郎」と名前の始まりが同じ、「岡本花子」と名前の始まりが同じ';
    expect(replaceNamesInReason(text, map)).toBe(
      `「${map.get('岡本太郎')}」と名前の始まりが同じ、「${map.get('岡本花子')}」と名前の始まりが同じ`,
    );
  });

  it('同じ名前が文に2回あれば、2回とも同じ別名に置き換える', () => {
    const map = aliases(['岡本']);
    expect(replaceNamesInReason('「岡本」と「岡本」', map)).toBe(
      `「${map.get('岡本')}」と「${map.get('岡本')}」`,
    );
  });

  it('名前に正規表現の記号（. * ( ) ?）が入っていても、その文字のまま探して置き換える', () => {
    const map = aliases(['山田.*', '山田(株)?', '山田']);
    const out = replaceNamesInReason('「山田.*」「山田(株)?」「山田」', map);
    expect(out).toBe(`「${map.get('山田.*')}」「${map.get('山田(株)?')}」「${map.get('山田')}」`);
  });

  it('割り当てにある名前を長い順に「」ごと置き換える。名前に「」」が入っても、名前の一部が残らない', () => {
    const map = new Map([
      ['山', 'お客さん1'],
      ['山」田', 'お客さん2'],
    ]);
    expect(replaceNamesInReason('同じ端末から「山」田」の注文あり、「山」と同じ', map)).toBe(
      '同じ端末から「お客さん2」の注文あり、「お客さん1」と同じ',
    );
    const out = replaceNamesInReason('「山」田」', map);
    expect(out).not.toContain('田');
  });

  it('割り当てにない名前は、最初の「」」までを1つの名前として「（伏せた）」にする（残りの文字は文のまま）', () => {
    expect(replaceNamesInReason('「消えた」人」', new Map())).toBe(`「${MASKED_TEXT}」人」`);
  });

  it('名前の「」を含まない文と、空の文は、そのまま', () => {
    const map = aliases(['岡本']);
    expect(replaceNamesInReason('', map)).toBe('');
    expect(replaceNamesInReason('書き方をそろえると同じ', map)).toBe('書き方をそろえると同じ');
  });

  it('割り当てにない名前は「（伏せた）」にする（割り当てが空なら、「」の中がすべて「（伏せた）」）', () => {
    expect(replaceNamesInReason('「岡本」', new Map())).toBe(`「${MASKED_TEXT}」`);
    const map = aliases(['岡本']);
    expect(replaceNamesInReason('同じ端末から「岡本」の注文あり、「消えた人」と同じ', map)).toBe(
      `同じ端末から「${map.get('岡本')}」の注文あり、「${MASKED_TEXT}」と同じ`,
    );
  });

  it('「」のない文は、名前と同じ文字があっても、そのまま（「」の中を1つの名前として置き換える）', () => {
    const map = aliases(['岡本']);
    expect(replaceNamesInReason('岡本が同じ端末', map)).toBe('岡本が同じ端末');
  });

  it('「」の中は1つの名前なので、割り当てにある名前を含む長い名前は、含む名前としては置き換えず、割り当てにないので「（伏せた）」', () => {
    const map = aliases(['岡本']);
    expect(replaceNamesInReason('「岡本太郎」と同じ', map)).toBe(`「${MASKED_TEXT}」と同じ`);
  });
});

describe('備考と通知先メールを伏せる文字', () => {
  it('「（伏せた）」。設計書 §2.14 の、オーナーと開発者に見える決まった文字', () => {
    expect(MASKED_TEXT).toBe('（伏せた）');
  });
});
