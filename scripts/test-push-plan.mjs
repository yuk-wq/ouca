// push:test の補助の純粋関数（docs/to-be/spec/loader.md §2）。

/** --pad-loader-kb=<1以上の整数> があればその数、なければ null。形が違えば理由を含む例外。 */
export function parsePadLoaderKb(argv) {
  for (const arg of argv) {
    if (arg !== '--pad-loader-kb' && !arg.startsWith('--pad-loader-kb=')) continue;
    const value = arg.slice('--pad-loader-kb='.length);
    if (!arg.startsWith('--pad-loader-kb=') || !/^[1-9]\d*$/.test(value)) {
      throw new Error(
        `--pad-loader-kb は 1 以上の整数で指定してください（例 --pad-loader-kb=3000）: ${arg}`,
      );
    }
    return Number(value);
  }
  return null;
}

/** js の末尾に、全体でちょうど kb * 1024 字（ASCII）の JavaScript のコメントを足す。元のコードは変えない。 */
export function padLoaderJs(js, kb) {
  const total = kb * 1024;
  // 改行 + /* + 本文 + */ で total 字
  return `${js}\n/*${'x'.repeat(total - 5)}*/`;
}

/** バイト数 ÷ 1024 を小数1桁にした loaderKb=<数> の1行（V4 の判定の入力）。 */
export function formatLoaderKbLine(bytes) {
  if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes < 0) {
    throw new Error(`バイト数は 0 以上の整数で指定してください: ${String(bytes)}`);
  }
  return `loaderKb=${(bytes / 1024).toFixed(1)}`;
}

/** push:test が clasp -P に渡す一時の設定。rootDir は送る先のフォルダ（既定は dist/gas）。 */
export function makeTestClaspConfig(scriptId, rootDir = 'dist/gas') {
  return { scriptId, rootDir };
}

/** --with-bundle があれば true */
export function parseWithBundle(argv) {
  return argv.includes('--with-bundle');
}

/** --with-bundle と --pad-loader-kb は同時に使えない */
export function checkPushTestOptions({ padKb, withBundle }) {
  if (withBundle && padKb !== null) {
    throw new Error(
      '--with-bundle と --pad-loader-kb は同時に使えません。どちらか一方にしてください',
    );
  }
}
