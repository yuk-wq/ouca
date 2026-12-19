// 公開したメニューのキャッシュ（docs/to-be/spec/loader.md §3.6 の作りにならう）。読む側（getCatalog。T4-3）は assembleCatalog を使う。
type CacheLike = Pick<GoogleAppsScript.Cache.Cache, 'get' | 'getAll' | 'put' | 'putAll' | 'remove'>;

export const CATALOG_CACHE = {
  headKey: 'OUCA_M_CATALOG_HEAD',
  partKey: (index: number): string => `OUCA_M_CATALOG_${index}`,
  /** 1つの値の字数（UTF-16 の単位） */
  partChars: 30000,
  seconds: 21600,
} as const;

/** 見出しの JSON。つないだ字数、断片の数、メニューのバージョン。 */
export type CatalogCacheHead = { length: number; count: number; catalogVersion: string };

/** 30,000 字ずつの断片に分ける（サロゲートペアの途中で切らない）。空の文字は断片 1 つ。 */
export function splitForCache(json: string): string[] {
  const parts: string[] = [];
  let start = 0;
  do {
    let end = Math.min(start + CATALOG_CACHE.partChars, json.length);
    const last = json.charCodeAt(end - 1);
    if (end < json.length && last >= 0xd800 && last <= 0xdbff) end -= 1;
    parts.push(json.slice(start, end));
    start = end;
  } while (start < json.length);
  return parts;
}

/** 見出しの文字を読む。形が違えば null（キャッシュの値は、外から壊れて届き得る）。 */
function parseHead(head: string | null): CatalogCacheHead | null {
  if (head === null) return null;
  try {
    const v: unknown = JSON.parse(head);
    if (typeof v !== 'object' || v === null) return null;
    const { length, count, catalogVersion } = v as Record<string, unknown>;
    if (!Number.isInteger(length) || !Number.isInteger(count) || typeof catalogVersion !== 'string')
      return null;
    return { length: length as number, count: count as number, catalogVersion };
  } catch {
    return null;
  }
}

/** 見出しと断片から JSON を組み立て直す。見出しがない、断片が欠けている、つないだ字数が見出しと違うときは null。 */
export function assembleCatalog(
  head: string | null,
  parts: readonly (string | null)[],
): string | null {
  const h = parseHead(head);
  if (!h || parts.length !== h.count) return null;
  if (parts.some((p) => typeof p !== 'string')) return null;
  const json = (parts as string[]).join('');
  return json.length === h.length ? json : null;
}

/** 古い見出しを消し、断片を置き、最後に新しい見出しを置く。 */
export function putCatalogCache(cache: CacheLike, json: string, catalogVersion: string): void {
  const parts = splitForCache(json);
  const head: CatalogCacheHead = { length: json.length, count: parts.length, catalogVersion };
  cache.remove(CATALOG_CACHE.headKey);
  cache.putAll(
    Object.fromEntries(parts.map((p, i) => [CATALOG_CACHE.partKey(i), p])),
    CATALOG_CACHE.seconds,
  );
  cache.put(CATALOG_CACHE.headKey, JSON.stringify(head), CATALOG_CACHE.seconds);
}

/** キャッシュから JSON を読み、組み立て直す。欠けていれば null。 */
export function readCatalogCache(cache: CacheLike): string | null {
  const head = cache.get(CATALOG_CACHE.headKey);
  const parsed = parseHead(head);
  if (!parsed || parsed.count < 1) return null;
  const keys = Array.from({ length: parsed.count }, (_, i) => CATALOG_CACHE.partKey(i));
  const found = cache.getAll(keys);
  return assembleCatalog(
    head,
    keys.map((k) => found[k] ?? null),
  );
}
