// GAS のテストダブルの一式。ローダー（src/loader/）と、モジュール（src/server/）のテストが使う。
// 振る舞いは docs/to-be/spec/loader.md §11 の表に合わせる。本物にない便利な振る舞いは足さない。
//
// 使い方
//   import { installGas, makeBundle, moduleSource } from '../../test/fakes/gas';
//   afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
//   it('...', () => {
//     const gas = installGas();                       // vi.stubGlobal で GAS のグローバルを置く。テストごとに作り直す
//     gas.setUp(makeBundle({ code: moduleSource({ doGet: '() => HtmlService.createHtmlOutput("x")' }) }));
//     const out = loader.doGet({});                   // 入口を呼ぶ
//     expect(gas.sheetTouches).toEqual([]);           // 記録を見る
//   });
//
// 置くもの: Session、SpreadsheetApp、PropertiesService、CacheService、ScriptApp、HtmlService、
//   ContentService、LockService、UrlFetchApp、Utilities、Charts、MailApp。
//   タブ、範囲、入力規則、保護、条件付き書式、グラフのテストダブルは test/fakes/book.ts（本物と同じにした点と違い得る点は、その先頭）。vm の中で動かすときは gas.globals を vm.createContext に渡す
//   （dist/gas/Code.js のテスト）。
//
// 準備の補助（記録に残らない。テストの前提を置くだけ）
//   gas.putSlot('A', bundle, id)     保存場所の列に、バンドルを encodeSlot で書く（_コード タブがなければ作る）
//   gas.setPointer({ slot, id, prev }) スクリプトのプロパティ OUCA_L_ACTIVE_BUNDLE に稼働バンドルの指定を置く（null で消す）
//   gas.setUp(bundle, { id, slot })  保存場所に書き、稼働バンドルの指定を置く。初期設定の済んだ状態にする
//   gas.setColumn('A', cells)        _コード の列のセルを直接置く（壊れた保存場所を作る）
//   gas.removeCodeTab()              _コード タブを消す
//   gas.cacheRemove(key)             キャッシュの項目を消す（期限より先に消える本物を再現）
//   gas.addTab(name, rows) / gas.removeTab(name)  タブを足す、消す（rows は1行目から。値はそのまま置く）
//   gas.setPointerCell(text)         _コード の C1 に直接置く（readPointerCell で読む）
//   gas.setProperty(key, value) / gas.deleteProperty(key)
//   gas.config.*                     呼ぶたびに読む設定（active、effective、所有アカウント、getActive、openById（openable: true は開ける、false は例外、'null' は null を返す）、例外にする呼び出し、ロック、トリガーの ID）
//     新しい設定: throwOnTab（そのタブの getRange、deleteRows、insertRowsAfter が例外）、flushThrowsOnce（次の flush が1回だけ例外）、codeWriteMangles（_コード への書き込みが欠けて残る）、fetchResponse（UrlFetchApp.fetch の結果。'throw' は例外）、promptResult（ui.prompt の結果）
//     T4-7（#32）の設定: alertAnswer（ui.alert(題名, 文, ボタンの組) で押されるボタン。YES、NO、CLOSE。既定は YES）、onAlert（alert(題名, 文, ボタンの組) を返す前に呼ぶ関数。ダイアログを出している間にほかの操作が進んだ状態を再現する）、lockExclusive（真のとき、ロックを持つ間の tryLock は偽。同じ実行の中の入れ子の呼び出しで「ほかの実行がロックを持っている」を再現する）
//       alert の資料にある点: alert(文) と alert(題名, 文, ボタンの組) の2つの形（資料 ui-alert-buttons）。違い得る点（未確認。U-3（#72）で確認）: 閉じるボタンで返る値、ボタンの組に YES_NO を渡したときの見た目、テストダブルは押されるボタンを設定の1つに固定すること
//       lock の違い得る点（未確認。U-3 と spikes/T4-7-lock/ で確認）: テストダブルは、同じ実行の中の tryLock を、持っていれば偽にするだけで、別の実行を待たない。待つ時間（tryLock の引数）は記録するだけで、待たない
//     MailApp: mailThrows（文字なら、その文を例外の文にして sendEmail が例外になる。null は送れる）、mailQuota（getRemainingDailyQuota の結果。既定は 100。'throw' は例外。#233）
//       資料で裏付けられる点: 1日にメールを送る相手の数は個人のアカウントで100まで（資料 quotas-email-recipients。テストダブルは数えない）
//       違い得る点（テストダブルにはない。いずれも未確認。U-2（#71）で確認）: sendEmail(宛先、件名、本文) の引数の形、送信の失敗が例外になること、例外の文（テストダブルは mailThrows の文）、宛先と本文の検査（形式の誤りを例外にしない）、オブジェクト形式の引数とオプション（options は記録するだけ）、送信者と送信までの時間
//     例外にする呼び出し: activeUserThrows、effectiveUserThrows（Session の getEmail）、getOwnerThrows、getActiveThrows、getProjectTriggersThrows、getProperties、getSheetByName、範囲の特定の列（rangeThrowsColumn）、CacheService.getScriptCache、cache の get、getAll、put、putAll
//
// 記録（gas.resetRecords() で空にする）
//   openedIds           openById の引数
//   rangeReads          範囲の getValues、getValue で読んだ { row, col, numRows, numCols }
//   sheetTouches        シートの中に触れた呼び出し（getSheetByName、getSheets、insertSheet、範囲の読み書き）。getId、getOwner は残さない
//   propertyWrites      スクリプトのプロパティへの書き込み（setProperty、deleteProperty）
//   getPropertiesCalls  getProperties の呼び出しの回数（getPropertyCalls は getProperty、getUiCalls は SpreadsheetApp.getUi() の回数、sessionCalls は Session の getEmail、getActiveCalls は SpreadsheetApp.getActive() の回数）
//   cachePuts           put、putAll で置いた { key, value, seconds }
//   cacheGets           get、getAll で読んだ鍵
//   menus               createMenu で作ったメニュー { caption, items, added }
//   alerts              ui.alert の文
//   alertCalls          ui.alert の呼び出し { title, text, buttons }。題名とボタンの組は alert(題名, 文, ボタンの組) の形のときだけ
//   toasts              spreadsheet.toast の文
//   lockCalls           tryLock(ms)、releaseLock
//   mails               MailApp.sendEmail で送れた { to, subject, body, options }（例外になった呼び出しは入らない。events に mail:send が残る）
//   sheetWrites         シートへの書き込みの呼び出し（読みは含まない）
//   events              時系列の記録（fetch、prop:set:<鍵>、sheet:<タブ>:<呼び出し>:<範囲>、sheet:<タブ>:deleteRows:<行>:<数>、read:<タブ>（値かメモを読んだ呼び出し）、insertSheet:<タブ>、deleteSheet:<タブ>、lock:tryLock、lock:releaseLock、flush、cache:put:<鍵>、cache:remove:<鍵>、textfinder:<タブ>:<範囲>、mail:send、toast、alert、module:<関数>）
//   writtenValues       setValue、setValues に渡した値
//   fetchCalls、prompts、dialogs、newTriggerCalls、uuids、getUrlCalls
//   tab(name)、tabNames()、snapshot(exclude)  タブの中身を読むテストダブルだけの取り出し口（記録に残らない）
//   created()           SpreadsheetApp.create（T4-6。#31）で作ったスプレッドシートの一覧。{ name, id, url, tabNames(), tab(name), writes }。作ったものの書き込みは、元の記録（sheetWrites など）に入らない。新しい設定: createThrows（create が例外）、createdUrlSuffix（作ったものの URL の末尾）。rename（名前の変更。Spreadsheet.rename）を持つ。本物の例外や名前の長さの上限は未確認、copyToThrowsOn（そのタブの copyTo が例外）
//   hook                モジュールのコードが書く記録（evals: 評価の回数、calls: モジュールの関数の呼び出し）
//
// モジュールのコードの作り方
//   moduleSource({ api: '(ctx, body) => ({ got: body })', adminOps: '["getHome"]' })
//     関数の欄（doGet、api、admin、upload、menu、timer）は、呼ばれたことを hook.calls に残す。一覧の欄（adminOps、uploadOps）は式のまま。
//   rawModuleSource('1')            評価が返す値を式で直接決める（オブジェクトでない値、関数でない欄）
//   THROWING_CODE                   評価すると例外になる（hook.evals は増える）
import { createHash } from 'node:crypto';
import { vi } from 'vitest';
import { createBook, gasException } from './book';
import {
  encodePointer,
  encodeSlot,
  type ActivePointer,
  type Bundle,
  type Slot,
} from '../../src/loader/codec';

export const CODE_TAB = '_コード';
export const SPREADSHEET_ID_PROPERTY = 'OUCA_L_SPREADSHEET_ID';
export const ACTIVE_BUNDLE_PROPERTY = 'OUCA_L_ACTIVE_BUNDLE';
export const OWNER_EMAIL = 'owner@example.com';
export const DEFAULT_SPREADSHEET_ID = 'ss-test-1';

type Config = {
  activeEmail: string;
  effectiveEmail: string;
  /** string は所有アカウントのメールアドレス（空の文字列もあり得る）、null は getOwner() が null */
  owner: string | null;
  /** getActive() がスプレッドシートを返すか（Web アプリの中では null になり得る） */
  hasActive: boolean;
  /** openById の結果。true は開ける、false は例外、'null' は例外の代わりに null を返す（本物がどちらかは未確認なので、どちらでも動くことを確かめる） */
  openable: boolean | 'null';
  /** Session.getActiveUser().getEmail() が例外になるか */
  activeUserThrows: boolean;
  /** Session.getEffectiveUser().getEmail() が例外になるか */
  effectiveUserThrows: boolean;
  /** スプレッドシートの getOwner() が例外になるか */
  getOwnerThrows: boolean;
  /** SpreadsheetApp.getActive() が例外になるか */
  getActiveThrows: boolean;
  /** ScriptApp.getProjectTriggers() が例外になるか */
  getProjectTriggersThrows: boolean;
  getPropertiesThrows: boolean;
  /** getSheetByName が例外になるか（シートを読む処理の失敗） */
  getSheetByNameThrows: boolean;
  cachePutThrows: boolean;
  cachePutAllThrows: boolean;
  /** CacheService.getScriptCache() が例外になるか */
  cacheServiceThrows: boolean;
  /** cache.get が例外になるか */
  cacheGetThrows: boolean;
  /** cache.getAll が例外になるか */
  cacheGetAllThrows: boolean;
  /** 範囲（getRange）の列がこの番号なら例外（特定の保存場所の読み取りだけを失敗させる。null は失敗させない） */
  rangeThrowsColumn: number | null;
  /** tryLock の結果 */
  lockAcquired: boolean;
  /** tryLock の結果を、呼ぶ順に先頭から使う（1回ごとに切り替える）。空になったら lockAcquired を使う */
  lockQueue: boolean[];
  triggerIds: string[];
  /** この名前のタブの getRange が例外になるか（null は例外にしない。タブを作る途中の失敗を再現する） */
  throwOnTab: string | null;
  /** true のとき、次の SpreadsheetApp.flush() を1回だけ例外にする（例外にしたら false に戻る。書き込みの失敗が flush で出る場合を再現する） */
  flushThrowsOnce: boolean;
  /** _コード への書き込みが、最後の1字が欠けた値で残るか（書いて読み直すと合わない状態を再現する） */
  codeWriteMangles: boolean;
  /** UrlFetchApp.fetch の結果。'throw' は例外（通信の失敗）。code と body の既定は 200 と空 */
  fetchResponse: { code: number; body: string } | 'throw';
  /** ui.prompt の結果。button は OK、CANCEL、CLOSE */
  promptResult: { button: 'OK' | 'CANCEL' | 'CLOSE'; text: string };
  /** ui.alert(題名, 文, ボタンの組) で押されるボタン（T4-7。#32）。1つの引数だけの alert は常に OK */
  alertAnswer: 'YES' | 'NO' | 'CLOSE';
  /** alert(題名, 文, ボタンの組) が呼ばれたとき、押されるボタンを返す前に呼ぶ（ダイアログを出している間に、ほかの操作が進んだ状態を再現する。null は呼ばない） */
  onAlert: (() => void) | null;
  /** true のとき、ロックを持っている間の tryLock は偽を返す（T4-7。#32。ほかの実行がロックを持っている状態を、同じ実行の中の入れ子の呼び出しで再現する） */
  lockExclusive: boolean;
  /** MailApp.sendEmail が例外になるときの、例外の文。null は送れる */
  mailThrows: string | null;
  /** MailApp.getRemainingDailyQuota の結果（#233）。'throw' は例外 */
  mailQuota: number | 'throw';
  /** SpreadsheetApp.create が例外になるか */
  createThrows: boolean;
  /** 作ったスプレッドシートの URL の末尾に足す文字（URL の中の記号を、画面に出すときに HTML としてエスケープするかの確認用。テストダブルだけ） */
  createdUrlSuffix: string;
  /** この名前のタブの copyTo が例外になるか（null は例外にしない。コピーの途中の失敗を再現する） */
  copyToThrowsOn: string | null;
};

export type GasOptions = Partial<Config> & {
  spreadsheetId?: string;
  /** スクリプトのプロパティに OUCA_L_SPREADSHEET_ID を置くか。既定は置く */
  savedId?: boolean;
  /** 始めに置くスクリプトのプロパティ */
  properties?: Record<string, string>;
};

export type FakeMenu = {
  caption: string;
  items: ({ label: string; fn: string } | { separator: true })[];
  added: boolean;
};

export type HookCall = { name: string; args: unknown[] };

export { gasException };

const utf8Bytes = (s: string) => new TextEncoder().encode(s).length;

export function installGas(options: GasOptions = {}) {
  const spreadsheetId = options.spreadsheetId ?? DEFAULT_SPREADSHEET_ID;
  const config: Config = {
    activeEmail: OWNER_EMAIL,
    effectiveEmail: OWNER_EMAIL,
    owner: OWNER_EMAIL,
    hasActive: true,
    openable: true,
    activeUserThrows: false,
    effectiveUserThrows: false,
    getOwnerThrows: false,
    getActiveThrows: false,
    getProjectTriggersThrows: false,
    getPropertiesThrows: false,
    getSheetByNameThrows: false,
    cachePutThrows: false,
    cachePutAllThrows: false,
    cacheServiceThrows: false,
    cacheGetThrows: false,
    cacheGetAllThrows: false,
    rangeThrowsColumn: null,
    lockAcquired: true,
    lockQueue: [],
    triggerIds: [],
    throwOnTab: null,
    flushThrowsOnce: false,
    codeWriteMangles: false,
    fetchResponse: { code: 200, body: '' },
    promptResult: { button: 'CANCEL', text: '' },
    alertAnswer: 'YES',
    onAlert: null,
    lockExclusive: false,
    mailThrows: null,
    mailQuota: 100,
    createThrows: false,
    createdUrlSuffix: '',
    copyToThrowsOn: null,
    ...pickConfig(options),
  };

  // ---- 記録 ----
  const openedIds: string[] = [];
  const sheetTouches: string[] = [];
  const rangeReads: { row: number; col: number; numRows: number; numCols: number }[] = [];
  const propertyWrites: { op: 'set' | 'delete'; key: string; value?: string }[] = [];
  const cachePuts: { key: string; value: string; seconds: number | undefined }[] = [];
  const cacheGets: string[] = [];
  const menus: FakeMenu[] = [];
  const alerts: string[] = [];
  const alertCalls: { title: string | null; text: string; buttons: unknown }[] = [];
  const toasts: string[] = [];
  const lockCalls: string[] = [];
  const mails: { to: string; subject: string; body: string; options: unknown }[] = [];
  const sheetWrites: string[] = [];
  const createdBooks: {
    names: string[];
    id: string;
    book: ReturnType<typeof createBook>;
    writes: string[];
    written: { tab: string; row: number; col: number; values: unknown[][] }[];
    spreadsheet: unknown;
  }[] = [];
  const events: string[] = [];
  const writtenValues: { tab: string; row: number; col: number; values: unknown[][] }[] = [];
  const fetchCalls: { url: string; params: unknown }[] = [];
  const prompts: { title: string; text: string; buttons: unknown }[] = [];
  const dialogs: { title: string; html: string }[] = [];
  const newTriggerCalls: string[] = [];
  const uuids: string[] = [];
  const hook: { evals: number; calls: HookCall[]; events: string[] } = {
    evals: 0,
    calls: [],
    events,
  };
  const counters = {
    getPropertiesCalls: 0,
    getPropertyCalls: 0,
    getUiCalls: 0,
    sessionCalls: 0,
    getActiveCalls: 0,
    getUrlCalls: 0,
  };

  // ---- 状態 ----
  const props = new Map<string, string>(Object.entries(options.properties ?? {}));
  if (options.savedId !== false) props.set(SPREADSHEET_ID_PROPERTY, spreadsheetId);
  const cache = new Map<string, string>();
  const touch = (what: string) => sheetTouches.push(what);
  const book = createBook(
    {
      touch,
      write(what) {
        touch(what);
        sheetWrites.push(what);
      },
      event: (what) => events.push(what),
      failures: {
        rangeThrowsColumn: () => config.rangeThrowsColumn,
        getSheetByNameThrows: () => config.getSheetByNameThrows,
        throwOnTab: () => config.throwOnTab,
        manglesCodeWrites: () => config.codeWriteMangles,
        copyToThrowsOn: () => config.copyToThrowsOn,
      },
      written: (entry) => writtenValues.push(entry),
      read: (entry) => rangeReads.push(entry),
    },
    spreadsheetId,
  );

  const makeSpreadsheet = (via: 'openById' | 'getActive') =>
    book.spreadsheetApi({
      /** どの呼び出しで得たか（ctx.spreadsheet の出どころをテストが見分けるための印。本物にはない） */
      via,
      /** トーストの記録だけ。画面には出さない */
      toast(msg: string) {
        toasts.push(msg);
        events.push('toast');
      },
      getUrl: () => `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
      getOwner() {
        if (config.getOwnerThrows) throw gasException('Service error: Spreadsheets');
        return config.owner === null ? null : { getEmail: () => config.owner as string };
      },
    });

  // ---- GAS のグローバル ----
  const Session = {
    getActiveUser: () => ({
      getEmail() {
        counters.sessionCalls++;
        if (config.activeUserThrows) throw gasException('Service error: Session');
        return config.activeEmail;
      },
    }),
    getEffectiveUser: () => ({
      getEmail() {
        counters.sessionCalls++;
        if (config.effectiveUserThrows) throw gasException('Service error: Session');
        return config.effectiveEmail;
      },
    }),
  };
  const SpreadsheetApp = {
    openById(id: string) {
      openedIds.push(id);
      if (config.openable === 'null') return null;
      if (!config.openable || id !== spreadsheetId) {
        throw gasException(
          `Unexpected error while getting the method or property openById on object SpreadsheetApp.`,
        );
      }
      return makeSpreadsheet('openById');
    },
    getActive() {
      counters.getActiveCalls++;
      if (config.getActiveThrows) throw gasException('Service error: Spreadsheets');
      return config.hasActive ? makeSpreadsheet('getActive') : null;
    },
    /**
     * 新しいスプレッドシートを作る（T4-6。#31。資料 spreadsheetapp-create）。最初のタブは「シート1」の1枚。
     * 作ったものは別の入れ物（createdBooks）で、元のスプレッドシートの記録（sheetTouches、sheetWrites、events）に入らない。
     */
    create(name: string) {
      events.push(`create:${name}`);
      if (config.createThrows) throw gasException('Service error: Spreadsheets');
      const id = `created-${createdBooks.length + 1}`;
      const writes: string[] = [];
      const written: { tab: string; row: number; col: number; values: unknown[][] }[] = [];
      const made = createBook(
        {
          touch() {},
          write: (what) => writes.push(what),
          event() {},
          failures: {
            rangeThrowsColumn: () => null,
            getSheetByNameThrows: () => false,
            throwOnTab: () => null,
            manglesCodeWrites: () => false,
            copyToThrowsOn: () => null,
          },
          written: (entry) => written.push(entry),
          read() {},
        },
        id,
      );
      made.addTab('シート1');
      const names = [name];
      const spreadsheet = made.spreadsheetApi({
        getName: () => names[names.length - 1],
        /** 名前を変える（T4-6。#31）。名前の履歴を names に残し、書き込みの記録に spreadsheet.rename を残す */
        rename(newName: string) {
          writes.push('spreadsheet.rename');
          names.push(newName);
          return spreadsheet;
        },
        getUrl: () => `https://docs.google.com/spreadsheets/d/${id}/edit${config.createdUrlSuffix}`,
        toast() {},
      });
      createdBooks.push({ names, id, book: made, writes, written, spreadsheet });
      return spreadsheet;
    },
    /** 呼び出しの記録だけ（events の flush）。本物のように保留中の変更をまとめては持たない */
    flush() {
      events.push('flush');
      if (config.flushThrowsOnce) {
        config.flushThrowsOnce = false;
        throw gasException('Service error: Spreadsheets (flush)');
      }
    },
    ProtectionType: { SHEET: 'SHEET', RANGE: 'RANGE' },
    newDataValidation: () => book.newValidationRule(),
    newConditionalFormatRule: () => book.newConditionalFormatRule(),
    getUi: () => {
      counters.getUiCalls++;
      return {
        ButtonSet: { OK: 'OK', OK_CANCEL: 'OK_CANCEL', YES_NO: 'YES_NO' },
        Button: { OK: 'OK', CANCEL: 'CANCEL', CLOSE: 'CLOSE', YES: 'YES', NO: 'NO' },
        prompt(title: string, text: string, buttons?: unknown) {
          prompts.push({ title, text, buttons });
          const { button, text: answer } = config.promptResult;
          return { getSelectedButton: () => button, getResponseText: () => answer };
        },
        showModalDialog(output: { getContent(): string }, title: string) {
          dialogs.push({ title, html: output.getContent() });
        },
        createMenu(caption: string) {
          const menu: FakeMenu & Record<string, unknown> = { caption, items: [], added: false };
          menus.push(menu);
          const api = {
            addItem(label: string, fn: string) {
              menu.items.push({ label, fn });
              return api;
            },
            addSeparator() {
              menu.items.push({ separator: true });
              return api;
            },
            addToUi() {
              menu.added = true;
            },
          };
          return api;
        },
        /** alert(文) は OK を返す。alert(題名, 文, ボタンの組) は config.alertAnswer のボタンを返す（T4-7。#32） */
        alert(...args: unknown[]) {
          const [first, second, third] = args as [string, string | undefined, unknown];
          const three = args.length >= 3;
          const text = three ? (second as string) : first;
          alerts.push(text);
          alertCalls.push({ title: three ? first : null, text, buttons: three ? third : null });
          events.push('alert');
          if (three) config.onAlert?.();
          return three ? config.alertAnswer : 'OK';
        },
      };
    },
  };
  const scriptProperties = {
    getProperties(): Record<string, string> {
      counters.getPropertiesCalls++;
      if (config.getPropertiesThrows) throw gasException('Service error: Properties');
      return Object.fromEntries(props);
    },
    getProperty(key: string) {
      counters.getPropertyCalls++;
      return props.get(key) ?? null;
    },
    setProperty(key: string, value: string) {
      propertyWrites.push({ op: 'set', key, value });
      events.push(`prop:set:${key}`);
      props.set(key, value);
      return scriptProperties;
    },
    deleteProperty(key: string) {
      propertyWrites.push({ op: 'delete', key });
      events.push(`prop:delete:${key}`);
      props.delete(key);
      return scriptProperties;
    },
  };
  const checkCacheEntry = (key: string, value: string) => {
    if (key.length > 250) throw gasException('Argument too large: key');
    if (typeof value !== 'string' || utf8Bytes(value) > 100 * 1024) {
      throw gasException('Argument too large: value');
    }
  };
  const scriptCache = {
    get(key: string): string | null {
      if (config.cacheGetThrows) throw gasException('Service error: Cache');
      cacheGets.push(key);
      return cache.get(key) ?? null;
    },
    getAll(keys: string[]): Record<string, string> {
      if (config.cacheGetAllThrows) throw gasException('Service error: Cache');
      const out: Record<string, string> = {};
      for (const k of keys) {
        cacheGets.push(k);
        const v = cache.get(k);
        if (v !== undefined) out[k] = v;
      }
      return out;
    },
    put(key: string, value: string, seconds?: number) {
      if (config.cachePutThrows) throw gasException('Service error: Cache');
      checkCacheEntry(key, value);
      cachePuts.push({ key, value, seconds });
      events.push(`cache:put:${key}`);
      cache.set(key, value);
    },
    putAll(values: Record<string, string>, seconds?: number) {
      if (config.cachePutAllThrows) throw gasException('Service error: Cache');
      for (const [k, v] of Object.entries(values)) checkCacheEntry(k, v);
      for (const [k, v] of Object.entries(values)) {
        cachePuts.push({ key: k, value: v, seconds });
        events.push(`cache:put:${k}`);
        cache.set(k, v);
      }
    },
    remove(key: string) {
      events.push(`cache:remove:${key}`);
      cache.delete(key);
    },
  };
  const makeOutput = <T extends object>(base: T) => base;
  const HtmlService = {
    XFrameOptionsMode: { DEFAULT: 'DEFAULT', ALLOWALL: 'ALLOWALL' },
    createHtmlOutput(html = '') {
      let title = '';
      const xFrameModes: string[] = [];
      const metaTags: { name: string; content: string }[] = [];
      const out = makeOutput({
        xFrameModes,
        metaTags,
        addMetaTag(name: string, content: string) {
          metaTags.push({ name, content });
          return out;
        },
        getContent: () => html,
        setTitle(t: string) {
          title = t;
          return out;
        },
        getTitle: () => title,
        setXFrameOptionsMode(mode: string) {
          xFrameModes.push(mode);
          return out;
        },
      });
      return out;
    },
  };
  const ContentService = {
    MimeType: { JSON: 'JSON', TEXT: 'TEXT' },
    createTextOutput(text = '') {
      let mime = 'TEXT';
      const out = makeOutput({
        getContent: () => text,
        setMimeType(m: string) {
          mime = m;
          return out;
        },
        getMimeType: () => mime,
      });
      return out;
    },
  };
  const MailApp = {
    sendEmail(to: string, subject: string, body: string, options?: unknown) {
      events.push('mail:send');
      if (config.mailThrows !== null) throw gasException(config.mailThrows);
      mails.push({ to, subject, body, options });
    },
    getRemainingDailyQuota(): number {
      events.push('mail:quota');
      if (config.mailQuota === 'throw') throw gasException('Exception: quota');
      return config.mailQuota;
    },
  };
  let held = false;
  const lock = {
    tryLock(ms: number) {
      lockCalls.push(`tryLock:${ms}`);
      events.push('lock:tryLock');
      const queued = config.lockQueue.length > 0 ? config.lockQueue.shift()! : config.lockAcquired;
      const got = config.lockExclusive && held ? false : queued;
      if (got) held = true;
      return got;
    },
    releaseLock() {
      lockCalls.push('releaseLock');
      events.push('lock:releaseLock');
      held = false;
    },
    hasLock: () => held,
  };
  const globals = {
    Session,
    SpreadsheetApp,
    PropertiesService: { getScriptProperties: () => scriptProperties },
    CacheService: {
      getScriptCache() {
        if (config.cacheServiceThrows) throw gasException('Service error: Cache');
        return scriptCache;
      },
    },
    ScriptApp: {
      getProjectTriggers() {
        if (config.getProjectTriggersThrows) throw gasException('Service error: Script');
        return config.triggerIds.map((id) => ({ getUniqueId: () => id }));
      },
      /** 作る呼び出しの記録だけ。トリガーは作らない（初期設定がトリガーを作らないことのテスト用） */
      newTrigger(fn: string) {
        newTriggerCalls.push(fn);
        const b: Record<string, unknown> = {};
        for (const name of [
          'timeBased',
          'everyHours',
          'everyDays',
          'forSpreadsheet',
          'onOpen',
          'onEdit',
          'onChange',
        ]) {
          b[name] = () => b;
        }
        b.create = () => {
          newTriggerCalls.push('create');
          return { getUniqueId: () => 'new-trigger' };
        };
        return b;
      },
      getService: () => ({
        getUrl() {
          counters.getUrlCalls++;
          return 'https://script.google.com/macros/s/OLD_ARCHIVED/dev';
        },
      }),
    },
    UrlFetchApp: {
      fetch(url: string, params?: unknown) {
        fetchCalls.push({ url, params });
        events.push('fetch');
        const r = config.fetchResponse;
        if (r === 'throw') throw gasException('DNS error: ' + url);
        return { getResponseCode: () => r.code, getContentText: () => r.body };
      },
    },
    Utilities: {
      // 本物は列挙型の値を渡す。テストダブルは SHA_256 と UTF_8 だけを持ち、ほかを渡すと例外にする
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      getUuid() {
        const id = `uuid-${uuids.length + 1}`;
        uuids.push(id);
        return id;
      },
      /** SHA-256 を、符号つきのバイト（-128〜127）の配列で返す。符号つきの範囲は、本物では未確認（loader.md §11） */
      computeDigest(algorithm: unknown, value: unknown, charset: unknown): number[] {
        if (algorithm !== 'SHA_256' || charset !== 'UTF_8' || typeof value !== 'string') {
          throw gasException('Invalid argument: computeDigest');
        }
        return [...createHash('sha256').update(value, 'utf8').digest()].map((b) =>
          b > 127 ? b - 256 : b,
        );
      },
    },
    Charts: { ChartType: { BAR: 'BAR', COLUMN: 'COLUMN', LINE: 'LINE' } },
    HtmlService,
    ContentService,
    LockService: { getScriptLock: () => lock },
    MailApp,
    __OUCA_HOOK__: hook,
  };
  for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);

  // ---- 準備の補助 ----
  const columnIndex = { A: 1, B: 2, C: 3 } as const;
  const ensureCodeTab = () => {
    if (!book.has(CODE_TAB)) book.addTab(CODE_TAB);
  };
  const gas = {
    config,
    globals,
    openedIds,
    sheetTouches,
    rangeReads,
    propertyWrites,
    cachePuts,
    cacheGets,
    menus,
    alerts,
    /** ui.alert の呼び出し。題名とボタンの組は、alert(題名, 文, ボタンの組) の形のときだけ（それ以外は null） */
    alertCalls,
    /** ownerのシートに出たトースト（spreadsheet.toast の文） */
    toasts,
    lockCalls,
    /** MailApp.sendEmail で送れたメール */
    mails,
    hook,
    /** シートへの書き込みの呼び出し（読みは sheetTouches だけに残る） */
    sheetWrites,
    /** 時系列の記録。fetch、prop:set:<鍵>、sheet:<タブ>:<呼び出し>:<範囲>、insertSheet:<タブ>、deleteSheet:<タブ>、module:<関数> */
    events,
    /** setValue、setValues に渡した値の記録 */
    writtenValues,
    fetchCalls,
    /** ui.prompt の呼び出し */
    prompts,
    /** ui.showModalDialog の呼び出し（html は出力の中身） */
    dialogs,
    /** ScriptApp.newTrigger の呼び出しと、create の呼び出し */
    newTriggerCalls,
    /** Utilities.getUuid が返した値 */
    uuids,
    get getUrlCalls() {
      return counters.getUrlCalls;
    },
    get getPropertiesCalls() {
      return counters.getPropertiesCalls;
    },
    get getPropertyCalls() {
      return counters.getPropertyCalls;
    },
    get getUiCalls() {
      return counters.getUiCalls;
    },
    get sessionCalls() {
      return counters.sessionCalls;
    },
    get getActiveCalls() {
      return counters.getActiveCalls;
    },
    spreadsheetId,
    /** 本物の menus のうち、addToUi まで呼ばれたもの */
    addedMenus: () => menus.filter((m) => m.added),
    /** モジュールのコードが hook.calls に残した呼び出し */
    moduleCalls: (name: string) => hook.calls.filter((c) => c.name === name),
    resetRecords() {
      openedIds.length = 0;
      sheetTouches.length = 0;
      rangeReads.length = 0;
      propertyWrites.length = 0;
      cachePuts.length = 0;
      cacheGets.length = 0;
      menus.length = 0;
      alerts.length = 0;
      alertCalls.length = 0;
      toasts.length = 0;
      lockCalls.length = 0;
      mails.length = 0;
      sheetWrites.length = 0;
      events.length = 0;
      writtenValues.length = 0;
      fetchCalls.length = 0;
      prompts.length = 0;
      dialogs.length = 0;
      newTriggerCalls.length = 0;
      hook.evals = 0;
      hook.calls.length = 0;
      counters.getPropertiesCalls = 0;
      counters.getPropertyCalls = 0;
      counters.getUiCalls = 0;
      counters.sessionCalls = 0;
      counters.getActiveCalls = 0;
      counters.getUrlCalls = 0;
    },
    setColumn(col: 'A' | 'B' | 'C', cells: unknown[]) {
      ensureCodeTab();
      const c = columnIndex[col];
      for (let r = 1; r <= Math.max(book.rowCount(CODE_TAB), cells.length); r++) {
        book.putCell(CODE_TAB, r, c, r <= cells.length ? cells[r - 1] : '');
      }
    },
    /** _コード の列のセルを上から読む（記録に残らない） */
    readColumn(col: 'A' | 'B' | 'C'): unknown[] {
      return Array.from({ length: book.rowCount(CODE_TAB) }, (_, i) =>
        book.cellOf(CODE_TAB, i + 1, columnIndex[col]),
      );
    },
    /** _コード の C1（稼働バンドルの指定の写し）を読む（記録に残らない） */
    readPointerCell: () => book.cellOf(CODE_TAB, 1, columnIndex.C),
    /** C1 に直接置く（準備の補助） */
    setPointerCell: (value: string) => {
      ensureCodeTab();
      book.putCell(CODE_TAB, 1, columnIndex.C, value);
    },
    /** タブを足す（準備の補助。記録に残らない）。rows は 1行目から。値はそのまま置き、数式にも ' にも解釈しない */
    addTab: (name: string, rows: unknown[][] = []) => book.addTab(name, rows),
    removeTab: (name: string) => book.removeTab(name),
    tabNames: () => book.sheetNames(),
    /** タブの中身を読むテストダブルだけの取り出し口（記録に残らない）。ないときは null */
    tab: (name: string) => book.view(name),
    /**
     * SpreadsheetApp.create で作ったスプレッドシート（テストダブルだけの取り出し口。記録に残らない）。
     * name は create に渡した名前、url は getUrl の値、tabNames はタブの名前の並び、tab(name) は gas.tab と同じ中身の取り出し口。
     */
    created: () =>
      createdBooks.map((c) => ({
        /** 今の名前（create に渡した名前から、rename で変わる） */
        name: c.names[c.names.length - 1] as string,
        /** create に渡した名前から今の名前までの履歴 */
        names: [...c.names],
        id: c.id,
        url: `https://docs.google.com/spreadsheets/d/${c.id}/edit${config.createdUrlSuffix}`,
        tabNames: () => c.book.sheetNames(),
        tab: (tabName: string) => c.book.view(tabName),
        writes: c.writes,
        /** setValue、setValues で書いた値の記録（元の記録の writtenValues と同じ形） */
        writtenValues: c.written,
      })),
    /** タブごとの状態を、決まった形にしたもの（2回目で何も変わらないことの確認用。exclude のタブは除く） */
    snapshot: (exclude: readonly string[] = []) => ({
      tabs: book.snapshot(exclude),
      properties: Object.fromEntries([...props].sort(([a], [b]) => (a < b ? -1 : 1))),
    }),
    /** スクリプトのプロパティの全部（記録に残らない） */
    properties: () => Object.fromEntries(props),
    putSlot(slot: Slot, bundle: Bundle, id: string) {
      gas.setColumn(slot, encodeSlot(bundle, id));
    },
    setPointer(pointer: ActivePointer | null) {
      if (pointer === null) props.delete(ACTIVE_BUNDLE_PROPERTY);
      else props.set(ACTIVE_BUNDLE_PROPERTY, encodePointer(pointer));
    },
    /** 初期設定の済んだ状態にする（保存場所に書き、稼働バンドルの指定を置く） */
    setUp(bundle: Bundle, opts: { id?: string; slot?: Slot } = {}) {
      const id = opts.id ?? 'bundle-id-1';
      const slot = opts.slot ?? 'A';
      gas.putSlot(slot, bundle, id);
      gas.setPointer({ slot, id, prev: null });
      props.set(SPREADSHEET_ID_PROPERTY, spreadsheetId);
      return { id, slot };
    },
    removeCodeTab() {
      book.removeTab(CODE_TAB);
    },
    setProperty: (key: string, value: string) => void props.set(key, value),
    deleteProperty: (key: string) => void props.delete(key),
    cacheKeys: () => [...cache.keys()],
    cacheValue: (key: string) => cache.get(key),
    cacheRemove: (key: string) => void cache.delete(key),
    cacheSet: (key: string, value: string) => void cache.set(key, value),
  };
  return gas;
}

export type Gas = ReturnType<typeof installGas>;

function pickConfig(o: GasOptions): Partial<Config> {
  const { spreadsheetId: _s, savedId: _i, properties: _p, ...rest } = o;
  void _s;
  void _i;
  void _p;
  return rest;
}

// ---------------------------------------------------------------------------
// モジュールのコードとバンドルの作り方
// ---------------------------------------------------------------------------

const FUNCTION_FIELDS = [
  'doGet',
  'api',
  'admin',
  'upload',
  'menu',
  'timer',
  'setup',
  'align',
  'republish',
];
const PRELUDE = `'use strict';\nconst hook = globalThis.__OUCA_HOOK__;\nhook.evals++;\n`;

/** 評価すると、評価の回数を数えて、指定した欄を持つオブジェクトを返すコード。値は式の文字列。 */
export function moduleSource(fields: Record<string, string> = {}): string {
  const parts = Object.entries(fields).map(([key, expr]) =>
    FUNCTION_FIELDS.includes(key)
      ? `${key}: function (...args) { hook.calls.push({ name: ${JSON.stringify(key)}, args }); hook.events.push('module:' + ${JSON.stringify(key)}); return (${expr}).apply(this, args); }`
      : `${key}: ${expr}`,
  );
  return `${PRELUDE}return {\n${parts.join(',\n')}\n};\n`;
}

/** 評価が返す値を式で直接決めるコード（オブジェクトでない値、関数でない欄を作る）。 */
export function rawModuleSource(returnExpression: string): string {
  return `${PRELUDE}return ${returnExpression};\n`;
}

/** 評価すると例外になるコード。例外の文にメールアドレスを入れておく（detail とログに出ないことを確かめる）。 */
export const THROWING_CODE = `${PRELUDE}throw new TypeError('boom secret@example.com');\n`;

export function makeBundle(
  opts: {
    version?: string;
    code?: string;
    index?: string;
    notes?: string;
    /** Code、index のほかに足すファイル（例 管理画面の HTML の admin） */
    extraFiles?: Bundle['files'];
  } = {},
): Bundle {
  return {
    app: 'ouca',
    version: opts.version ?? '1.0.0',
    schemaVersion: 1,
    notes: opts.notes ?? '',
    files: [
      { name: 'Code', type: 'SERVER_JS', source: opts.code ?? moduleSource() },
      { name: 'index', type: 'HTML', source: opts.index ?? '<p>index</p>' },
      ...(opts.extraFiles ?? []),
    ],
  };
}

/** doPost、予備の経路に渡すイベント。 */
export const postEvent = (body: unknown) => ({
  postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) },
});
