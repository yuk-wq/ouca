// 注文明細の行の、カテゴリ、選択肢、選択肢の料金のセルの読み方（T3-5、#110。data-model.md §6）。
// 列を足す前の過去の行（セルが空、またはない）は、カテゴリを ''、選択肢を {}、選択肢の料金を 0 として読む。

export type OrderLineChoiceCells = { category?: unknown; choices?: unknown; choicesFee?: unknown };

const text = (v: unknown): string =>
  typeof v === 'string' ? v.replace(/^[\s　]+|[\s　]+$/g, '') : '';

function readChoices(v: unknown): Record<string, string> {
  const s = text(v);
  if (s === '') return {};
  try {
    const parsed: unknown = JSON.parse(s);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, value] of Object.entries(parsed)) if (typeof value === 'string') out[k] = value;
    return out;
  } catch {
    return {};
  }
}

function readFee(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(text(v));
  return text(v) === '' && typeof v !== 'number' ? 0 : Number.isFinite(n) ? n : 0;
}

export function readOrderLineChoices(cells: OrderLineChoiceCells): {
  category: string;
  choices: Record<string, string>;
  choicesFee: number;
} {
  return {
    category: text(cells.category),
    choices: readChoices(cells.choices),
    choicesFee: readFee(cells.choicesFee),
  };
}
