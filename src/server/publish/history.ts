// `_公開の履歴` の1行の作り方（docs/to-be/design.md §2.13）。
import { splitIntoCells } from '../sheets/schema';
import type { PublishHistoryEntry } from '../../shared/types';

/** 公開日時、形式のバージョン、メニューのバージョン、内容（セルに入る字数ごとに分けて右へ）の順に並べた1行。 */
export function historyRow(entry: PublishHistoryEntry): string[] {
  return [
    entry.publishedAt,
    String(entry.schemaVersion),
    entry.catalogVersion,
    ...splitIntoCells(entry.content),
  ];
}
