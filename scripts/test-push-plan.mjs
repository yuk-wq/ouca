// push:test の補助の純粋関数（docs/to-be/spec/loader.md §2）。

/** --pad-index-kb=<1以上の整数> があればその数、なければ null。形が違えば理由を含む例外。 */
export function parsePadIndexKb(argv) {
  for (const arg of argv) {
    if (arg !== '--pad-index-kb' && !arg.startsWith('--pad-index-kb=')) continue;
    const value = arg.slice('--pad-index-kb='.length);
    if (!arg.startsWith('--pad-index-kb=') || !/^[1-9]\d*$/.test(value)) {
      throw new Error(
        `--pad-index-kb は 1 以上の整数で指定してください（例 --pad-index-kb=1000）: ${arg}`,
      );
    }
    return Number(value);
  }
  return null;
}

/** html の末尾に、全体でちょうど kb * 1024 字（ASCII）の HTML のコメントを足す。 */
export function padHtml(html, kb) {
  const total = kb * 1024;
  return `${html}<!--${'x'.repeat(total - 7)}-->`;
}

/** push:test が clasp -P に渡す一時の設定。 */
export function makeTestClaspConfig(scriptId) {
  return { scriptId, rootDir: 'dist/gas' };
}
