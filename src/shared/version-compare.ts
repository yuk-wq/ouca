// システムのバージョンの比べ方。ローダーも使うので、ビルド時に値を埋め込む version.ts とは別のファイルに置く。
const VERSION_PATTERN = /^\d+(\.\d+)*$/;
/** BigInt の直書き（0n）のあるファイルは GAS が保存できないので、関数で作る（docs/to-be/spec/loader.md §2） */
const ZERO = BigInt(0);

/** システムのバージョンを比べる（docs/to-be/spec/loader.md §14.4）。a が新しければ正、同じなら 0、古ければ負。形に合わないものは、合うものより古い。 */
export function compareSystemVersions(a: string, b: string): number {
  const validA = VERSION_PATTERN.test(a);
  const validB = VERSION_PATTERN.test(b);
  if (!validA || !validB) return validA === validB ? 0 : validA ? 1 : -1;
  const pa = a.split('.').map(BigInt);
  const pb = b.split('.').map(BigInt);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? ZERO;
    const y = pb[i] ?? ZERO;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}
