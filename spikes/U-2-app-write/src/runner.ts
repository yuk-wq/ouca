// まとめて確認の進め方（DESIGN.md §2）。手順の単位で進め、結果のある手順は飛ばす。GAS を呼ばない。
import type { Judgement } from './judgement';

export type Step = { id: string; title: string; run: () => Judgement };

/** 始めてからこの時間を超えたら、次の手順に進まない */
const LIMIT_MS = 240_000;

/** 例外の文は出さない。含むかどうかを書いてよい、決まった語 */
const KEYWORDS = [
  '入力規則',
  'data validation',
  '保護',
  'protected',
  '権限',
  'permission',
  '範囲',
  'range',
  'invalid',
  'too many',
  'timed out',
];

/** 例外は、種類と、決まった語を含むかどうかだけを書く */
export function describeError(error: unknown): string {
  const e = error as { name?: unknown; message?: unknown } | null;
  const name = typeof e?.name === 'string' ? e.name : typeof error;
  const message = typeof e?.message === 'string' ? e.message.toLowerCase() : '';
  const found = KEYWORDS.filter((k) => message.includes(k.toLowerCase()));
  return `例外 ${name}（${found.length > 0 ? `含む語: ${found.join('、')}` : '決まった語なし'}）`;
}

export function runSteps(input: {
  steps: readonly Step[];
  done: ReadonlySet<string>;
  now: () => number;
  record: (step: Step, judgement: Judgement) => void;
}): 'finished' | 'stopped' {
  const started = input.now();
  for (const step of input.steps) {
    if (input.done.has(step.id)) continue;
    if (input.now() - started > LIMIT_MS) return 'stopped';
    let judgement: Judgement;
    try {
      judgement = step.run();
    } catch (error) {
      judgement = { verdict: 'NG', actual: describeError(error) };
    }
    input.record(step, judgement);
  }
  return 'finished';
}
