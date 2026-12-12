// 読み直しの照合と、読む時間の1回分（DESIGN.md §2、§4）。GAS のグローバルを使わず、Cache と Sheet は引数で受け取る。
import { describeError, type Slot } from '../../../src/loader/codec';
import {
  readSlotFile,
  readSlotHeader,
  type CacheLike,
  type SheetLike,
} from '../../../src/loader/storage';

type NamedFile = { name: string; source: string };

/** read が返した本文を、元の本文と比べる。読めない（null）、例外、1字でも違えば false。例外は種類だけ持つ。 */
export function restoredFiles(
  files: NamedFile[],
  read: (name: string) => string | null,
): { name: string; restored: boolean; errorType: string }[] {
  return files.map((f) => {
    try {
      return { name: f.name, restored: read(f.name) === f.source, errorType: '' };
    } catch (error) {
      return { name: f.name, restored: false, errorType: describeError(error) };
    }
  });
}

/** ローダーの読む関数で、キャッシュから全ファイルを読み直す。読む間にシートを返す関数が呼ばれたら sheetTouched。 */
export function verifyFromCache(p: {
  sheet: SheetLike;
  cache: CacheLike;
  slot: Slot;
  id: string;
  files: NamedFile[];
}): { restored: boolean; sheetTouched: boolean; errorType: string } {
  let sheetTouched = false;
  const lazy = (): SheetLike => {
    sheetTouched = true;
    return p.sheet;
  };
  const header = (() => {
    try {
      return readSlotHeader(lazy, p.cache, p.slot, p.id);
    } catch {
      return null;
    }
  })();
  if (!header) return { restored: false, sheetTouched, errorType: '' };
  const results = restoredFiles(p.files, (name) =>
    readSlotFile(lazy, p.cache, p.slot, header, name),
  );
  return {
    restored: results.every((r) => r.restored),
    sheetTouched,
    errorType: results.find((r) => r.errorType)?.errorType ?? '',
  };
}

export type MeasureEnv = {
  now(): number;
  getCache(): CacheLike & { removeAll(keys: string[]): void };
  findSheet(): SheetLike | null;
  evaluate(source: string): void;
};

export type RunResult = {
  readMs: number;
  evalMs: number;
  totalMs: number;
  readFrom: 'cache' | 'sheet';
  evalError: string;
  evaluated: boolean;
  readError: string;
};

/**
 * お客さんの1回の実行でローダーがする処理（キャッシュを取り出す、見出しと Code を読む、評価する）の時間を測る。
 * シートは、ローダーと同じく、要るときに1回だけ時間の中で探す（キャッシュから読めた回では探さない）。
 * kind が 'sheet' のときは、測る前に keys をキャッシュから消す。測る前に同じ鍵を読まない。
 * V8 が前の評価を使い回さないように、評価する本文の末尾に //<操作の始まりの時刻>-<kind>-<回> を足す。
 */
export function measureOnce(
  env: MeasureEnv,
  p: {
    slot: Slot;
    id: string;
    kind: 'cache' | 'sheet';
    run: number;
    startedAt: number;
    keys: string[];
  },
): RunResult {
  if (p.kind === 'sheet') env.getCache().removeAll(p.keys);
  const t0 = env.now();
  const cache = env.getCache();
  let sheet: SheetLike | null | undefined;
  let sheetTouched = false;
  const lazy = (): SheetLike | null => {
    sheetTouched = true;
    if (sheet === undefined) sheet = env.findSheet();
    return sheet;
  };
  let source: string | null = null;
  let readError = '';
  try {
    const header = readSlotHeader(lazy, cache, p.slot, p.id);
    source = header ? readSlotFile(lazy, cache, p.slot, header, 'Code') : null;
  } catch (error) {
    readError = describeError(error);
  }
  const t1 = env.now();
  let evalError = '';
  if (source !== null) {
    try {
      env.evaluate(`${source}//${p.startedAt}-${p.kind}-${p.run}`);
    } catch (error) {
      evalError = describeError(error);
    }
  }
  const t2 = env.now();
  return {
    readMs: t1 - t0,
    evalMs: t2 - t1,
    totalMs: t2 - t0,
    readFrom: sheetTouched ? 'sheet' : 'cache',
    evalError,
    evaluated: source !== null,
    readError,
  };
}
