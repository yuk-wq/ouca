// #272
// 通知先メールを保存だけで反映する。設定の保存（saveSettings）、公開（previewPublish、publish）、注文（placeOrder）を、同じテストダブルのスプレッドシートの上で続けて動かす。ダミーデータだけを使う。
// テストダブルの違い得る点: sendEmail は宛先の形式を検査しない（本物は a@ で例外になる。U-2 の A9）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Gas } from '../../../test/fakes/gas';
import { removeRow, setSetting } from '../../../test/helpers/menu-fixtures';
import {
  CLOCK,
  PUBLISHED_DATA,
  beanId,
  bookWith,
  cellOf,
  eightBeans,
} from '../../../test/helpers/publish-book';
import { ctxOf, rowsOf, seedRandom } from '../../../test/helpers/sheet-book';
import type { PublishChanges } from '../../shared/admin-api';
import type { MenuSheets } from '../../shared/menu/types';
import * as mod from '../module';
import { placeOrder } from '../order/place-order';
import { publishMenu } from '../publish/publish';
import { SETTING_ROWS, TABS } from '../sheets/schema';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const V = '1.0.0';
const NOW = new Date('2026-12-20T03:00:00Z');
const A = 'a@example.com';
const B = 'b@example.com';
const ROW = SETTING_ROWS.findIndex((s) => s.field === 'notifyEmail') + 2;
const FORMAT_ERROR = '形式エラー（例: name@example.com、複数はカンマ区切り）';

const call = (op: string, args: unknown = {}) =>
  mod.admin(ctxOf(V), { op, systemVersion: V, args });
const headersOf = (tab: string) => TABS.find((t) => t.name === tab)!.columns.map((c) => c.header);

/** 通知先メールが email の下書きを公開済みのスプレッドシート。記録は空にして返す */
function published(email: string, edit: (s: MenuSheets) => void = () => {}): Gas {
  seedRandom();
  const sheets = eightBeans();
  setSetting(sheets, '通知先メール', email);
  edit(sheets);
  const gas = bookWith(sheets);
  for (const tab of ['DB', '注文明細']) gas.addTab(tab, [headersOf(tab)]);
  publishMenu(ctxOf(V), CLOCK);
  expect(gas.alerts).toEqual([]);
  gas.resetRecords();
  return gas;
}

const save = (value: string, revision = 0) =>
  call('saveSettings', { changes: { notifyEmail: { value, revision } } });
const preview = (): { draftHash: string; changes: PublishChanges } => {
  const res = call('previewPublish');
  if (!res.ok) throw new Error(`拒否された: ${res.code}`);
  return res.data as { draftHash: string; changes: PublishChanges };
};
/** 通知先メールのセルを、管理画面を使わずに直接直す */
const editDirectly = (value: string) =>
  SpreadsheetApp.getActive()!.getSheetByName('設定')!.getRange(ROW, 2).setValue(value);
const storedEmail = (gas: Gas) => cellOf(gas, '設定', ROW, 2);

function order(gas: Gas) {
  return placeOrder(
    ctxOf(V),
    {
      requestId: '123e4567-e89b-42d3-a456-000000000001',
      systemVersion: V,
      catalogVersion: cellOf(gas, PUBLISHED_DATA, 1, 2),
      name: '岡本',
      delivery: '手渡し',
      note: '',
      lines: [{ productId: beanId(1), grams: 100 }],
      favorites: [],
      deviceId: '',
    },
    NOW,
  );
}

describe('シナリオ: 保存した送り先に、次の注文の通知メールを送る', () => {
  it('b@example.com にして保存し、公開しないうちに注文が入ると、b@example.com に1通送る', () => {
    const gas = published(A);
    expect(save(B)).toEqual({ ok: true, data: { revisions: { notifyEmail: 1 } } });
    expect(order(gas).ok).toBe(true);
    expect(gas.mails.map((m) => m.to)).toEqual([B]);
  });
});

describe('シナリオ: 送り先を空にして保存すると、通知メールを送らない', () => {
  it.each(['', ' 　'])(
    '「%s」を保存した後の注文は、メールを送らず、`_記録` にも書かない',
    (value) => {
      const gas = published(A);
      expect(save(value).ok).toBe(true);
      expect(order(gas).ok).toBe(true);
      expect(gas.mails).toEqual([]);
      expect(rowsOf(gas, '_記録')).toEqual([]);
    },
  );
});

describe('シナリオアウトライン: 形式が正しくない送り先は保存できない', () => {
  it.each(['a@', 'a.example.com', 'a@example', 'a@example.com, b@'])(
    '「%s」は保存されず、通知先メールの誤りが返り、文言に入力した値が含まれない',
    (value) => {
      const gas = published(A);
      const res = save(value);
      expect(res).toEqual({
        ok: false,
        code: 'INVALID',
        detail: expect.any(String),
        errors: [
          {
            tab: '設定',
            places: [{ row: ROW, rowId: null }],
            column: '通知先メール',
            setting: 'notifyEmail',
            message: `設定 ${ROW}行目『通知先メール』${FORMAT_ERROR}`,
            target: '通知メールの送り先',
            content: FORMAT_ERROR,
          },
        ],
      });
      expect(JSON.stringify(res)).not.toContain(value);
      expect(storedEmail(gas)).toBe(A);
      expect(gas.sheetWrites).toEqual([]);
      expect(gas.lockCalls).toEqual([]);
    },
  );

  it('ほかの設定と一緒に送ったときも、どの設定も保存しない', () => {
    const gas = published(A);
    const res = call('saveSettings', {
      changes: {
        guide: { value: '新しい案内', revision: 0 },
        notifyEmail: { value: 'a@', revision: 0 },
      },
    });
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('シートに直接入れた誤った送り先が残っていても、ほかの設定は保存できる', () => {
    published(A);
    editDirectly('a@');
    const res = call('saveSettings', { changes: { guide: { value: '新しい案内', revision: 0 } } });
    expect(res.ok).toBe(true);
  });
});

// #289
describe('シナリオ: 通知メールの形式が正しくないときの誤り文言が端的な 1 行になる', () => {
  it('「a@」は保存されず、形式エラーの1行が返り、入力した値が含まれない', () => {
    const gas = published(A);
    const res = save('a@');
    expect(res).toMatchObject({
      ok: false,
      errors: [{ content: '形式エラー（例: name@example.com、複数はカンマ区切り）' }],
    });
    expect(JSON.stringify(res)).not.toContain('a@');
    expect(storedEmail(gas)).toBe(A);
  });
});

describe('シナリオ: カンマで区切った複数の送り先を保存できる', () => {
  it('「a@example.com, b@example.com」は保存され、次の注文の通知をその宛先に送る', () => {
    const gas = published('');
    expect(save(`${A}, ${B}`).ok).toBe(true);
    expect(storedEmail(gas)).toBe(`${A}, ${B}`);
    order(gas);
    expect(gas.mails.map((m) => m.to)).toEqual([`${A}, ${B}`]);
  });
});

describe('シナリオ: 通知先メールを変えても、未公開の変更にならない', () => {
  it('変更内容の確認の件数は 0 で、「そのほかの変更」も出ず、ホームと豆の一覧も「なし」にする', () => {
    published(A);
    save(B);
    expect(preview().changes).toMatchObject({ count: 0, otherChanged: false });
    const none = { hasUnpublishedChanges: false, unpublishedCount: 0 };
    expect(call('getHome')).toMatchObject({ ok: true, data: none });
    expect(call('getUnpublishedCount')).toMatchObject({ ok: true, data: none });
  });
});

describe('シナリオ: 変更内容の確認の後に送り先を保存しても、公開できる', () => {
  it('確認の draftHash のまま公開でき、DRAFT_CHANGED にならない', () => {
    published(A);
    const { draftHash } = preview();
    expect(save(B).ok).toBe(true);
    expect(preview().draftHash).toBe(draftHash);
    expect(call('publish', { draftHash })).toMatchObject({ ok: true });
  });
});

describe('シナリオ: シートに直接入れた誤った送り先は、メニューの公開を止めない', () => {
  it('「a.example.com」のまま、管理画面からも、メニュー OUCA からも公開できる', () => {
    const gas = published(A);
    editDirectly('a.example.com');
    expect(call('publish', { draftHash: preview().draftHash })).toMatchObject({ ok: true });
    publishMenu(ctxOf(V), CLOCK);
    expect(gas.alerts).toEqual([]);
    expect(gas.toasts).toEqual(['8種類を公開しました']);
  });
});

describe('シナリオ: 公開しても、通知先メールを公開データに書かない', () => {
  it('`_公開データ` の D1 が受付の値だけになり、前の公開で書いた通知先メールも残らない', () => {
    const gas = published(A);
    expect(cellOf(gas, PUBLISHED_DATA, 1, 4)).not.toContain(A);
    SpreadsheetApp.getActive()!
      .getSheetByName(PUBLISHED_DATA)!
      .getRange('D1')
      .setValue(JSON.stringify({ notifyEmail: A }));
    expect(call('publish', { draftHash: preview().draftHash }).ok).toBe(true);
    expect(Object.keys(JSON.parse(cellOf(gas, PUBLISHED_DATA, 1, 4)))).toEqual([
      'accepting',
      'closedMessage',
      'notice',
    ]);
    const written = [PUBLISHED_DATA, '_公開の履歴'].flatMap((tab) => rowsOf(gas, tab));
    expect(JSON.stringify(written)).not.toContain(A);
  });
});

describe('シナリオ: 送り先を読めなくても、注文は受け付ける', () => {
  const NOT_SENT = 'そのほかの原因で送信できなかった';

  it('設定タブを読むと例外になっても、注文は記録されて成功し、送れなかったことを `_記録` に残す', () => {
    const gas = published(A);
    gas.config.throwOnTab = '設定';
    expect(order(gas)).toMatchObject({ ok: true });
    expect(rowsOf(gas, 'DB')).toHaveLength(1);
    expect(gas.mails).toEqual([]);
    expect(rowsOf(gas, '_記録').map((r) => r['内容'])).toEqual([NOT_SENT]);
  });

  it('設定タブに通知先メールの行がなくても、公開できて、注文は成功し、送れなかったことを `_記録` に残す', () => {
    const gas = published(A, (s) => removeRow(s.settings, ROW));
    expect(order(gas)).toMatchObject({ ok: true });
    expect(gas.mails).toEqual([]);
    expect(rowsOf(gas, '_記録').map((r) => r['内容'])).toEqual([NOT_SENT]);
  });
});
