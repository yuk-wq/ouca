// T1-6 の検証コードのテスト用のテストダブル。GAS の API をメモリの上で再現する。ダミーのデータだけを使う。
// テストダブルの機能: SpreadsheetApp（シート、メニュー、ダイアログ）、PropertiesService、LockService、ContentService、
// HtmlService（テンプレート）、Session、ScriptApp.getService().getUrl()、Utilities（SHA-256、base64、Blob）、
// DriveApp（作る、公開、中身を読む、ID で開く）、高度なサービスの Drive（Files.create、Files.get、Permissions.create）。
// 本物と違う可能性がある点は、テストの段階の報告に書いた。
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';

/* eslint-disable @typescript-eslint/no-explicit-any */

export const GAS_DIR = resolve(import.meta.dirname, '../gas');
export const T16_FILES = ['T16Logic.js', 'T16Main.js'];
export const T17_DIR = resolve(import.meta.dirname, '../../T1-7-pages-api/gas');
export const T17_FILES = ['T17Logic.js', 'T17Api.js'];

export const LOG = 'T1-6 検証ログ';
export const SPREADSHEET_ID = 'DUMMY_SPREADSHEET_ID';
export const DEPLOY_ID_1 = 'AKfycbDUMMYDEPLOYONE1234567890';
export const DEPLOY_ID_2 = 'AKfycbDUMMYDEPLOYTWO1234567890';
export const EXEC_URL = `https://script.google.com/macros/s/${DEPLOY_ID_1}/exec`;
export const OWNER = 'owner.dummy@example.com';
export const OTHER = 'other.dummy@example.com';
export const FOREIGN_ID = 'DUMMYFOREIGNFILEID0001';
export const FOREIGN_NAME = 'T1-6 ダミー（手で作った文書）';

export type DriveMethod = 'driveapp' | 'advanced';

export interface Opts {
  owner?: string | null;
  active?: string;
  effective?: string;
  url?: string | null;
  // 作る処理が例外を出す方法
  createFails?: DriveMethod[];
  // 公開する処理が例外を出す方法
  shareFails?: DriveMethod[];
  // true なら、このシステムが作っていないファイルも読める（drive.file より広い許可を再現する）
  foreignReadable?: boolean;
}

interface FakeFile {
  id: string;
  name: string;
  method: DriveMethod;
  bytes: number[];
  shared: boolean;
  trashed: boolean;
}

function colToNum(s: string): number {
  let n = 0;
  for (const ch of s) n = n * 26 + ch.charCodeAt(0) - 64;
  return n;
}
function parseA1(a1: string): { row: number; col: number; nr: number; nc: number } {
  const whole = a1.match(/^([A-Z]+):([A-Z]+)$/);
  if (whole) {
    const c1 = colToNum(whole[1]!);
    return { row: 1, col: c1, nr: 1000, nc: colToNum(whole[2]!) - c1 + 1 };
  }
  const m = a1.match(/^([A-Z]+)(\d+)$/);
  if (!m) throw new Error('A1 表記が読めない: ' + a1);
  return { row: Number(m[2]), col: colToNum(m[1]!), nr: 1, nc: 1 };
}

// テストダブルに書いていないメソッド（見た目の設定など）は、何もせず自分を返す
function lenient<T extends object>(target: T): T {
  const self: any = new Proxy(target, {
    get(t: any, p: string | symbol) {
      if (p in t || typeof p === 'symbol' || p === 'then') return t[p];
      return () => self;
    },
  });
  return self;
}

const toSigned = (buf: Buffer | number[]): number[] => [...buf].map((b) => (b > 127 ? b - 256 : b));
const toUnsigned = (bytes: number[]): Buffer =>
  Buffer.from(bytes.map((b) => (b < 0 ? b + 256 : b)));

export interface MenuNode {
  name: string;
  items: [string, string][];
  subs: MenuNode[];
}
// メニューの項目（サブメニューの中も含む）の [表示名, 関数名] を並べる
export function menuItems(m: MenuNode): [string, string][] {
  return [...m.items, ...m.subs.flatMap(menuItems)];
}

export function createWorld(opts: Opts = {}) {
  const o = {
    owner: OWNER as string | null,
    active: OWNER,
    effective: OWNER,
    url: EXEC_URL as string | null,
    createFails: [] as DriveMethod[],
    shareFails: [] as DriveMethod[],
    foreignReadable: false,
    ...opts,
  };
  const calls: string[] = [];
  const props = new Map<string, string>();
  const sheets = new Map<string, any>();
  const menus: MenuNode[] = [];
  const outputs: any[] = [];
  const dialogs: string[] = [];
  const prompts: string[] = [];
  const templates: { name: string; tpl: any; out: any }[] = [];
  const files = new Map<string, FakeFile>();
  const formulaCells: string[] = [];
  const state = { activeNull: false, promptReply: '' as string | null, fileSeq: 0 };

  function makeRange(
    sheet: any,
    row: number,
    col: number,
    nr: number,
    nc: number,
    a1: string,
  ): any {
    const key = (r: number, c: number) => `${r},${c}`;
    const write = (r: number, c: number, v: any) => {
      if (typeof v === 'string' && v.startsWith('=') && !sheet.isText(r, c)) {
        formulaCells.push(`${sheet.name}!${r},${c}`);
      }
      sheet.cells.set(key(r, c), v);
    };
    const r: any = {
      getValues: () => {
        const out: any[][] = [];
        for (let i = 0; i < nr; i++) {
          const line: any[] = [];
          for (let j = 0; j < nc; j++) line.push(sheet.valueAt(row + i, col + j));
          out.push(line);
        }
        return out;
      },
      getValue: () => sheet.valueAt(row, col),
      setValues: (vs: any[][]) => {
        calls.push(`write:${sheet.name}!${a1}`);
        vs.forEach((line, i) => line.forEach((v, j) => write(row + i, col + j, v)));
        return r;
      },
      setValue: (v: any) => {
        calls.push(`write:${sheet.name}!${a1}`);
        write(row, col, v);
        return r;
      },
      setNumberFormat: (fmt: string) => {
        calls.push(`format:${sheet.name}!${a1}:${fmt}`);
        // 列の範囲（A:I）で呼んだときは列全体、そのほかは、その範囲のセルだけを書式なしテキストにする
        if (fmt === '@') {
          if (/^[A-Z]+:[A-Z]+$/.test(a1)) for (let j = 0; j < nc; j++) sheet.textCols.add(col + j);
          else
            for (let i = 0; i < nr; i++)
              for (let j = 0; j < nc; j++) sheet.textCells.add(`${row + i},${col + j}`);
        }
        return r;
      },
    };
    return lenient(r);
  }

  function makeSheet(name: string): any {
    const s: any = {
      name,
      cells: new Map<string, any>(),
      textCols: new Set<number>(),
      textCells: new Set<string>(),
      isText: (r: number, c: number) => s.textCols.has(c) || s.textCells.has(`${r},${c}`),
      valueAt: (row: number, col: number) => s.cells.get(`${row},${col}`) ?? '',
      getName: () => name,
      getMaxRows: () => 1000,
      insertRowsAfter: () => {},
      getRange: (a: any, c?: number, nr?: number, nc?: number) => {
        if (typeof a === 'string') {
          const p = parseA1(a);
          return makeRange(s, p.row, p.col, p.nr, p.nc, a);
        }
        return makeRange(s, a, c!, nr ?? 1, nc ?? 1, `R${a}C${c}`);
      },
      getLastRow: () => {
        let max = 0;
        for (const k of s.cells.keys()) max = Math.max(max, Number(k.split(',')[0]));
        return max;
      },
      appendRow: (values: any[]) => {
        calls.push(`appendRow:${name}`);
        const row = s.getLastRow() + 1;
        values.forEach((v, j) => {
          if (typeof v === 'string' && v.startsWith('=') && !s.isText(row, j + 1)) {
            formulaCells.push(`${name}!${row},${j + 1}`);
          }
          s.cells.set(`${row},${j + 1}`, v);
        });
      },
    };
    return lenient(s);
  }

  const ss: any = {
    getId: () => SPREADSHEET_ID,
    getSheetByName: (n: string) => sheets.get(n) ?? null,
    insertSheet: (n: string) => {
      const sh = makeSheet(n);
      sheets.set(n, sh);
      return sh;
    },
    // 所有アカウントが取れない場合（owner が null）は null を返す
    getOwner: () => (o.owner === null ? null : { getEmail: () => o.owner }),
    toast: () => {},
  };

  const text = (...args: unknown[]) => args.filter((a) => typeof a === 'string').join('\n');
  const SpreadsheetApp: any = {
    // Web アプリの中では null になる（world.setActiveNull(true) で再現する）
    getActiveSpreadsheet: () => (state.activeNull ? null : ss),
    // 保存した ID と違う ID で開くと失敗する（本物と同じ）
    openById: (id: string) => {
      calls.push('openById');
      if (id !== SPREADSHEET_ID) throw new Error('スプレッドシートが見つからない: ' + id);
      return ss;
    },
    flush: () => {
      calls.push('flush');
    },
    getUi: () => ({
      createMenu: (name: string) => {
        const node: MenuNode = { name, items: [], subs: [] };
        const b: any = {
          node,
          addItem: (label: string, fn: string) => {
            node.items.push([label, fn]);
            return b;
          },
          addSeparator: () => b,
          addSubMenu: (sub: any) => {
            node.subs.push(sub.node);
            return b;
          },
          addToUi: () => {
            menus.push(node);
            return b;
          },
        };
        return b;
      },
      // 貼る欄。state.promptReply が null なら「キャンセル」を押した形にする
      prompt: (...args: unknown[]) => {
        prompts.push(text(...args));
        return {
          getSelectedButton: () => (state.promptReply === null ? 'CANCEL' : 'OK'),
          getResponseText: () => state.promptReply ?? '',
        };
      },
      alert: (...args: unknown[]) => {
        dialogs.push(text(...args));
        return 'OK';
      },
      showModalDialog: (out: any, title: string) => {
        dialogs.push(`${title ?? ''}\n${out?.getContent?.() ?? ''}`);
      },
      showModelessDialog: (out: any, title: string) => {
        dialogs.push(`${title ?? ''}\n${out?.getContent?.() ?? ''}`);
      },
      ButtonSet: { OK_CANCEL: 'OK_CANCEL', OK: 'OK' },
      Button: { OK: 'OK', CANCEL: 'CANCEL' },
    }),
  };

  const PropertiesService = {
    getScriptProperties: () => ({
      getProperty: (k: string) => props.get(k) ?? null,
      setProperty: (k: string, v: string) => {
        props.set(k, v);
      },
      setProperties: (obj: Record<string, string>) => {
        for (const [k, v] of Object.entries(obj)) props.set(k, v);
      },
    }),
  };
  const ContentService: any = {
    MimeType: { JSON: 'JSON', TEXT: 'TEXT' },
    createTextOutput: (t: string) => {
      const out: any = {
        text: t,
        mime: 'TEXT',
        setMimeType: (m: string) => {
          out.mime = m;
          return out;
        },
        getContent: () => out.text,
      };
      outputs.push(out);
      return out;
    },
  };
  const LockService = {
    getScriptLock: () => ({
      waitLock: () => {
        calls.push('lock.wait');
      },
      releaseLock: () => {
        calls.push('lock.release');
      },
    }),
  };

  // HtmlService。テンプレートは、コードが代入した値を tpl に残す。evaluate の結果に、メタタグなどを残す
  const HtmlService: any = {
    XFrameOptionsMode: { ALLOWALL: 'ALLOWALL', DEFAULT: 'DEFAULT' },
    createTemplateFromFile: (name: string) => {
      const p = resolve(GAS_DIR, name + '.html');
      const raw = existsSync(p) ? readFileSync(p, 'utf8') : '';
      const out: any = {
        content: raw,
        metaTags: [] as [string, string][],
        xFrame: 'DEFAULT',
        title: '',
        getContent: () => out.content,
        addMetaTag: (n: string, c: string) => {
          out.metaTags.push([n, c]);
          return out;
        },
        setXFrameOptionsMode: (m: string) => {
          out.xFrame = m;
          return out;
        },
        setTitle: (t: string) => {
          out.title = t;
          return out;
        },
      };
      const tpl: any = { evaluate: () => out };
      templates.push({ name, tpl, out });
      return tpl;
    },
    createHtmlOutput: (content: string) => lenient({ getContent: () => content }),
  };

  const ScriptApp = { getService: () => ({ getUrl: () => o.url }) };
  const Session = {
    getActiveUser: () => ({ getEmail: () => o.active }),
    getEffectiveUser: () => ({ getEmail: () => o.effective }),
  };

  const blobOf = (bytes: number[], mime = 'application/octet-stream', name = '') => {
    const b: any = {
      getBytes: () => bytes,
      getContentType: () => mime,
      getName: () => name,
      setName: (n: string) => {
        name = n;
        return b;
      },
    };
    return b;
  };
  const Utilities = {
    DigestAlgorithm: { SHA_256: 'SHA_256', MD5: 'MD5' },
    computeDigest: (alg: string, value: string | number[]) => {
      if (alg !== 'SHA_256') throw new Error('テストダブルは SHA_256 だけ');
      const input = typeof value === 'string' ? Buffer.from(value, 'utf8') : toUnsigned(value);
      return toSigned(createHash('sha256').update(input).digest());
    },
    base64Encode: (v: string | number[]) =>
      (typeof v === 'string' ? Buffer.from(v, 'utf8') : toUnsigned(v)).toString('base64'),
    base64Decode: (s: string) => toSigned(Buffer.from(s, 'base64')),
    newBlob: (bytes: number[], mime?: string, name?: string) => blobOf(bytes, mime, name),
  };

  const newId = (method: DriveMethod) => `DUMMYFILEID${method.toUpperCase()}${++state.fileSeq}`;
  const addFile = (method: DriveMethod, name: string, bytes: number[]): FakeFile => {
    const f: FakeFile = { id: newId(method), name, method, bytes, shared: false, trashed: false };
    files.set(f.id, f);
    return f;
  };
  const mayRead = (id: string): boolean => {
    if (id === FOREIGN_ID || id === SPREADSHEET_ID) return o.foreignReadable;
    return files.has(id);
  };
  // drive.file だけの許可で、作っていないファイルを開いたときの文言（本物の文言は開発者の確認で分かる）
  const notFound = (id: string) =>
    new Error(
      'Exception: No item with the given ID could be found, or you do not have permission to access it. ID: ' +
        id,
    );
  const DriveApp: any = {
    Access: { ANYONE_WITH_LINK: 'ANYONE_WITH_LINK', ANYONE: 'ANYONE' },
    Permission: { VIEW: 'VIEW' },
    createFile: (blob: any) => {
      calls.push('DriveApp.createFile');
      if (o.createFails.includes('driveapp'))
        throw new Error('Exception: Access denied: DriveApp.');
      const f = addFile('driveapp', blob.getName(), blob.getBytes());
      return {
        getId: () => f.id,
        getName: () => f.name,
        setSharing: () => {
          calls.push('DriveApp.setSharing');
          if (o.shareFails.includes('driveapp')) throw new Error('Exception: sharing refused');
          f.shared = true;
        },
        getBlob: () => blobOf(f.bytes, 'image/png', f.name),
        setTrashed: () => {
          f.trashed = true;
        },
      };
    },
    getFileById: (id: string) => {
      calls.push('DriveApp.getFileById');
      if (!mayRead(id)) throw notFound(id);
      const f = files.get(id);
      const name = f ? f.name : id === FOREIGN_ID ? FOREIGN_NAME : 'container';
      return {
        getId: () => id,
        getName: () => name,
        getBlob: () => blobOf(f ? f.bytes : [0], 'image/png', name),
      };
    },
  };

  const Drive: any = {
    Files: {
      create: (resource: any, blob: any) => {
        calls.push('Drive.Files.create');
        if (o.createFails.includes('advanced'))
          throw new Error('GoogleJsonResponseException: API call to drive.files.create failed');
        const f = addFile('advanced', resource.name, blob.getBytes());
        return { id: f.id };
      },
      // alt: 'media' は中身（Blob 風の値）を返す。ほかは、メタデータだけ
      get: (id: string, params: any) => {
        calls.push('Drive.Files.get');
        if (!mayRead(id))
          throw new Error(
            'GoogleJsonResponseException: API call to drive.files.get failed with error: File not found: ' +
              id,
          );
        const f = files.get(id);
        if (params && params.alt === 'media') return blobOf(f ? f.bytes : [0], 'image/png', '');
        return { id };
      },
    },
    Permissions: {
      create: (_resource: any, id: string) => {
        calls.push('Drive.Permissions.create');
        if (o.shareFails.includes('advanced'))
          throw new Error('GoogleJsonResponseException: permission refused');
        const f = files.get(id);
        if (!f) throw new Error('File not found: ' + id);
        f.shared = true;
        return { id: 'DUMMYPERM' };
      },
    },
  };

  const injected: Record<string, any> = {
    LockService,
    SpreadsheetApp,
    PropertiesService,
    ContentService,
    HtmlService,
    ScriptApp,
    Session,
    Utilities,
    DriveApp,
    Drive,
    console,
  };

  // T16 のファイルを順に読み込む。withT17 なら、一緒に送る T1-7 のファイル（T17Logic.js、T17Api.js。T17Menu.js は送らない）も読む
  function load(withT17 = false): any {
    const ctx = vm.createContext({ ...injected });
    const paths = [
      ...T16_FILES.map((f) => ({ f, p: resolve(GAS_DIR, f) })),
      ...(withT17 ? T17_FILES.map((f) => ({ f, p: resolve(T17_DIR, f) })) : []),
    ];
    for (const { f, p } of paths) {
      if (!existsSync(p)) continue;
      vm.runInContext(readFileSync(p, 'utf8'), ctx, { filename: f });
    }
    return ctx;
  }

  // ログのタブの行（見出しを除く）を、9列（日時、送り元、ビルド、vid、開き方、URL の形、事実、値、詳細）の文字列の配列にする
  function logRows(): string[][] {
    const sh = sheets.get(LOG);
    if (!sh) return [];
    const out: string[][] = [];
    for (let r = 2; r <= sh.getLastRow(); r++) {
      out.push([1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => String(sh.valueAt(r, c))));
    }
    return out;
  }

  return {
    opts: o,
    calls,
    props,
    sheets,
    menus,
    outputs,
    dialogs,
    prompts,
    templates,
    files,
    formulaCells,
    ss,
    injected,
    load,
    logRows,
    sheetOf: (n: string) => sheets.get(n),
    setActiveNull: (b: boolean) => {
      state.activeNull = b;
    },
    // 貼る欄に入れる文字列。null なら「キャンセル」
    setPromptReply: (s: string | null) => {
      state.promptReply = s;
    },
    // 開発者が手で作ったファイル（このシステムが作っていない）
    foreignId: FOREIGN_ID,
  };
}

// vm の外の値として比べやすくする
export function plain<T>(v: T): T {
  return JSON.parse(JSON.stringify(v ?? null));
}

// ファイルの中のトップレベルの const の値を、文脈の中で評価して取り出す（const は文脈の property にならない）
export function constOf(ctx: any, name: string): any {
  return vm.runInContext(`typeof ${name} === 'undefined' ? undefined : ${name}`, ctx);
}

// デプロイの印（ID の SHA-256 の先頭8字）
export const depMark = (id: string): string =>
  createHash('sha256').update(id, 'utf8').digest('hex').slice(0, 8);
