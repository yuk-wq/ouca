// ログの行から DESIGN.md §3 の判定（待った、待たなかった、未確定）を計算する純粋関数と、ログの行の形。
// L1 は持つ側がメニューで取りに行く側もメニュー、L2 は持つ側がメニューで取りに行く側が Web アプリ、L3 は持つ側が Web アプリで取りに行く側がメニュー。

/** ログの1行。at は、その呼び出しを始めた時刻（ミリ秒）。acquired は持つ側が取った、released は外した、try は取りに行く側が tryLock を呼んだ、holdFailed は持つ側が取れなかった（判定に使わない）。result と ms は try のときだけ。 */
export type LockLogRow = {
  at: number;
  /** どこから動かしたか */
  from: 'menu' | 'web';
  action: 'acquired' | 'released' | 'try' | 'holdFailed';
  /** try のときだけ。tryLock の結果 */
  result: boolean | null;
  /** try のときだけ。呼んでから返るまでのミリ秒 */
  ms: number | null;
};

export type LockPair = 'L1' | 'L2' | 'L3';
export type LockVerdict = 'waited' | 'not-waited' | 'undetermined';

/** 持つ側と取りに行く側の組（DESIGN.md §2）。 */
const PAIRS: Record<LockPair, readonly ['menu' | 'web', 'menu' | 'web']> = {
  L1: ['menu', 'menu'],
  L2: ['menu', 'web'],
  L3: ['web', 'menu'],
};
/** 待ったとみなす最短のミリ秒（取りに行く側の待つ時間 10,000 より少し短く）。 */
const WAITED_MS = 9000;

/** L1〜L3 ごとの判定。持つ側の「取った」と「外す」の間に始めた行だけを見る。 */
export function judgeLockPairs(rows: readonly LockLogRow[]): Record<LockPair, LockVerdict> {
  const out = {} as Record<LockPair, LockVerdict>;
  for (const pair of Object.keys(PAIRS) as LockPair[]) {
    const [holder, tryer] = PAIRS[pair];
    let verdict: LockVerdict = 'undetermined';
    for (const acquired of rows.filter((r) => r.from === holder && r.action === 'acquired')) {
      const released = rows.find(
        (r) => r.from === holder && r.action === 'released' && r.at >= acquired.at,
      );
      if (!released) continue;
      for (const t of rows) {
        if (t.from !== tryer || t.action !== 'try') continue;
        if (t.at <= acquired.at || t.at >= released.at) continue;
        // 持つ側が持っている間に取れたときだけ「待たなかった」。外した後に取れた行は未確定のまま
        if (t.result === true) {
          if (t.at + (t.ms ?? 0) < released.at) verdict = 'not-waited';
        } else if (verdict !== 'not-waited' && t.result === false && (t.ms ?? 0) >= WAITED_MS) {
          verdict = 'waited';
        }
      }
    }
    out[pair] = verdict;
  }
  return out;
}

export const LOG_HEADER = ['時刻', '時刻の文字', 'どこから', '処理', '結果', 'ミリ秒'];

const GOT = 'got';
const TIMEOUT = 'timeout';

/** シートに書く1行。結果は、真偽の値にならない文字（got、timeout）で書く。 */
export function logRowOf(row: LockLogRow): (string | number)[] {
  const jst = new Date(row.at + 9 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
  const result = row.result === null ? '' : row.result ? GOT : TIMEOUT;
  return [row.at, jst, row.from, row.action, result, row.ms ?? ''];
}

/** シートから読んだ行を LockLogRow にする。見出しと、形の違う行は読み飛ばす。 */
export function parseLogRows(values: readonly (readonly unknown[])[]): LockLogRow[] {
  const out: LockLogRow[] = [];
  for (const [at, , from, action, result, ms] of values) {
    if (typeof at !== 'number' || (from !== 'menu' && from !== 'web')) continue;
    if (action === 'acquired' || action === 'released' || action === 'holdFailed') {
      out.push({ at, from, action, result: null, ms: null });
    } else if (action === 'try') {
      if ((result !== GOT && result !== TIMEOUT) || typeof ms !== 'number') continue;
      out.push({ at, from, action, result: result === GOT, ms });
    }
  }
  return out;
}
