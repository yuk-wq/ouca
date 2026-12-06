// DESIGN.md の §2（判定の表）を読む。テストの期待値を、DESIGN.md から決めるため。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const md = readFileSync(resolve(import.meta.dirname, '../DESIGN.md'), 'utf8');
const section = md.split('## 2. 判定の表')[1]!.split('\n## 3.')[0]!;

export interface DesignVerdict {
  scenario: string;
  verdict: string;
  impact: string;
}

export function designVerdicts(): DesignVerdict[] {
  const out: DesignVerdict[] = [];
  let scenario = '';
  for (const line of section.split('\n')) {
    if (!line.startsWith('|')) continue;
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim());
    if (cells.length < 4 || cells[0] === 'シナリオ' || /^-+$/.test(cells[0]!)) continue;
    if (cells[0]) scenario = cells[0].match(/^(P\d+(?:-[A-Za-z]+)*)/)?.[1] ?? '';
    out.push({ scenario, verdict: cells[1]!, impact: cells[3]! });
  }
  return out;
}

export function designImpact(scenario: string, verdict: string): string {
  const hit = designVerdicts().find((v) => v.scenario === scenario && v.verdict === verdict);
  if (!hit) throw new Error(`DESIGN.md の表に ${scenario} / ${verdict} がない`);
  return hit.impact;
}

// サーバー（t17Summarize_）が判定するシナリオと、デプロイの検証（deploy-check.mjs）が判定するシナリオ
export const SERVER_SCENARIOS = [
  'P1',
  'P1-ctl',
  'P2',
  'P2-err',
  'P3',
  'P3-throw',
  'P4',
  'P5-entry',
  'P5-entry-missing',
  'P6',
];
export const DEPLOY_SCENARIOS = ['P5', 'P5-snap', 'P5-missing'];

// 判定の名前（表の2列目）。テストの中に写さず、ここで表から引く
export function verdictsOf(scenario: string): string[] {
  return designVerdicts()
    .filter((v) => v.scenario === scenario)
    .map((v) => v.verdict);
}
