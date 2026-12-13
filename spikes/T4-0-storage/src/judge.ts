// ログの事実から DESIGN.md §5 の判定を計算する純粋関数。

/** 判定に使う事実の項目。ログに書く項目の名前と同じ。ここにない項目は、判定に使わない補助の記録。 */
export const FACT_ITEMS = [
  'stoppedAt', // target: 1a〜2b、name: reread、value: time。その列を書いた後に時間で止まった記録（これより前の読み直しの事実は使わない）
  'rows', // target: 列 A〜D。書いた行数
  'preWriteFormat', // target: 列 B、D。書く前の書式の種類（'@'、'mixed' なら V1b は未確定）
  'writeError', // target: 列。例外の種類。なければ ''
  'matchedCells', // target: 列。一致したセルの数
  'fileRestored', // target: 列、name: ファイル名。書いた実行で元の本文に戻ったか（boolean）
  'rereadRestored', // target: 列、name: ファイル名。別の実行での読み直しで元の本文に戻ったか（boolean）
  'wideWriteError', // target: cell1〜cell3（1c の行）。書く処理の例外の種類。なければ ''
  'wideMatched', // target: cell1〜cell3。同じ実行での読み直しで元と一致したか（boolean）
  'wideChars', // target: cell1〜cell3。読み直した字数（3行目は記録だけ）
  'wideRereadMatched', // target: cell1、cell2。別の実行（3a）での読み直しで元と一致したか（boolean）
  'cachePutError', // target: bundle | bundleLarge | threeByte | emoji。例外の種類。なければ ''
  'cacheRestored', // target: 同上。読み直して元に戻ったか（boolean）
  'cacheSheetTouched', // target: bundle | bundleLarge。読む間にシートに触れたか（boolean）
  'totalMs', // target: cache | sheet | cacheLarge | sheetLarge、run: 回の番号。読む＋評価する合計
  'readFrom', // target と run は totalMs と同じ。'cache'（シートに触れなかった）か 'sheet'
  'evalError', // 同上。評価の例外の種類。なければ ''
  'evaluated', // 同上。評価したか（boolean）
] as const;
export type FactItem = (typeof FACT_ITEMS)[number];

export type Fact = {
  item: FactItem;
  target: string;
  name?: string;
  run?: number;
  value: number | boolean | string;
};

export type JudgeCheck = 'V1' | 'V1b' | 'V1c' | 'V2' | 'V2b' | 'V3cache' | 'V3sheet' | 'V3b';
export type Verdict =
  | 'match'
  | 'mismatch'
  | 'cannot-write'
  | 'large-only-cannot-write'
  | 'cache-ok'
  | 'cache-expiry-error'
  | 'cache-value-fail'
  | 'cache-bundle-put-fail'
  | 'cache-large-put-fail'
  | 'cache-put-unreadable'
  | 'fast'
  | 'slow'
  | 'recorded'
  | 'unsettled';

export type Judgment = {
  check: JudgeCheck;
  verdict: Verdict;
  /** 根拠の数値（例 mismatchedCells.A、maxMs、runs） */
  evidence: Record<string, number | string | boolean>;
  /** unsettled のとき、足りない事実の名前（`<item>:<target>` か `<item>:<target>:<name>`） */
  missing: string[];
  /** unsettled のとき、押し直す項目（1a〜4b。README の表と同じ対応） */
  redo: string[];
  /** 設計への影響の文（DESIGN.md §5） */
  impact: string;
};

const FILE_NAMES = ['Code', 'admin', 'index'];
const CACHE_MAX_MS = 250;
const SHEET_MAX_MS = 2000;
const MIN_RUNS = 5;

/** 列を記録する項目 */
const COLUMN_ITEM: Record<string, string> = { A: '1a', B: '1b', C: '2a', D: '2b' };
const TIME_ITEM: Record<string, string> = {
  cache: '4a',
  sheet: '4a',
  cacheLarge: '4b',
  sheetLarge: '4b',
};

/** 別の実行での読み直しを記録する項目。見込み（A、B 列）は 3a、大きい（C、D 列）は 3b。 */
const REREAD_ITEM: Record<string, string> = { A: '3a', B: '3a', C: '3b', D: '3b' };

/** 事実を記録する項目（押し直す項目）。キャッシュは 3c。 */
function redoItem(item: FactItem, target: string): string {
  if (item === 'wideRereadMatched') return '3a';
  if (item.startsWith('wide')) return '1c';
  if (item === 'rereadRestored') return REREAD_ITEM[target] ?? '3a';
  if (item.startsWith('cache')) return '3c';
  if (item === 'totalMs' || item === 'readFrom' || item === 'evalError' || item === 'evaluated') {
    return TIME_ITEM[target] ?? '4a';
  }
  return COLUMN_ITEM[target] ?? '1a';
}

const IMPACT: Record<string, string> = {
  'V1.large-only-cannot-write':
    'セルの字数は A 列と同じなので、1回の setValues で書く量が原因と考えられる。C 列を行の範囲に分けて書く検証をしてから、§3.3 の書く手順を「分けて書く」に直すかを、テンプレートの前に決める',
  'V1.cannot-write':
    '例外の種類と、そのときのセルの字数を記録する。断片の字数を下げて、もう一度検証する',
  'V1.mismatch':
    '一致しない行の字数と型から原因を分け、断片の字数（45,000 字）か接頭辞を直す。テンプレートの前に §3 を直し、もう一度検証する',
  'V1.match': 'loader.md §3 のまま',
  'V1b.unsettled':
    '`|` だけの確かめにならない。その列の書式を「自動」に戻してから、1b か 2b を押し直す',
  'V1b.cannot-write':
    '書式なしテキストが要る。T4-1 と T4-7 の書く処理で、書く前に書式を設定することを、レビューで必ず確認する（§3.3 のまま）',
  'V1b.mismatch': '同上',
  'V1b.match': '`|` だけでも文字のまま残る。書式は念のための重ねとして §3.3 のまま',
  'V1c.unsettled': 'まとめの「押し直す項目」に出た項目を押し直す',
  'V1c.cannot-write':
    '1つのセルの上限を 45,000 字にそろえる。`src/server/sheets/schema.ts` の `CELL_LIMITS.maxChars` を 45,000 にし、設計書 §2.13（`_公開の履歴` は 45,000 字を超えたら分ける）と §2.17（アイコンの data URL は 45,000 字未満）を直す。直すのは T3-5（#110）と T4-2（#27）で、テンプレートの前に終える。45,000 字で足りると言えるのは、V1 が「一致する」ときに限る。V1 も一致しないときは V1 の影響に従い、Sheets がセルの字をどう数えるかを調べる',
  'V1c.mismatch': '「書けない」と同じ',
  'V1c.match':
    '設計書 §2.13 と §2.17 のまま。設計書の「5万字まで入ることは未確認」を、検証済み（T4-0 の V1c）に直し、`docs/to-be/spikes.md` に結果を書く',
  'V2.cache-expiry-error': '期限を下げる（§3.6 を直す）',
  'V2.cache-value-fail':
    '1つの値の字数（30,000 字）を下げる。ローダーの定数なので、テンプレートの前に §3.6 を直す',
  'V2.cache-bundle-put-fail':
    '例外の種類を記録し、§3.6 の置き方（一度に置く量）を、テンプレートの前に直す',
  'V2.cache-put-unreadable':
    '欠けた項目はシートから読むので動きは正しい。キャッシュが効かない分、V3 のシートから読む時間で判断する',
  'V2.cache-ok': '§3.6 のまま',
  'V2b.cache-large-put-fail':
    '見込みを超えて大きくなると、キャッシュに置けず、毎回シートから読む。§3.6 の置き方を、一度に置く量を分ける形に直すかを、V3b のシートからの時間と合わせて、テンプレートの前に決める',
  'V2b.cache-put-unreadable': '同上',
  'V2b.cache-ok': '§3.6 のまま',
  'V3cache.unsettled':
    'V2 の判定と合わせて、メインのセッションが原因を調べる。シートに触れた回だけなら、キャッシュが期限より先に消えた見込みなので、3c と 4a を押し直す',
  'V3cache.slow':
    'お客さんの1回目の通信が3秒を超え得る。前回のメニューを先に出す処理は採らない（設計書 §4.2、#128）ので、待ちはスプラッシュで見せる。測った数字を添えて、扱い（ビルドで Code を縮める、キャッシュを切らさない、お客さんの経路だけの小さいファイル、目安の見直し）を開発者に選んでもらう',
  'V3cache.fast': '§3.6 のまま',
  'V3sheet.unsettled':
    '足りない回を測り直す。シートに触れなかった回があれば、キャッシュの項目を消す処理が効いていないので、メインのセッションが原因を調べる',
  'V3sheet.slow':
    'キャッシュが切れた後の最初のお客さんが待つ。期限の前にキャッシュを置き直す処理をローダーに入れるかを、テンプレートの前に決める',
  'V3sheet.fast': '§3.6 のまま',
  'V3b.recorded': '判定しない。見込みを超えて大きくなったときの目安にする',
};

type Value = Fact['value'];
type Index = {
  scalar: (item: FactItem, target: string, name?: string) => Value | undefined;
  /** ログに書いた順の番号（同じ事実は後のもの）。なければ undefined。 */
  seq: (item: FactItem, target: string, name?: string) => number | undefined;
  runs: (item: FactItem, target: string) => Map<number, Value>;
};

/** 同じ事実（item、target、name、run が同じ）は、後のものを使う。 */
function index(facts: Fact[]): Index {
  const map = new Map<string, Value>();
  const order = new Map<string, number>();
  facts.forEach((f, i) => {
    const k = `${f.item}|${f.target}|${f.name ?? ''}|${f.run ?? ''}`;
    map.set(k, f.value);
    order.set(k, i);
  });
  return {
    seq: (item, target, name) => order.get(`${item}|${target}|${name ?? ''}|`),
    scalar: (item, target, name) => map.get(`${item}|${target}|${name ?? ''}|`),
    runs: (item, target) => {
      const out = new Map<number, Value>();
      const prefix = `${item}|${target}||`;
      for (const [k, v] of map) {
        if (k.startsWith(prefix) && k.length > prefix.length) {
          out.set(Number(k.slice(prefix.length)), v);
        }
      }
      return out;
    },
  };
}

class Missing {
  names: string[] = [];
  redo = new Set<string>();
  add(item: FactItem, target: string, name?: string): void {
    this.names.push(name === undefined ? `${item}:${target}` : `${item}:${target}:${name}`);
    this.redo.add(redoItem(item, target));
  }
  get redoList(): string[] {
    return [...this.redo].sort();
  }
}

function make(
  check: JudgeCheck,
  verdict: Verdict,
  evidence: Judgment['evidence'] = {},
  missing: Missing = new Missing(),
): Judgment {
  return {
    check,
    verdict,
    evidence,
    missing: missing.names,
    redo: missing.redoList,
    impact: IMPACT[`${check}.${verdict}`] ?? '',
  };
}

const isString = (v: unknown): v is string => typeof v === 'string';
const isBoolean = (v: unknown): v is boolean => typeof v === 'boolean';
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** V1 と V1b。順は表のとおり（書けない、一致しない、未確定、一致する）。V1 は先頭に「大きいだけ書けない」。 */
function judgeSave(check: 'V1' | 'V1b', columns: [string, string], idx: Index): Judgment {
  const evidence: Judgment['evidence'] = {};
  const missing = new Missing();
  const writeErrors: Record<string, boolean> = {};
  const writeKnown: Record<string, boolean> = {};
  let mismatched = false;
  for (const col of columns) {
    const rows = idx.scalar('rows', col);
    const matched = idx.scalar('matchedCells', col);
    const error = idx.scalar('writeError', col);
    if (!isFiniteNumber(rows)) missing.add('rows', col);
    // 書いた後に時間で止まった記録より前の読み直しの事実は、前に済んだ回のものなので使わない
    const stop = idx.seq('stoppedAt', COLUMN_ITEM[col]!, 'reread');
    const stale = (item: FactItem, name?: string): boolean => {
      const at = idx.seq(item, col, name);
      return stop !== undefined && at !== undefined && at < stop;
    };
    if (!isFiniteNumber(matched) || stale('matchedCells')) missing.add('matchedCells', col);
    if (!isString(error)) missing.add('writeError', col);
    writeKnown[col] = isString(error);
    writeErrors[col] = isString(error) && error !== '';
    if (writeErrors[col]) evidence[`writeError.${col}`] = error as string;
    if (isFiniteNumber(rows)) evidence[`rows.${col}`] = rows;
    if (isFiniteNumber(rows) && isFiniteNumber(matched) && !stale('matchedCells')) {
      evidence[`mismatchedCells.${col}`] = rows - matched;
      if (matched !== rows && !stale('matchedCells')) mismatched = true;
    }
    for (const name of FILE_NAMES) {
      for (const item of ['fileRestored', 'rereadRestored'] as const) {
        const restored = idx.scalar(item, col, name);
        if (item === 'fileRestored' && stale('fileRestored', name)) missing.add(item, col, name);
        else if (!isBoolean(restored)) missing.add(item, col, name);
        else if (!restored) {
          mismatched = true;
          evidence[
            `${item === 'fileRestored' ? 'fileNotRestored' : 'rereadNotRestored'}.${col}.${name}`
          ] = true;
        }
      }
    }
  }
  if (check === 'V1b') {
    const format = new Missing();
    for (const col of columns) {
      const pre = idx.scalar('preWriteFormat', col);
      if (!isString(pre)) missing.add('preWriteFormat', col);
      else if (pre === '@' || pre === 'mixed') format.add('preWriteFormat', col);
    }
    if (format.names.length > 0) return make(check, 'unsettled', evidence, format);
  }
  const [first, second] = columns;
  if (check === 'V1' && writeKnown[first] && !writeErrors[first] && writeErrors[second]) {
    return make(check, 'large-only-cannot-write', evidence);
  }
  if (writeErrors[first] || writeErrors[second]) return make(check, 'cannot-write', evidence);
  if (mismatched) return make(check, 'mismatch', evidence);
  if (missing.names.length > 0) return make(check, 'unsettled', evidence, missing);
  return make(check, 'match', evidence);
}

const WIDE_CELLS = ['cell1', 'cell2'] as const;

/**
 * V1c。順は表のとおり（事実がない、書けない、書けたのに読み直しがない、一致しない、一致する）。
 * 3行目（cell3）は判定に使わず、書けたか、例外か、読み直した字数を根拠に出す。
 */
function judgeWide(idx: Index): Judgment {
  const evidence: Judgment['evidence'] = {};
  const all = new Missing();
  const lack1c = new Missing();
  const lack3a = new Missing();
  let writeFailed = false;
  let mismatched = false;
  for (const t of [...WIDE_CELLS, 'cell3']) {
    const error = idx.scalar('wideWriteError', t);
    const chars = idx.scalar('wideChars', t);
    if (isString(error) && error !== '') evidence[`writeError.${t}`] = error;
    if (isFiniteNumber(chars)) evidence[`chars.${t}`] = chars;
    if (t === 'cell3') continue;
    const matched = idx.scalar('wideMatched', t);
    const reread = idx.scalar('wideRereadMatched', t);
    if (!isString(error)) {
      lack1c.add('wideWriteError', t);
      all.add('wideWriteError', t);
      all.add('wideRereadMatched', t);
    } else if (error !== '') {
      writeFailed = true;
    } else {
      if (!isBoolean(matched)) {
        lack1c.add('wideMatched', t);
        all.add('wideMatched', t);
      } else if (!matched) mismatched = true;
      if (!isBoolean(reread)) {
        lack3a.add('wideRereadMatched', t);
        all.add('wideRereadMatched', t);
      } else if (!reread) mismatched = true;
    }
  }
  if (lack1c.names.length > 0) return make('V1c', 'unsettled', evidence, all);
  if (writeFailed) return make('V1c', 'cannot-write', evidence);
  if (lack3a.names.length > 0) return make('V1c', 'unsettled', evidence, lack3a);
  if (mismatched) return make('V1c', 'mismatch', evidence);
  return make('V1c', 'match', evidence);
}

/** V2（バンドルは bundle、値の2つあり）と V2b（bundleLarge）。 */
function judgeCache(idx: Index, large: boolean): Judgment {
  const check: JudgeCheck = large ? 'V2b' : 'V2';
  const targets = large ? ['bundleLarge'] : ['bundle', 'threeByte', 'emoji'];
  const missing = new Missing();
  const putError: Record<string, boolean> = {};
  const failed: Record<string, boolean> = {};
  for (const t of targets) {
    const error = idx.scalar('cachePutError', t);
    const restored = idx.scalar('cacheRestored', t);
    if (!isString(error)) missing.add('cachePutError', t);
    if (!isBoolean(restored)) missing.add('cacheRestored', t);
    putError[t] = isString(error) && error !== '';
    failed[t] = restored === false;
  }
  const bundle = large ? 'bundleLarge' : 'bundle';
  const touched = idx.scalar('cacheSheetTouched', bundle);
  if (!isBoolean(touched)) missing.add('cacheSheetTouched', bundle);
  if (missing.names.length > 0) return make(check, 'unsettled', {}, missing);
  const evidence: Judgment['evidence'] = { sheetTouched: touched as boolean };
  for (const t of targets) {
    evidence[`putError.${t}`] = putError[t]!;
    evidence[`restored.${t}`] = !failed[t];
  }
  const unreadable = failed[bundle] || touched === true;
  if (large) {
    if (putError[bundle]) return make(check, 'cache-large-put-fail', evidence);
    if (unreadable) return make(check, 'cache-put-unreadable', evidence);
    return make(check, 'cache-ok', evidence);
  }
  if (targets.every((t) => putError[t])) return make(check, 'cache-expiry-error', evidence);
  if (putError.threeByte || putError.emoji || failed.threeByte || failed.emoji) {
    return make(check, 'cache-value-fail', evidence);
  }
  if (putError.bundle) return make(check, 'cache-bundle-put-fail', evidence);
  if (unreadable) return make(check, 'cache-put-unreadable', evidence);
  return make(check, 'cache-ok', evidence);
}

type RunSummary = {
  times: number[];
  /** 時間が有限の数の回の番号 */
  runs: number[];
  wrongSource: number;
  evalErrors: number;
  notEvaluated: number;
};

/** target の回を調べる。事実が欠けた回は missing に足す。expectedFrom と違う readFrom の回は wrongSource に数える。 */
function summarizeRuns(
  idx: Index,
  target: string,
  expectedFrom: 'cache' | 'sheet',
  missing: Missing,
): RunSummary {
  const totals = idx.runs('totalMs', target);
  const out: RunSummary = { times: [], runs: [], wrongSource: 0, evalErrors: 0, notEvaluated: 0 };
  const lack = new Set<FactItem>();
  for (const [run, value] of totals) {
    if (!isFiniteNumber(value)) continue;
    out.times.push(value);
    out.runs.push(run);
    const from = idx.runs('readFrom', target).get(run);
    const err = idx.runs('evalError', target).get(run);
    const done = idx.runs('evaluated', target).get(run);
    if (!isString(from)) lack.add('readFrom');
    else if (from !== expectedFrom) out.wrongSource++;
    if (!isString(err)) lack.add('evalError');
    else if (err !== '') out.evalErrors++;
    if (!isBoolean(done)) lack.add('evaluated');
    else if (!done) out.notEvaluated++;
  }
  for (const item of lack) missing.add(item, target);
  return out;
}

function judgeTime(
  check: 'V3cache' | 'V3sheet',
  target: 'cache' | 'sheet',
  limit: number,
  idx: Index,
): Judgment {
  const missing = new Missing();
  const r = summarizeRuns(idx, target, target, missing);
  if (r.times.length < MIN_RUNS) missing.add('totalMs', target);
  const evidence: Judgment['evidence'] = { runs: r.times.length };
  evidence[target === 'cache' ? 'sheetTouchedRuns' : 'cacheHitRuns'] = r.wrongSource;
  evidence.evalErrorRuns = r.evalErrors;
  evidence.notEvaluatedRuns = r.notEvaluated;
  const bad = missing.names.length > 0 || r.wrongSource + r.evalErrors + r.notEvaluated > 0;
  if (bad) {
    // 押し直す項目: キャッシュは 3c（置く）と 4a、シートは 4a
    if (target === 'cache') missing.redo.add('3c');
    missing.redo.add('4a');
    return make(check, 'unsettled', evidence, missing);
  }
  const maxMs = Math.max(...r.times);
  evidence.maxMs = maxMs;
  return make(check, maxMs > limit ? 'slow' : 'fast', evidence);
}

function judgeLarge(idx: Index): Judgment {
  const evidence: Judgment['evidence'] = {};
  const missing = new Missing();
  for (const [target, from] of [
    ['cacheLarge', 'cache'],
    ['sheetLarge', 'sheet'],
  ] as const) {
    const r = summarizeRuns(idx, target, from, missing);
    if (r.times.length === 0) missing.add('totalMs', target);
    else evidence[`maxMs.${target}`] = Math.max(...r.times);
    evidence[`runs.${target}`] = r.times.length;
    evidence[`sheetTouchedRuns.${target}`] =
      from === 'cache' ? r.wrongSource : r.times.length - r.wrongSource;
    evidence[`evalErrorRuns.${target}`] = r.evalErrors;
    evidence[`notEvaluatedRuns.${target}`] = r.notEvaluated;
  }
  if (missing.names.length > 0) {
    missing.redo.add('3c');
    missing.redo.add('4b');
    return make('V3b', 'unsettled', evidence, missing);
  }
  return make('V3b', 'recorded', evidence);
}

/** V1、V1b、V1c、V2、V2b、V3cache、V3sheet、V3b の順に、互いに独立に判定する。 */
export function judge(facts: Fact[]): Judgment[] {
  const idx = index(facts);
  return [
    judgeSave('V1', ['A', 'C'], idx),
    judgeSave('V1b', ['B', 'D'], idx),
    judgeWide(idx),
    judgeCache(idx, false),
    judgeCache(idx, true),
    judgeTime('V3cache', 'cache', CACHE_MAX_MS, idx),
    judgeTime('V3sheet', 'sheet', SHEET_MAX_MS, idx),
    judgeLarge(idx),
  ];
}
