// DESIGN.md の §2.2（ログから判定するもの）の表を読む。テストの期待値を、DESIGN.md から決めるため。§2.3 の表は読まない。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const md = readFileSync(resolve(import.meta.dirname, '../DESIGN.md'), 'utf8');
const section = md.split('### 2.2 ')[1]!.split('\n### 2.3')[0]!;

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
    if (cells[0]) scenario = cells[0].match(/^([A-Z]\d*(?:-[A-Za-z0-9]+)*)/)?.[1] ?? '';
    out.push({ scenario, verdict: cells[1]!, impact: cells[3]! });
  }
  return out;
}

export function designImpact(scenario: string, verdict: string): string {
  const hit = designVerdicts().find((v) => v.scenario === scenario && v.verdict === verdict);
  if (!hit) throw new Error(`DESIGN.md の表に ${scenario} / ${verdict} がない`);
  return hit.impact;
}

// 判定の名前（表の2列目）。テストの中に写さず、ここで表から引く
export function verdictsOf(scenario: string): string[] {
  return designVerdicts()
    .filter((v) => v.scenario === scenario)
    .map((v) => v.verdict);
}

// 表のシナリオの一覧（表に出てくる順）
export function designScenarios(): string[] {
  return [...new Set(designVerdicts().map((v) => v.scenario))];
}
