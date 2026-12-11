// ログの事実から DESIGN.md §5 の判定を計算する純粋関数。1回目の依頼では形だけ。

export type FactItem =
  | 'rows' // target: 列 A〜D。書いた行数
  | 'writeError' // target: 列。例外の種類。なければ ''
  | 'matchedCells' // target: 列。一致したセルの数
  | 'fileRestored' // target: 列、name: ファイル名。元の本文に戻ったか（boolean）
  | 'cachePutError' // target: bundle | threeByte | emoji。例外の種類。なければ ''
  | 'cacheRestored' // target: bundle | threeByte | emoji。読み直して元に戻ったか（boolean）
  | 'totalMs' // target: cache | sheet | cacheLarge | sheetLarge、run: 回の番号。読む＋評価する合計
  | 'cacheComplete'; // target と run は totalMs と同じ。読む前にキャッシュに見出しと Code の断片がすべてあったか（boolean）

export type Fact = {
  item: FactItem;
  target: string;
  name?: string;
  run?: number;
  value: number | boolean | string;
};

export type JudgeCheck = 'V1' | 'V1b' | 'V2' | 'V3cache' | 'V3sheet' | 'V3b';
export type Verdict =
  | 'match'
  | 'mismatch'
  | 'cannot-write'
  | 'cache-ok'
  | 'cache-expiry-error'
  | 'cache-value-fail'
  | 'cache-bundle-put-fail'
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
  /** unsettled のとき、足りない事実の名前（`<item>:<target>`） */
  missing: string[];
  /** 設計への影響の文（DESIGN.md §5） */
  impact: string;
};

const FILE_NAMES = ['Code', 'admin', 'index'];
const CACHE_TARGETS = ['bundle', 'threeByte', 'emoji'] as const;
const CACHE_MAX_MS = 250;
const SHEET_MAX_MS = 2000;
const MIN_RUNS = 5;

const IMPACT: Record<string, string> = {
  'V1.cannot-write':
    '例外の種類と、そのときのセルの字数を記録する。断片の字数を下げて、もう一度検証する',
  'V1.mismatch':
    '一致しない行の字数と型から原因を分け、断片の字数（45,000 字）か接頭辞を直す。テンプレートの前に §3 を直し、もう一度検証する',
  'V1.match': 'loader.md §3 のまま',
  'V1b.cannot-write':
    '書式なしテキストが要る。T4-1 と T4-7 の書く処理で、書く前に書式を設定することを、レビューで必ず確認する（§3.3 のまま）',
  'V1b.mismatch': '同上',
  'V1b.match': '`|` だけでも文字のまま残る。書式は念のための重ねとして §3.3 のまま',
  'V2.cache-expiry-error': '期限を下げる（§3.6 を直す）',
  'V2.cache-value-fail':
    '1つの値の字数（30,000 字）を下げる。ローダーの定数なので、テンプレートの前に §3.6 を直す',
  'V2.cache-bundle-put-fail':
    '例外の種類を記録し、§3.6 の置き方（一度に置く量）を、テンプレートの前に直す',
  'V2.cache-put-unreadable':
    '欠けた項目はシートから読むので動きは正しい。キャッシュが効かない分、V3 のシートから読む時間で判断する',
  'V2.cache-ok': '§3.6 のまま',
  'V3cache.unsettled':
    'V2 の判定と合わせて、メインのセッションが原因を調べる。キャッシュが効かないなら、V3 のシートから読む時間で判断する',
  'V3cache.slow':
    'お客さんの1回目の通信が3秒を超え得る。T5-1 で前回のメニューを先に出す処理を必須にする。あわせて、ビルドで Code を縮める（minify）かをメインのセッションが決める',
  'V3cache.fast': '§3.6 のまま',
  'V3sheet.unsettled': '足りない回を測り直す',
  'V3sheet.slow':
    'キャッシュが切れた後の最初のお客さんが待つ。期限の前にキャッシュを置き直す処理をローダーに入れるかを、テンプレートの前に決める',
  'V3sheet.fast': '§3.6 のまま',
  'V3b.recorded': '判定しない。見込みを超えて大きくなったときの目安にする',
};

type Index = {
  scalar: (item: FactItem, target: string, name?: string) => Fact['value'] | undefined;
  runs: (item: FactItem, target: string) => Map<number, Fact['value']>;
};

/** 同じ事実（item、target、name、run が同じ）は、後のものを使う。 */
function index(facts: Fact[]): Index {
  const map = new Map<string, Fact['value']>();
  for (const f of facts) map.set(`${f.item}|${f.target}|${f.name ?? ''}|${f.run ?? ''}`, f.value);
  return {
    scalar: (item, target, name) => map.get(`${item}|${target}|${name ?? ''}|`),
    runs: (item, target) => {
      const out = new Map<number, Fact['value']>();
      const prefix = `${item}|${target}||`;
      for (const [k, v] of map) {
        if (k.startsWith(prefix) && k.length > prefix.length)
          out.set(Number(k.slice(prefix.length)), v);
      }
      return out;
    },
  };
}

function make(
  check: JudgeCheck,
  verdict: Verdict,
  evidence: Judgment['evidence'] = {},
  missing: string[] = [],
): Judgment {
  return { check, verdict, evidence, missing, impact: IMPACT[`${check}.${verdict}`] ?? '' };
}

/** V1 と V1b: 書けない、一致しない、未確定、一致する の順。 */
function judgeSave(check: 'V1' | 'V1b', columns: string[], idx: Index): Judgment {
  const evidence: Judgment['evidence'] = {};
  const missing: string[] = [];
  let writeFailed = false;
  let mismatched = false;
  for (const col of columns) {
    const rows = idx.scalar('rows', col);
    const matched = idx.scalar('matchedCells', col);
    const error = idx.scalar('writeError', col);
    if (typeof rows !== 'number') missing.push(`rows:${col}`);
    if (typeof matched !== 'number') missing.push(`matchedCells:${col}`);
    if (typeof error !== 'string') missing.push(`writeError:${col}`);
    if (typeof rows === 'number') evidence[`rows.${col}`] = rows;
    if (typeof error === 'string' && error !== '') {
      writeFailed = true;
      evidence[`writeError.${col}`] = error;
    }
    if (typeof rows === 'number' && typeof matched === 'number') {
      evidence[`mismatchedCells.${col}`] = rows - matched;
      if (matched !== rows) mismatched = true;
    }
    for (const name of FILE_NAMES) {
      const restored = idx.scalar('fileRestored', col, name);
      if (typeof restored !== 'boolean') missing.push(`fileRestored:${col}:${name}`);
      else if (!restored) {
        mismatched = true;
        evidence[`fileNotRestored.${col}.${name}`] = true;
      }
    }
  }
  if (writeFailed) return make(check, 'cannot-write', evidence);
  if (mismatched) return make(check, 'mismatch', evidence);
  if (missing.length > 0) return make(check, 'unsettled', evidence, missing);
  return make(check, 'match', evidence);
}

function judgeCache(idx: Index): Judgment {
  const missing: string[] = [];
  const failed: Record<string, boolean> = {};
  const putError: Record<string, boolean> = {};
  for (const t of CACHE_TARGETS) {
    const error = idx.scalar('cachePutError', t);
    const restored = idx.scalar('cacheRestored', t);
    if (typeof error !== 'string') missing.push(`cachePutError:${t}`);
    if (typeof restored !== 'boolean') missing.push(`cacheRestored:${t}`);
    putError[t] = typeof error === 'string' && error !== '';
    failed[t] = restored === false;
  }
  if (missing.length > 0) return make('V2', 'unsettled', {}, missing);
  const evidence: Judgment['evidence'] = {};
  for (const t of CACHE_TARGETS) {
    evidence[`putError.${t}`] = putError[t]!;
    evidence[`restored.${t}`] = !failed[t];
  }
  if (CACHE_TARGETS.every((t) => putError[t])) return make('V2', 'cache-expiry-error', evidence);
  if (putError.threeByte || putError.emoji || failed.threeByte || failed.emoji) {
    return make('V2', 'cache-value-fail', evidence);
  }
  if (putError.bundle) return make('V2', 'cache-bundle-put-fail', evidence);
  if (failed.bundle) return make('V2', 'cache-put-unreadable', evidence);
  return make('V2', 'cache-ok', evidence);
}

function maxOf(runs: Map<number, Fact['value']>): number {
  return Math.max(...[...runs.values()].map(Number));
}

function judgeTime(
  check: 'V3cache' | 'V3sheet',
  target: 'cache' | 'sheet',
  limit: number,
  idx: Index,
): Judgment {
  const times = idx.runs('totalMs', target);
  const evidence: Judgment['evidence'] = { runs: times.size };
  const missing: string[] = [];
  if (times.size < MIN_RUNS) missing.push(`totalMs:${target}`);
  if (target === 'cache') {
    const complete = idx.runs('cacheComplete', target);
    const allComplete = [...times.keys()].every((run) => complete.get(run) === true);
    if (!allComplete) missing.push(`cacheComplete:${target}`);
  }
  if (times.size > 0) evidence.maxMs = maxOf(times);
  if (missing.length > 0) return make(check, 'unsettled', evidence, missing);
  return make(check, (evidence.maxMs as number) > limit ? 'slow' : 'fast', evidence);
}

function judgeLarge(idx: Index): Judgment {
  const evidence: Judgment['evidence'] = {};
  const missing: string[] = [];
  for (const target of ['cacheLarge', 'sheetLarge']) {
    const times = idx.runs('totalMs', target);
    if (times.size === 0) missing.push(`totalMs:${target}`);
    else {
      evidence[`maxMs.${target}`] = maxOf(times);
      evidence[`runs.${target}`] = times.size;
    }
  }
  if (missing.length > 0) return make('V3b', 'unsettled', evidence, missing);
  return make('V3b', 'recorded', evidence);
}

/** V1、V1b、V2、V3cache、V3sheet、V3b の順に、互いに独立に判定する。 */
export function judge(facts: Fact[]): Judgment[] {
  const idx = index(facts);
  return [
    judgeSave('V1', ['A', 'C'], idx),
    judgeSave('V1b', ['B', 'D'], idx),
    judgeCache(idx),
    judgeTime('V3cache', 'cache', CACHE_MAX_MS, idx),
    judgeTime('V3sheet', 'sheet', SHEET_MAX_MS, idx),
    judgeLarge(idx),
  ];
}
