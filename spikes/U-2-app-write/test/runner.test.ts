// #71 U-2 のまとめて確認の進め方（手順の単位、時間の上限、例外）のテスト。
import { describe, expect, it } from 'vitest';
import { describeError, runSteps, type Step } from '../src/runner';

const steps = (log: string[]): Step[] =>
  ['A1', 'A2', 'A3'].map((id) => ({
    id,
    title: id,
    run: () => {
      log.push(id);
      return { verdict: 'OK', actual: '' };
    },
  }));

describe('シナリオ: 初期設定から注文の記録までが GAS の上で通る（手順の進め方）', () => {
  it('240秒を超えたら次の手順に進まず、結果のある手順は飛ばして続ける', () => {
    const ran: string[] = [];
    const recorded: string[] = [];
    let clock = 0;
    const record = (s: Step) => {
      recorded.push(s.id);
      clock += 130_000;
    };
    const first = runSteps({ steps: steps(ran), done: new Set(), now: () => clock, record });
    expect(first).toBe('stopped');
    expect(recorded).toEqual(['A1', 'A2']);
    const second = runSteps({
      steps: steps(ran),
      done: new Set(recorded),
      now: () => clock,
      record,
    });
    expect(second).toBe('finished');
    expect(ran).toEqual(['A1', 'A2', 'A3']);
  });
  it('240秒ちょうどなら次の手順に進む', () => {
    let clock = 0;
    const out = runSteps({
      steps: steps([]),
      done: new Set(),
      now: () => clock,
      record: () => {
        clock += 120_000;
      },
    });
    expect(out).toBe('finished');
  });
  it('手順が例外なら NG と例外の種類を書いて、次の手順へ進む', () => {
    const results: string[][] = [];
    const list: Step[] = [
      {
        id: 'A1',
        title: 'a',
        run: () => {
          throw new TypeError('secret owner@example.com');
        },
      },
      { id: 'A2', title: 'b', run: () => ({ verdict: 'OK', actual: '' }) },
    ];
    runSteps({
      steps: list,
      done: new Set(),
      now: () => 0,
      record: (s, j) => results.push([s.id, j.verdict, j.actual]),
    });
    expect(results.map((r) => r.slice(0, 2))).toEqual([
      ['A1', 'NG'],
      ['A2', 'OK'],
    ]);
    expect(results[0]![2]).toContain('TypeError');
    expect(results[0]![2]).not.toContain('example.com');
    expect(results[0]![2]).not.toContain('secret');
  });
  it('例外の説明は、種類と、決まった語を含むかどうかだけ', () => {
    const e = new Error('セルの入力規則に違反しています owner@example.com');
    e.name = 'Exception';
    expect(describeError(e)).toBe('例外 Exception（含む語: 入力規則）');
    expect(describeError(new Error('xyz'))).toBe('例外 Error（決まった語なし）');
    expect(describeError('boom')).toBe('例外 string（決まった語なし）');
  });
});
