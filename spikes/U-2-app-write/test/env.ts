// U-2 の確認のコードを、テストダブルの GAS の上で動かすための準備。
// U2.js は build.mjs の出力をそのまま評価し、ローダーの入口は src/loader/ を、モジュールはビルドした本物を使う。
import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
// @ts-expect-error .mjs には型がない
import { buildU2Js, OUTER_NAMES } from '../build.mjs';
import { installGas, makeBundle, type Gas } from '../../../test/fakes/gas';
import { realModuleSource } from '../../../test/helpers/real-module';
import * as loader from '../../../src/loader/main';
import { installTestBundle } from '../../../src/loader/test-install';

export type U2 = Record<
  | 'u2Prepare'
  | 'u2OnOpen_'
  | 'u2CheckAll_'
  | 'u2PublishClosed_'
  | 'u2PublishFresh_'
  | 'u2CheckOrders_'
  | 'u2GrowHistory_'
  | 'u2CleanUp_',
  () => void
>;

export const RESULT_TAB = 'U-2 結果';

type Trigger = { getHandlerFunction(): string; getUniqueId(): string };

export async function u2Source(): Promise<string> {
  return buildU2Js();
}

export type Env = { gas: Gas; u2: U2; triggers: Trigger[] };

export function setupEnv(source: string): Env {
  const gas = installGas();
  gas.addTab('シート1');
  gas.addTab('メモ', [['消さないタブ']]);
  const triggers: Trigger[] = [];
  let next = 1;
  vi.stubGlobal('ScriptApp', {
    getProjectTriggers: () => [...triggers],
    deleteTrigger: (t: Trigger) => void triggers.splice(triggers.indexOf(t), 1),
    newTrigger(fn: string) {
      const builder = {
        forSpreadsheet: () => builder,
        onOpen: () => builder,
        create() {
          const id = `trigger-${next++}`;
          const t = { getHandlerFunction: () => fn, getUniqueId: () => id };
          triggers.push(t);
          return t;
        },
      };
      return builder;
    },
  });
  vi.stubGlobal('Utilities', { ...gas.globals.Utilities, getUuid: () => randomUUID() });
  // 本物は宛先の形が違うと例外になる見込み（未確認）。テストダブルは検査しないので、ここで例外にする
  vi.stubGlobal('MailApp', {
    sendEmail(to: string, subject: string, body: string) {
      if (!/.+@.+/.test(to)) throw new Error('Invalid email: ' + to);
      gas.globals.MailApp.sendEmail(to, subject, body);
    },
  });
  for (const name of [
    'menuPublish_',
    'menuSetup_',
    'placeOrder',
    'getCatalog',
    'adminCall',
    'doPost',
  ] as const) {
    vi.stubGlobal(name, loader[name]);
  }
  vi.stubGlobal('installTestBundle', () =>
    installTestBundle(
      JSON.stringify(makeBundle({ version: '1.2.3', code: realModuleSource(), index: '<p></p>' })),
    ),
  );
  const u2 = new Function(`${source}\nreturn { ${(OUTER_NAMES as string[]).join(', ')} };`)() as U2;
  return { gas, u2, triggers };
}

/** 結果のタブの行（見出しを除く） */
export function results(gas: Gas): { no: string; verdict: string; actual: string }[] {
  const tab = gas.tab(RESULT_TAB);
  if (!tab) return [];
  return Array.from({ length: tab.lastRow() - 1 }, (_, i) => ({
    no: tab.display(i + 2, 1),
    verdict: tab.display(i + 2, 3),
    actual: tab.display(i + 2, 4),
  }));
}

export const resultOf = (gas: Gas, no: string) => results(gas).find((r) => r.no === no);

/**
 * テストダブルは書式 @ を見ないで、`=` と `+` で始まる文字を数式にする。本物は @ のセルに文字のまま書ける見込み
 * （未確認。A7 が確認する）。長いメニューを書く2つのタブに、その見込みの動きを付ける。
 */
function keepTextFormat(tabs: string[]): void {
  for (const name of tabs) {
    const sheet = SpreadsheetApp.getActive().getSheetByName(name)!;
    const getRange = sheet.getRange.bind(sheet) as (...args: unknown[]) => any;
    (sheet as any).getRange = (...args: unknown[]) => {
      const range = getRange(...args);
      const setValues = range.setValues;
      range.setValues = (values: unknown[][]) =>
        setValues(
          range.getNumberFormat() === '@'
            ? values.map((row) =>
                row.map((v) => (typeof v === 'string' && /^[=+]/.test(v) ? `'${v}` : v)),
              )
            : values,
        );
      return range;
    };
  }
}

/** 準備と初期設定を済ませる */
export function prepareAndSetUp(env: Env, options: { keepText?: boolean } = {}): void {
  env.u2.u2Prepare();
  env.gas.config.promptResult = { button: 'OK', text: '' };
  loader.menuSetup_();
  if (options.keepText !== false) keepTextFormat(['_公開データ', '_公開の履歴']);
}
