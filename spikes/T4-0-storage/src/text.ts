// 検証用の本文を作る純粋関数（DESIGN.md §2、§3）。
import { CODE_CELL_CHARS } from '../../../src/loader/codec';

const ASCII =
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 _.,:;(){}[]<>-+=*&%#@!?~^|';
const THREE_BYTE = Array.from('日本語の文字列珈琲豆焙煎注文受付締切配送先備考');
const EMOJI = ['😀', '🎉', '🍵', '🚀', '🫘', '🌟'];

/** 断片の先頭に置く文字列（数式、数、日付、真偽の値に見えるもの） */
const BOUNDARY_HEADS = ['=', '+', '-', '0012', 'TRUE', '2026-01-01', '1e5'];
/** 境目にサロゲートペアが来る断片の番号（先頭の文字列の断片の次） */
const STRADDLE_INDEX = BOUNDARY_HEADS.length;

/** 字数を保ったまま、末尾が上位サロゲートで終わらないようにして length 字にする。 */
function fit(text: string, length: number): string {
  let out = text.slice(0, length);
  const last = out.charCodeAt(out.length - 1);
  if (out.length > 0 && last >= 0xd800 && last <= 0xdbff) out = out.slice(0, -1) + 'x';
  return out;
}

function makeRandom(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 決まった種から、UTF-16 の単位でちょうど length 字の文字列を作る。ASCII、日本語（3バイト）、絵文字（サロゲートペア）を混ぜる。ペアを割らない。同じ種と字数なら同じ。 */
export function makeText(seed: string, length: number): string {
  if (!Number.isInteger(length) || length < 0) throw new RangeError('length は0以上の整数');
  const random = makeRandom(seed);
  const pieces: string[] = [];
  let total = 0;
  while (total < length) {
    const r = random();
    const piece =
      r < 0.5
        ? ASCII[Math.floor(random() * ASCII.length)]!
        : r < 0.8
          ? THREE_BYTE[Math.floor(random() * THREE_BYTE.length)]!
          : EMOJI[Math.floor(random() * EMOJI.length)]!;
    pieces.push(piece);
    total += piece.length;
  }
  return fit(pieces.join(''), length);
}

/** 断片（CODE_CELL_CHARS 字）の先頭が数式や数や日付に見える文字列になる位置と、サロゲートペアが境目をまたぐ位置を含む本文。length が短すぎれば RangeError。 */
export function makeBoundaryText(seed: string, length: number): string {
  const size = CODE_CELL_CHARS;
  const min = (STRADDLE_INDEX + 2) * size;
  if (!Number.isInteger(length) || length < min) {
    throw new RangeError(`length は ${min} 以上の整数（断片 ${STRADDLE_INDEX + 2} 個分）`);
  }
  const parts: string[] = [];
  for (let k = 0; k < STRADDLE_INDEX; k++) {
    const head = BOUNDARY_HEADS[k]!;
    parts.push(head + makeText(`${seed}-${k}`, size - head.length));
  }
  // 断片 STRADDLE_INDEX は size - 1 字で終わり、続く絵文字の上位サロゲートが size 字目に来る
  parts.push(makeText(`${seed}-${STRADDLE_INDEX}`, size - 1));
  parts.push(
    '😀' +
      makeText(`${seed}-${STRADDLE_INDEX + 1}`, length - (STRADDLE_INDEX * size + size - 1) - 2),
  );
  return fit(parts.join(''), length);
}

/** すべて3バイトの字（UTF-8）の文字列。length は UTF-16 の単位。 */
export function makeThreeByteText(length: number): string {
  if (!Number.isInteger(length) || length < 0) throw new RangeError('length は0以上の整数');
  return '日'.repeat(length);
}

/** すべて絵文字（サロゲートペア）の文字列。length は UTF-16 の単位で偶数。奇数なら RangeError。 */
export function makeEmojiText(length: number): string {
  if (!Number.isInteger(length) || length < 0 || length % 2 !== 0) {
    throw new RangeError('length は0以上の偶数（絵文字は2単位）');
  }
  return '😀'.repeat(length / 2);
}

const DECL_MAX = 300;
const USE_STRICT = "'use strict';\n";
const declName = (i: number): string => `pad${i}`;
const declOverhead = (i: number): number => `function ${declName(i)}() { return ""; }\n`.length;

/**
 * 本物のモジュールと同じく、評価のたびに最上位の処理が動く本文にする（DESIGN.md §2）。
 * 先頭に 'use strict';、元の Code を (function () { … })(); で包んだものを並べ、端数を日本語と絵文字の文字列を返す小さな関数の宣言で埋め、最後に元の Code を置いて、ちょうど length 字にする。
 * 元の Code の最後は `return <名前>;`。length が最小（先頭 + 元の Code）より小さければ、理由を含む例外。
 */
export function padCodeSource(source: string, length: number, seed = 'code'): string {
  const min = USE_STRICT.length + source.length;
  if (!Number.isInteger(length) || length < min) {
    throw new RangeError(
      `指定の字数 ${length} が元の本文の字数 ${source.length} に先頭を足した ${min} より小さい`,
    );
  }
  if (!/(^|\n)return [A-Za-z_$][\w$]*;\s*$/.test(source)) {
    throw new Error('元の本文の最後が `return <名前>;` でない');
  }
  const wrapped = `(function () {\n${source}\n})();\n`;
  const copies = Math.floor((length - min) / wrapped.length);
  let remaining = length - min - copies * wrapped.length;
  const decls: string[] = [];
  if (remaining > 0 && remaining < declOverhead(0)) {
    decls.push(' '.repeat(remaining)); // 宣言1つに足りない 1〜29 字ほどは空白で埋める
    remaining = 0;
  }
  for (let i = 0; remaining > 0; i++) {
    const take = remaining >= DECL_MAX + 100 ? DECL_MAX : remaining;
    const payload = makeText(`${seed}-${i}`, take - declOverhead(i));
    decls.push(`function ${declName(i)}() { return "${payload}"; }\n`);
    remaining -= take;
  }
  return USE_STRICT + wrapped.repeat(copies) + decls.join('') + source;
}

const ALNUM = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

/** makeAsciiText が i 字目に使う字の集まり。先頭だけ英字に絞る（数や日付に読まれない）。 */
export function asciiPool(i: number): string {
  return i === 0 ? ALNUM.slice(0, 52) : ALNUM;
}

/** 英数字だけの、ちょうど length 字の文字列（1c の1行目と3行目）。先頭は英字（数に読まれない）。同じ字数なら同じ。 */
export function makeAsciiText(length: number): string {
  if (!Number.isInteger(length) || length < 0) throw new RangeError('length は0以上の整数');
  const random = makeRandom('wide-ascii');
  let out = '';
  for (let i = 0; i < length; i++) {
    const pool = asciiPool(i);
    out += pool[Math.floor(random() * pool.length)]!;
  }
  return out;
}

/** 日本語と絵文字を含む、UTF-16 の単位でちょうど length 字の文字列（1c の2行目）。ペアを割らない。同じ字数なら同じ。 */
export function makeMixedText(length: number): string {
  return makeText('wide-mixed', length);
}
