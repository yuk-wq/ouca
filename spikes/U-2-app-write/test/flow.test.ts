// #71 U-2 の確認を、テストダブルの GAS の上で、ビルドした本物のモジュールを使って順に通すテスト。
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
// @ts-expect-error .mjs には型がない
import { runWebCheck } from '../web-check-run.mjs';
import { PUBLISH_TEXTS } from '../../../src/server/publish/texts';
import { TABS } from '../../../src/server/sheets/schema';
import * as loader from '../../../src/loader/main';
import { postEvent } from '../../../test/fakes/gas';
import { prepareAndSetUp, resultOf, results, setupEnv, u2Source, type Env } from './env';

let source = '';
beforeAll(async () => {
  source = await u2Source();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const column = (env: Env, tab: string, header: string): number => {
  const view = env.gas.tab(tab)!;
  for (let c = 1; c <= 26; c++) if (view.display(1, c) === header) return c;
  throw new Error(`${tab} に ${header} がない`);
};

/** 開発者が 100g価格に「1,200」と打った状態を作る */
function typePrice(env: Env): void {
  const sheet = SpreadsheetApp.getActive().getSheetByName('豆')!;
  const cell = sheet.getRange(2, column(env, '豆', '100g価格'));
  cell.setNumberFormat('#,##0');
  cell.setValue(1200);
}

/** web-check を、doPost を直接呼んで動かす。案内が出たら、何回か呼んだ後に「3. 受付を再開して公開」を押す */
async function webCheck(env: Env): Promise<string[]> {
  const lines: string[] = [];
  let clock = 0;
  let pressAfter = -1;
  await runWebCheck({
    send: async (body: string) => {
      if (pressAfter > 0 && --pressAfter === 0) env.u2.u2PublishFresh_();
      const text = loader.doPost(postEvent(body)).getContent();
      clock += 100;
      return { response: JSON.parse(text), chars: text.length, ms: 100 };
    },
    sleep: async () => {},
    now: () => clock,
    log: (line: string) => {
      lines.push(line);
      if (line.includes('U-2 確認 ▸ 3.')) pressAfter = 4;
    },
    runId: 'ab12cd',
    uuid: () => crypto.randomUUID(),
  });
  return lines;
}

describe('シナリオ: 初期設定から注文の記録までが GAS の上で通る', () => {
  it('準備は、定義の名前のタブと _コード と結果のタブだけを消し、バンドルとトリガーを置く', () => {
    const env = setupEnv(source);
    env.gas.addTab('豆', [['古い']]);
    env.gas.addTab('U-2 結果', [['古い']]);
    env.gas.addTab('_コード', [['古い']]);
    env.gas.setProperty('OUCA_M_X', '1');
    env.gas.setProperty('OTHER', '1');
    env.gas.cacheSet('OUCA_M_CATALOG_HEAD', 'x');
    env.u2.u2Prepare();
    env.u2.u2Prepare();
    expect(env.gas.tabNames().sort()).toEqual(['_コード', 'シート1', 'メモ'].sort());
    expect(env.gas.properties()).not.toHaveProperty('OUCA_M_X');
    expect(env.gas.properties()).toHaveProperty('OTHER');
    expect(env.gas.properties().OUCA_L_ACTIVE_BUNDLE).toContain('"slot":"A"');
    expect(env.gas.cacheValue('OUCA_M_CATALOG_HEAD')).toBeUndefined();
    expect(env.triggers.map((t) => t.getHandlerFunction())).toEqual(['u2OnOpen_']);
  });

  it('シート1 がなければ、足してから消す', () => {
    const env = setupEnv(source);
    env.gas.removeTab('シート1');
    env.u2.u2Prepare();
    expect(env.gas.tabNames()).toContain('シート1');
  });

  it('メニュー U-2 確認 に、6つの項目が出る', () => {
    const env = setupEnv(source);
    env.u2.u2OnOpen_();
    const menu = env.gas.addedMenus().find((m) => m.caption === 'U-2 確認')!;
    expect(menu.items.map((i) => ('fn' in i ? i.fn : ''))).toEqual([
      'u2CheckAll_',
      'u2PublishClosed_',
      'u2PublishFresh_',
      'u2CheckOrders_',
      'u2GrowHistory_',
      'u2CleanUp_',
    ]);
  });

  it('準備、初期設定、まとめて確認、B、web-check、D、5、6 が本物のモジュールで通る', async () => {
    const env = setupEnv(source);
    prepareAndSetUp(env);
    expect(env.gas.tabNames()).not.toContain('シート1');

    env.u2.u2CheckAll_();
    const ids = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'A11'];
    expect(results(env.gas).map((r) => r.no)).toEqual(ids);
    expect(results(env.gas).filter((r) => r.verdict !== 'OK')).toEqual([
      expect.objectContaining({ no: 'A11', verdict: '記録' }),
    ]);
    // A9 の通知メールは自分あての1通で、宛先は結果に出ない
    expect(env.gas.mails.map((m) => m.to)).toEqual(['owner@example.com']);
    expect(JSON.stringify(results(env.gas))).not.toContain('@example.com');
    expect(env.gas.tabNames()).not.toContain('U-2 作業');

    typePrice(env);
    loader.menuPublish_();
    env.u2.u2PublishClosed_();
    expect(resultOf(env.gas, 'B1')!.verdict).toBe('OK');
    expect(env.gas.toasts.at(-1)).toBe(PUBLISH_TEXTS.published(8, false));

    const lines = await webCheck(env);
    for (const no of ['C1', 'C2', 'C3', 'C4']) {
      expect(lines.find((l) => l.startsWith(`${no} `))).toMatch(new RegExp(`^${no} OK `));
    }

    env.u2.u2CheckOrders_();
    expect(resultOf(env.gas, 'D1')!.verdict).toBe('OK');

    env.u2.u2GrowHistory_();
    const history = env.gas.tab('_公開の履歴')!;
    expect(history.lastRow()).toBe(51);
    const chars = [4, 5, 6, 7].reduce((n, c) => n + history.display(51, c).length, 0);
    expect(chars).toBeGreaterThan(100_000);
    expect(chars).toBeLessThan(130_000);

    env.u2.u2CleanUp_();
    expect(env.triggers).toEqual([]);
    expect(history.name).toBe('_公開の履歴');
    expect(env.gas.tab('_公開の履歴')!.lastRow()).toBe(1);
    expect(resultOf(env.gas, 'D1')).toBeDefined();
  });

  it('A10 は、チェックボックスだけの行が下まであっても、豆の次の行で確認する', () => {
    const env = setupEnv(source);
    prepareAndSetUp(env);
    const sheet = SpreadsheetApp.getActive().getSheetByName('豆')!;
    const rows = sheet.getMaxRows() - 9;
    sheet
      .getRange(10, column(env, '豆', '表示'), rows, 1)
      .setValues(Array.from({ length: rows }, () => [false]));
    env.u2.u2CheckAll_();
    expect(resultOf(env.gas, 'A4')!.actual).toContain(`getLastRow ${sheet.getMaxRows()}`);
    expect(resultOf(env.gas, 'A10')!.verdict).toBe('OK');
  });

  it('web-check の C1 は、足したアイコンの付いた大きいメニューの時間を測る', async () => {
    const env = setupEnv(source);
    prepareAndSetUp(env);
    env.u2.u2CheckAll_();
    const c1 = (await webCheck(env)).find((l) => l.startsWith('C1 '))!;
    expect(Number(/応答 (\d+)字/.exec(c1)![1])).toBeGreaterThan(100_000);
  });

  // #232
  it("A7 は、書式 @ が効かなくても、分かれたセルの先頭に ' を付けて書くので、断片が数式にならず OK になる（書式を見ないテストダブルの動き）", () => {
    const env = setupEnv(source);
    prepareAndSetUp(env, { keepText: false });
    env.u2.u2CheckAll_();
    expect(resultOf(env.gas, 'A7')!.verdict).toBe('OK');
  });

  it('まとめて確認は、変えたセルを元に戻す（残すのは足したアイコン、それを付けた豆のアイコンの欄、注文の行）', () => {
    const env = setupEnv(source);
    prepareAndSetUp(env);
    const read = () =>
      TABS.filter((t) => ['豆', '設定', 'カテゴリ', '項目'].includes(t.name)).map((t) => {
        const view = env.gas.tab(t.name)!;
        return Array.from({ length: 30 }, (_, r) =>
          view.displayRow(r + 1, 15).map((v) => v.slice(0, 50)),
        );
      });
    const before = read();
    env.u2.u2CheckAll_();
    const after = read();
    // 豆のアイコンの欄は、5つの豆だけに足したアイコンが残る
    const icon = column(env, '豆', 'アイコン') - 1;
    expect(
      after[0]!
        .slice(1)
        .map((row) => row[icon])
        .filter(Boolean),
    ).toHaveLength(5);
    // ID は公開で振られるので、1列目を除いて比べる
    const strip = (x: string[][][]) =>
      x.map((tab, t) => tab.map((row) => row.slice(1).filter((_, c) => t !== 0 || c + 1 !== icon)));
    expect(strip(after)).toEqual(strip(before));
    expect(env.gas.tab('_記録')!.lastRow()).toBe(2);
    // DB タブは「入金確認」の入力規則で最後の行が 1000 になる。注文は 2 行目と 3 行目だけで、1001 行目以降には入らない
    const orderNo = column(env, 'DB', '受付番号');
    expect([2, 3, 4].map((r) => env.gas.tab('DB')!.display(r, orderNo) !== '')).toEqual([
      true,
      true,
      false,
    ]);
    expect(env.gas.tab('DB')!.lastRow()).toBe(1000);
    expect(env.gas.tab('アイコン')!.lastRow()).toBe(6);
  });
});

describe('シナリオ: 初期設定から注文の記録までが GAS の上で通る（止まる、例外）', () => {
  it('240秒を超えると止まってトーストで知らせ、押し直すと結果のない手順から続ける', () => {
    const env = setupEnv(source);
    prepareAndSetUp(env);
    let clock = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => (clock += 100_000));
    env.u2.u2CheckAll_();
    const first = results(env.gas).map((r) => r.no);
    expect(first).toEqual(['A1', 'A2']);
    expect(env.gas.toasts.at(-1)).toContain('もう一度');
    for (let i = 0; i < 6; i++) env.u2.u2CheckAll_();
    expect(results(env.gas).map((r) => r.no)).toEqual([
      'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'A11',
    ]); // prettier-ignore
  });

  it('手順が例外になっても、変えたセルを戻して次の手順へ進む', () => {
    const env = setupEnv(source);
    prepareAndSetUp(env);
    let calls = 0;
    vi.stubGlobal('menuPublish_', () => {
      // A6 の2回目の公開（焙煎度を消し、メモを付けた状態）で例外にする
      if (++calls === 2) throw new Error('boom owner@example.com');
      loader.menuPublish_();
    });
    const beans = env.gas.tab('豆')!;
    const values = beans.display(3, column(env, '豆', '項目の値'));
    env.u2.u2CheckAll_();
    expect(resultOf(env.gas, 'A6')).toMatchObject({ verdict: 'NG' });
    expect(resultOf(env.gas, 'A6')!.actual).toBe('例外 Error（決まった語なし）');
    expect(env.gas.tab('豆')!.display(3, column(env, '豆', '項目の値'))).toBe(values);
    expect(env.gas.tab('豆')!.note(2, column(env, '豆', '説明'))).toBe('');
    expect(resultOf(env.gas, 'A7')!.verdict).toBe('OK');
  });
});
