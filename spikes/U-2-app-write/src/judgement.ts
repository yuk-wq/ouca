// 判定の形と、複数の確認をまとめる純粋関数。
export type Judgement = { verdict: 'OK' | 'NG' | '記録'; actual: string };

/** 違うところの一覧から判定を作る。なければ OK。実測には、記録と違うところを並べる */
export function judged(problems: readonly string[], record: string): Judgement {
  return problems.length === 0
    ? { verdict: 'OK', actual: record }
    : {
        verdict: 'NG',
        actual: [`違う: ${problems.join('、')}`, record].filter(Boolean).join('。'),
      };
}

/** [違うときに書く文, 合っているか] の一覧から、合っていないものの文を返す */
export const failures = (checks: readonly (readonly [string, boolean])[]): string[] =>
  checks.filter(([, ok]) => !ok).map(([text]) => text);
