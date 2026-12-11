// 1回の入口の呼び出しの中だけで使う状態（docs/to-be/spec/loader.md §4、§5、§6）。呼び出しをまたいで覚えを残さない。
import type { ModuleContext, OucaModule } from './contract';
import {
  parsePointer,
  validateBundle,
  type ActivePointer,
  type Bundle,
  type Slot,
  type SlotHeader,
} from './codec';
import { stage } from './failure';
import { CODE_TAB_NAME, readSlotFile, readSlotHeader, type CacheLike } from './storage';

export const SPREADSHEET_ID_PROPERTY = 'OUCA_L_SPREADSHEET_ID';
export const ACTIVE_BUNDLE_PROPERTY = 'OUCA_L_ACTIVE_BUNDLE';
export const LAST_UPDATED_AT_PROPERTY = 'OUCA_L_LAST_UPDATED_AT';
export const STOPPED_AT_PROPERTY = 'OUCA_L_STOPPED_AT';

export type Props = Record<string, string>;
type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;

/** getProperties() を1回だけ呼んで全部を読む。例外は止まった所 props。 */
export function readProps(): Props {
  return stage('props', () => PropertiesService.getScriptProperties().getProperties());
}

/** 保存した ID で開く。ID がない、開けないときは null。 */
export function openSavedSpreadsheet(props: Props): Spreadsheet | null {
  const id = props[SPREADSHEET_ID_PROPERTY];
  if (typeof id !== 'string' || id === '') return null;
  try {
    return SpreadsheetApp.openById(id);
  } catch {
    return null;
  }
}

/** 稼働中のバンドル。1回の実行の中では決めた後に変えない。 */
export type Active = {
  version: string;
  usingInitialCode: boolean;
  readFile(name: string): string | null;
};

type ModuleField = keyof OucaModule;

export type Run = {
  pointer: ActivePointer;
  props: Props;
  /** 止まった所 bundle。タブがない、見出しが読めない、id が違うときだけ初期のコード。シートを読む処理の例外は失敗 */
  active(): Active;
  /** pointer.prev の保存場所の見出しが読めるか（§7.4 の canRollback）。読む処理の例外は、読めない */
  prevReadable(): boolean;
  /** 止まった所 module.eval。欄がない、関数でないときもここ */
  method(name: ModuleField): (...args: unknown[]) => unknown;
  /** 止まった所 module.eval。配列でないときもここ */
  list(name: 'adminOps' | 'uploadOps'): readonly string[];
  ctx(): ModuleContext;
};

/** キャッシュを取り出す処理の例外は、キャッシュにない場合として扱う（§5、§3.6）。 */
const NO_CACHE: CacheLike = {
  get: () => null,
  getAll: () => ({}),
  put: () => undefined,
  putAll: () => undefined,
};

function scriptCache(): CacheLike {
  try {
    return CacheService.getScriptCache();
  } catch {
    return NO_CACHE;
  }
}

/** 初期のコード。使うときだけ読む（§2）。 */
function loadInitialBundle(): Bundle {
  const bundle = validateBundle(JSON.parse(__OUCA_INITIAL_BUNDLE__));
  if (bundle === null) throw new Error('initial bundle is invalid');
  return bundle;
}

export function createRun(props: Props, spreadsheet: Spreadsheet, pointer: ActivePointer): Run {
  let sheet: ReturnType<Spreadsheet['getSheetByName']> | undefined;
  const sheetSource = () => {
    if (sheet === undefined) sheet = spreadsheet.getSheetByName(CODE_TAB_NAME);
    return sheet;
  };
  const headerOf = (slot: Slot, id: string): SlotHeader | null =>
    readSlotHeader(sheetSource, scriptCache(), slot, id);

  const resolveActive = (): Active => {
    const header = headerOf(pointer.slot, pointer.id);
    if (header) {
      const files = new Map<string, string | null>();
      return {
        version: header.version,
        usingInitialCode: false,
        readFile(name) {
          if (files.has(name)) return files.get(name) ?? null;
          const text = readSlotFile(sheetSource, scriptCache(), pointer.slot, header, name);
          files.set(name, text);
          return text;
        },
      };
    }
    const bundle = loadInitialBundle();
    return {
      version: bundle.version,
      usingInitialCode: true,
      readFile: (name) => bundle.files.find((f) => f.name === name)?.source ?? null,
    };
  };

  let active: Active | undefined;
  const getActive = (): Active => {
    if (active === undefined) {
      const resolved = stage('bundle', resolveActive);
      active = resolved;
    }
    return active;
  };

  let moduleObject: OucaModule | undefined;
  const getModule = (): OucaModule =>
    stage('module.eval', () => {
      if (moduleObject === undefined) {
        const source = getActive().readFile('Code');
        if (typeof source !== 'string') throw new Error('Code is missing');
        const evaluated: unknown = new Function(source)();
        if (typeof evaluated !== 'object' || evaluated === null || Array.isArray(evaluated)) {
          throw new Error('module is not an object');
        }
        moduleObject = evaluated as OucaModule;
      }
      return moduleObject;
    });

  let context: ModuleContext | undefined;
  return {
    pointer,
    props,
    active: getActive,
    prevReadable() {
      if (pointer.prev === null) return false;
      try {
        return headerOf(pointer.prev.slot, pointer.prev.id) !== null;
      } catch {
        return false;
      }
    },
    method(name) {
      const module = getModule();
      return stage('module.eval', () => {
        const fn = module[name];
        if (typeof fn !== 'function') throw new Error(`${name} is not a function`);
        return (fn as (...args: unknown[]) => unknown).bind(module);
      });
    },
    list(name) {
      const module = getModule();
      return stage('module.eval', () => {
        const list = module[name];
        if (!Array.isArray(list)) throw new Error(`${name} is not an array`);
        return list as readonly string[];
      });
    },
    ctx() {
      if (context === undefined) {
        const a = getActive();
        context = Object.freeze({
          spreadsheet,
          systemVersion: a.version,
          usingInitialCode: a.usingInitialCode,
          readFile: (name: string) => a.readFile(name),
        });
      }
      return context;
    },
  };
}

/** 初期設定が済んでいるかの判定の元。 */
export const readPointer = (props: Props): ActivePointer | null =>
  parsePointer(props[ACTIVE_BUNDLE_PROPERTY]);
