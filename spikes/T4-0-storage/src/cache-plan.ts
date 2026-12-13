// キャッシュに置く項目と鍵（docs/to-be/spec/loader.md §3.6）。項目はローダーの fileCacheEntries で作る。
import {
  fileCacheEntries,
  headerCacheKey,
  type Slot,
  type SlotHeader,
} from '../../../src/loader/codec';

type NamedFile = { name: string; source: string };

/** 本文が分かっている保存場所のキャッシュの鍵（見出しと、各ファイルの断片の数と断片）。 */
export function collectCacheKeys(slot: Slot, id: string, files: NamedFile[]): string[] {
  return [
    headerCacheKey(slot, id),
    ...files.flatMap((f) => Object.keys(fileCacheEntries(slot, id, f.name, f.source))),
  ];
}

/** ローダーと同じ置き方（見出しを1回、ファイルごとに1回の putAll）の項目。 */
export function bundleCacheBatches(
  slot: Slot,
  header: SlotHeader,
  files: NamedFile[],
): Record<string, string>[] {
  return [
    { [headerCacheKey(slot, header.id)]: JSON.stringify(header) },
    ...files.map((f) => fileCacheEntries(slot, header.id, f.name, f.source)),
  ];
}
