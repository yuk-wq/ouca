// push:test の補助の純粋関数（docs/to-be/spec/loader.md §2）。1回目の依頼では形だけ。

/** --pad-index-kb=<1以上の整数> があればその数、なければ null。形が違えば理由を含む例外。 */
export function parsePadIndexKb(argv) {
  void argv;
  throw new Error('未実装');
}

/** html の末尾に、全体でちょうど kb * 1024 字（ASCII）の HTML のコメントを足す。 */
export function padHtml(html, kb) {
  void html;
  void kb;
  throw new Error('未実装');
}

/** push:test が clasp -P に渡す一時の設定。 */
export function makeTestClaspConfig(scriptId) {
  void scriptId;
  throw new Error('未実装');
}
