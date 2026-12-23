// UUID の作成（T5-2、#34。app-screens.md §5）。乱数を使うので純粋関数ではない。
// crypto.randomUUID は http の URL（手元の開発サーバーをスマホで開くとき）で使えないので、使わない。

/** version 4 の UUID を作る。 */
export function createUuid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
