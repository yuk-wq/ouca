// placeOrder（T4-4。#29）。通知メール・送信失敗の記録・`_記録` タブ・行数超過防止のテスト。
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Gas } from '../../../test/fakes/gas';
import {
  NOW_JST_1121_ISO,
  OWNER_MAIL,
  columnOf,
  dbRows,
  errorRows,
  lineRows,
  orderBook,
  orderCatalog,
  orderOf,
} from '../../../test/helpers/order-book';
import { A, B } from '../../../test/helpers/order-fixtures';
import { eventsBetween, lockSpan, run } from '../../../test/helpers/place-order';
import { COLOR_CODES } from '../sheets/schema';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('シナリオ: 通知先メールがあれば、ロックを外した後に注文の通知を送る', () => {
  it('公開中の通知先メールの宛先に、メールが1通、文字だけの本文で送られ、本文に受付番号と合計が含まれる', () => {
    const gas = orderBook();
    run(orderOf({ name: '岡本', delivery: '郵送' }));
    expect(gas.mails).toHaveLength(1);
    const mail = gas.mails[0]!;
    expect(mail.to).toBe(OWNER_MAIL);
    expect(mail.subject).toBe('新しい注文 261121-01 岡本');
    expect(mail.body).toContain('261121-01');
    expect(mail.body).toContain('合計: 800円');
    expect(mail.options).toBeUndefined();
  });

  it('注文の書き込みと flush が済み、ロックを外した後に送る。ロックは1回だけ取る', () => {
    const gas = orderBook();
    run(orderOf());
    const { lock, release, count } = lockSpan(gas);
    const flush = gas.events.indexOf('flush');
    const write = gas.events.findIndex((e) => e.startsWith('sheet:DB:setValues'));
    const mail = gas.events.indexOf('mail:send');
    expect(count).toEqual({ lock: 1, release: 1 });
    expect(lock).toBeLessThan(write);
    expect(write).toBeLessThan(flush);
    expect(flush).toBeLessThan(release);
    expect(release).toBeLessThan(mail);
  });
});

describe('シナリオ: 通知先メールは、設定タブの下書きでなく公開中の設定から読む', () => {
  it('設定タブの通知先メールを書き換えたが公開していないとき、公開中の設定の宛先にメールが送られる。設定タブは読まない', () => {
    const gas = orderBook({ draftSettings: [['通知先メール', 'draft@example.com']] });
    run(orderOf());
    expect(gas.mails.map((m) => m.to)).toEqual([OWNER_MAIL]);
    expect(gas.events).not.toContain('read:設定');
  });
});

describe('シナリオ: 通知先メールが空なら送らない', () => {
  it('公開中の通知先メールが空なら、メールは送られず、`_記録` にも書かない', () => {
    const gas = orderBook({ notifyEmail: '' });
    expect(run(orderOf()).ok).toBe(true);
    expect(gas.mails).toEqual([]);
    expect(gas.events).not.toContain('mail:send');
    expect(errorRows(gas)).toEqual([]);
  });

  it('公開中のサーバー用の設定が読めない文字でも、注文は成功し、メールは送らない', () => {
    const gas = orderBook({ rawServerSettings: 'これは JSON ではない' });
    expect(run(orderOf()).ok).toBe(true);
    expect(dbRows(gas)).toHaveLength(1);
    expect(gas.mails).toEqual([]);
  });
});

describe('シナリオ: メールの送信に失敗しても注文は成功として扱い、失敗が `_記録` タブに記録される', () => {
  const LIMIT_MESSAGE = 'Service invoked too many times for one day: email.';

  it('結果は成功で、DB タブに記録されている', () => {
    const gas = orderBook();
    gas.config.mailThrows = LIMIT_MESSAGE;
    const result = run(orderOf());
    expect(result).toMatchObject({ ok: true, orderNo: '261121-01' });
    expect(dbRows(gas)).toHaveLength(1);
  });

  it('`_記録` タブに、日時、種類「通知メール」、受付番号、内容（プログラムが決めた短い理由の文）の1行が足される', () => {
    const gas = orderBook();
    gas.config.mailThrows = LIMIT_MESSAGE;
    gas.config.mailQuota = 0;
    run(orderOf());
    expect(errorRows(gas)).toEqual([
      {
        日時: NOW_JST_1121_ISO,
        種類: '通知メール',
        受付番号: '261121-01',
        内容: '1日の送信数の上限に達した',
      },
    ]);
    expect(gas.tab('_記録')!.numberFormat(2, columnOf('_記録', '受付番号'))).toBe('@');
  });

  it('内容に、メールアドレスと例外の文は書かれない（ログにも出さない）', () => {
    const spies = (['log', 'info', 'warn', 'error'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => undefined),
    );
    const to = 'owner-notify@';
    const gas = orderBook({ notifyEmail: to });
    gas.config.mailThrows = `無効なメールアドレス: ${to} 想定外の文`;
    run(orderOf());
    const logged = JSON.stringify(errorRows(gas));
    expect(logged).not.toContain(to);
    expect(logged).not.toContain('想定外の文');
    expect(logged).not.toContain('無効なメールアドレス');
    expect(errorRows(gas)[0]!['内容']).toBe('宛先の形式が正しくない');
    for (const spy of spies) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain(to);
      expect(JSON.stringify(spy.mock.calls)).not.toContain('想定外の文');
    }
  });

  it('そのほかの例外は「そのほかの原因で送信できなかった」', () => {
    const gas = orderBook();
    gas.config.mailThrows = 'Exception: 想定外のエラー';
    run(orderOf());
    expect(errorRows(gas)[0]!['内容']).toBe('そのほかの原因で送信できなかった');
  });

  it('送信に失敗した注文の再送は、前回の結果を返し、メールも失敗の記録も増やさない', () => {
    const gas = orderBook();
    gas.config.mailThrows = LIMIT_MESSAGE;
    const first = run(orderOf());
    expect(run(orderOf())).toEqual(first);
    expect(errorRows(gas)).toHaveLength(1);
    expect(gas.events.filter((e) => e === 'mail:send')).toHaveLength(1);
  });

  it('`_記録` に書けなくても、注文は成功のままで、ロックは外れている', () => {
    const gas = orderBook();
    gas.config.mailThrows = LIMIT_MESSAGE;
    gas.config.throwOnTab = '_記録';
    expect(run(orderOf()).ok).toBe(true);
    expect(dbRows(gas)).toHaveLength(1);
    const { count } = lockSpan(gas);
    expect(count.lock).toBe(count.release);
  });
});

// #233
describe('シナリオ: 宛先の形式の誤りを、例外の文の言語に関わらず記録する', () => {
  it('公開中の通知先メールが「a@」で、送信の例外の文が日本語のとき、注文は成功し、理由は「宛先の形式が正しくない」', () => {
    const gas = orderBook({ notifyEmail: 'a@' });
    gas.config.mailThrows = 'Exception: 無効なメールアドレス: a@';
    const result = run(orderOf());
    expect(result).toMatchObject({ ok: true, orderNo: '261121-01' });
    expect(dbRows(gas)).toHaveLength(1);
    expect(errorRows(gas).map((r) => r['内容'])).toEqual(['宛先の形式が正しくない']);
  });
});

// #233
describe('シナリオ: 1日の送信数の上限を、例外の文の言語に関わらず記録する', () => {
  it('残りの送信数が 0 で、送信の例外の文が日本語のとき、注文は成功し、理由は「1日の送信数の上限に達した」', () => {
    const gas = orderBook();
    gas.config.mailThrows = 'Exception: 1 日にサービスを実行した回数が多すぎます: email。';
    gas.config.mailQuota = 0;
    const result = run(orderOf());
    expect(result).toMatchObject({ ok: true, orderNo: '261121-01' });
    expect(dbRows(gas)).toHaveLength(1);
    expect(errorRows(gas).map((r) => r['内容'])).toEqual(['1日の送信数の上限に達した']);
  });

  it('残りの送信数が読めないときは、注文は成功し、理由は「そのほかの原因で送信できなかった」', () => {
    const gas = orderBook();
    gas.config.mailThrows = 'Exception: 想定外のエラー';
    gas.config.mailQuota = 'throw';
    expect(run(orderOf()).ok).toBe(true);
    expect(errorRows(gas).map((r) => r['内容'])).toEqual(['そのほかの原因で送信できなかった']);
  });
});

describe('シナリオ: 失敗の記録の追記は、短いロックの中で行う', () => {
  it('メールの送信が失敗し、注文のロックはすでに外れているとき、追記は別のロックの中で行われ、その中で flush が呼ばれる', () => {
    const gas = orderBook();
    gas.config.mailThrows = 'Service invoked too many times for one day: email.';
    run(orderOf());
    const first = lockSpan(gas, 0);
    const second = lockSpan(gas, 1);
    expect(first.count).toEqual({ lock: 2, release: 2 });
    const mail = gas.events.indexOf('mail:send');
    expect(first.release).toBeLessThan(mail);
    expect(mail).toBeLessThan(second.lock);
    const append = gas.events.findIndex(
      (e, i) => i > mail && e.startsWith('sheet:_記録:setValues'),
    );
    expect(second.lock).toBeLessThan(append);
    const flush = gas.events.findIndex((e, i) => i > append && e === 'flush');
    expect(flush).toBeGreaterThan(append);
    expect(flush).toBeLessThan(second.release);
    expect(append).toBeLessThan(second.release);
  });

  it('注文のロックの中では、`_記録` に書かない', () => {
    const gas = orderBook();
    gas.config.mailThrows = 'x';
    run(orderOf());
    const { lock, release } = lockSpan(gas, 0);
    expect(eventsBetween(gas, lock, release).filter((e) => e.startsWith('sheet:_記録:'))).toEqual(
      [],
    );
  });
});

describe('失敗の記録のロックが取れないとき', () => {
  it('`_記録` に書かずに捨てる。注文は成功のままで、例外にしない', () => {
    const gas = orderBook();
    gas.config.mailThrows = 'Service invoked too many times for one day: email.';
    gas.config.lockQueue = [true, false];
    expect(run(orderOf()).ok).toBe(true);
    expect(errorRows(gas)).toEqual([]);
    expect(dbRows(gas)).toHaveLength(1);
    expect(gas.events.filter((e) => e.startsWith('sheet:_記録:setValues'))).toEqual([]);
  });
});

describe('シナリオ: `_記録` タブがなければ、記録のときに作られる', () => {
  it('`_記録` タブがないとき、メールの送信が失敗した注文を送ると、タブが非表示、青、保護で作られ、1行が足される', () => {
    const gas = orderBook({ errorLog: null });
    expect(gas.tab('_記録')).toBeNull();
    gas.config.mailThrows = 'Service invoked too many times for one day: email.';
    expect(run(orderOf()).ok).toBe(true);
    const tab = gas.tab('_記録')!;
    expect(tab.hidden).toBe(true);
    expect(tab.tabColor).toBe(COLOR_CODES.blue);
    expect(tab.protections.some((p) => p.scope === 'sheet')).toBe(true);
    expect(tab.displayRow(1, 4)).toEqual(['日時', '種類', '受付番号', '内容']);
    expect(errorRows(gas)).toHaveLength(1);
  });

  it('メールが送れたとき、`_記録` タブは作らない', () => {
    const gas = orderBook({ errorLog: null });
    run(orderOf());
    expect(gas.tab('_記録')).toBeNull();
  });
});

describe('シナリオ: 通知メールの本文の明細に、選んだ候補が入る', () => {
  it('通知先メールが設定されていて、挽き方 中挽き で注文を送ると、メールの本文の明細に、選んだ候補 中挽き と選択肢の料金が入る', () => {
    const gas = orderBook({ catalog: orderCatalog({ choices: true }) });
    run(orderOf({ lines: [{ productId: A, grams: 100, choices: { 挽き方: '中挽き' } }] }));
    expect(gas.mails[0]!.body).toContain('・ケニア 100g（中挽き） 選択肢の料金 50円');
  });
});

describe('`_記録`、DB、注文明細の行数', () => {
  function shrinkToData(gas: Gas, tab: string) {
    const sheet = SpreadsheetApp.getActive()!.getSheetByName(tab)!;
    const last = sheet.getLastRow();
    sheet.deleteRows(last + 1, sheet.getMaxRows() - last);
    gas.resetRecords();
    return sheet;
  }

  it('`_記録` に追記する行が getMaxRows() を超えるなら、先に insertRowsAfter で行を足してから書く', () => {
    const gas = orderBook({
      errorLog: [
        ['2026-11-20T00:00:00+09:00', '通知メール', '261120-01', '1日の送信数の上限に達した'],
        ['2026-11-20T00:01:00+09:00', '通知メール', '261120-02', '1日の送信数の上限に達した'],
      ],
    });
    const sheet = shrinkToData(gas, '_記録');
    expect(sheet.getMaxRows()).toBe(3);
    gas.config.mailThrows = 'Service invoked too many times for one day: email.';
    run(orderOf());
    const insert = gas.events.findIndex((e) => e.startsWith('sheet:_記録:insertRowsAfter:3:'));
    const append = gas.events.findIndex((e) => e.startsWith('sheet:_記録:setValues'));
    expect(insert).toBeGreaterThanOrEqual(0);
    expect(insert).toBeLessThan(append);
    expect(errorRows(gas)).toHaveLength(3);
    expect(errorRows(gas)[2]).toMatchObject({ 受付番号: '261121-01', 種類: '通知メール' });
  });

  it('行数に余裕があるときは、行を足さない', () => {
    const gas = orderBook();
    gas.resetRecords();
    gas.config.mailThrows = 'x';
    run(orderOf());
    expect(gas.events.filter((e) => e.includes('insertRowsAfter'))).toEqual([]);
  });

  it('DB タブと注文明細タブも、行数が足りないときは、先に行を足してから書く', () => {
    const gas = orderBook();
    shrinkToData(gas, 'DB');
    shrinkToData(gas, '注文明細');
    const result = run(
      orderOf({
        lines: [
          { productId: A, grams: 100 },
          { productId: B, grams: 100 },
        ],
      }),
    );
    expect(result.ok).toBe(true);
    expect(dbRows(gas)).toHaveLength(1);
    expect(lineRows(gas)).toHaveLength(2);
    expect(gas.events.some((e) => e.startsWith('sheet:DB:insertRowsAfter:'))).toBe(true);
    expect(gas.events.some((e) => e.startsWith('sheet:注文明細:insertRowsAfter:'))).toBe(true);
  });
});
