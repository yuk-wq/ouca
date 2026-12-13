// T3-1（#16）受付停止の文言の既定（設定タブ）と、注文の CLOSED の文言が同じ文であること（validation.md §7）。
import { describe, expect, it } from 'vitest';
import { validateOrder } from '../src/shared/order-validation';
import { SETTING_ROWS } from '../src/server/sheets/schema';
import { makeCatalog, makeOrder } from './helpers/order-fixtures';

describe('シナリオ: 受付停止の文言の既定は、注文の CLOSED の文言と同じ: 受付停止の文言', () => {
  it('設定タブの既定値と、注文の CLOSED の文言は同じ文', () => {
    const def = SETTING_ROWS.find((r) => r.field === 'closedMessage')?.defaultValue;
    const r = validateOrder(makeOrder(), makeCatalog({ accepting: false }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toBe(def);
  });
});
