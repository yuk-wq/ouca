// A6〜A8、A10、B1 の判定（DESIGN.md §3）。GAS を呼ばない純粋関数。
import { PUBLISH_HISTORY, ERROR_LOG } from '../../../src/server/sheets/schema';
import { OUCA_NOTE_PREFIX } from '../../../src/server/publish/notes';
import { tabProblems, type TabLook } from './judge-setup';
import { failures, judged, type Judgement } from './judgement';

export type NoteAt = { tab: string; row: number; column: number; note: string };
type CellAt = Omit<NoteAt, 'note'>;

const sameCell = (a: CellAt, b: CellAt): boolean =>
  a.tab === b.tab && a.row === b.row && a.column === b.column;

export type A6Input = {
  /** 1回目の後の `_公開データ` の A1〜D1 */
  dataCells: string[];
  firstPublished: boolean;
  historyBefore: number;
  historyAfterFirst: number;
  dataBeforeSecond: string;
  dataAfterSecond: string;
  historyAfterSecond: number;
  secondNotes: NoteAt[];
  errorCell: CellAt;
  ownNote: NoteAt;
  thirdPublished: boolean;
  thirdNotes: NoteAt[];
};

export function judgeA6(i: A6Input): Judgement {
  const ouca = i.secondNotes.filter((n) => n.note.startsWith(OUCA_NOTE_PREFIX));
  const others = (notes: NoteAt[]) => notes.filter((n) => !n.note.startsWith(OUCA_NOTE_PREFIX));
  const onlyOwn = (notes: NoteAt[]) =>
    notes.length === 1 && sameCell(notes[0]!, i.ownNote) && notes[0]!.note === i.ownNote.note;
  return judged(
    failures([
      ['1回目が公開されない', i.firstPublished],
      ['A1〜D1 に空がある', i.dataCells.length === 4 && i.dataCells.every((c) => c !== '')],
      [
        '履歴の行が入らない',
        i.historyAfterFirst === Math.min(i.historyBefore + 1, PUBLISH_HISTORY.keep),
      ],
      ['2回目で公開データが変わる', i.dataBeforeSecond === i.dataAfterSecond],
      ['2回目で履歴が増える', i.historyAfterSecond === i.historyAfterFirst],
      ['誤りのメモが焙煎度の欄だけでない', ouca.length === 1 && sameCell(ouca[0]!, i.errorCell)],
      ['2回目で自分のメモが変わる', onlyOwn(others(i.secondNotes))],
      ['3回目が公開されない', i.thirdPublished],
      ['3回目の後のメモが自分のメモだけでない', onlyOwn(i.thirdNotes)],
    ]),
    `誤りのメモ ${ouca.length} 個`,
  );
}

export type SplitObservation = {
  /** `_公開データ` の A 列の、空でないセル */
  cells: unknown[];
  formulas: string[];
  /** `_公開の履歴` の最後の行の、内容の列の空でないセル */
  historyCells: unknown[];
  historyFormulas: string[];
  /** B1 */
  version: string;
  /** 豆の ID から、書いた説明 */
  descriptions: Record<string, string>;
  /** 足したアイコンの名前から画像 */
  icons: Record<string, string>;
};

function splitProblems(o: SplitObservation): string[] {
  const text = o.cells.join('');
  let menu: {
    version?: unknown;
    products?: { id: string; description: string }[];
    addedIcons?: Record<string, string>;
  } | null = null;
  try {
    menu = JSON.parse(text);
  } catch {
    menu = null;
  }
  const description = (id: string) => menu?.products?.find((p) => p.id === id)?.description;
  return failures([
    ['セルが分かれていない', o.cells.length >= 2],
    ['文字でないセルがある', o.cells.every((c) => typeof c === 'string')],
    ['数式のセルがある', [...o.formulas, ...o.historyFormulas].every((f) => f === '')],
    ['履歴の内容が違う', o.historyCells.join('') === text],
    ['JSON として読めない', menu !== null],
    ['バージョンが違う', menu?.version === o.version],
    ['説明が違う', Object.entries(o.descriptions).every(([id, d]) => description(id) === d)],
    [
      '足したアイコンが違う',
      Object.entries(o.icons).every(([name, image]) => menu?.addedIcons?.[name] === image),
    ],
  ]);
}

export type A7Input = {
  /** 説明を長くした公開 */
  first: SplitObservation;
  /** 足したアイコンを付けた公開 */
  second: SplitObservation;
  cache: {
    firstOk: boolean;
    secondOk: boolean;
    /** 1回目の後にキャッシュに置かれた断片の数 */
    parts: number | null;
    same: boolean;
    icons: number;
    expectedIcons: number;
  };
};

const splitRecord = (o: SplitObservation): string =>
  `${o.cells.length}セル（${o.cells
    .slice(1)
    .map((c) => `先頭 ${String(c)[0]}`)
    .join('、')}）`;

export function judgeA7({ first, second, cache }: A7Input): Judgement {
  return judged(
    [
      ...splitProblems(first).map((p) => `説明の公開の${p}`),
      ...splitProblems(second).map((p) => `アイコンの公開の${p}`),
      ...failures([
        ['getCatalog が失敗', cache.firstOk && cache.secondOk],
        ['キャッシュが分けて置かれない', cache.parts !== null && cache.parts >= 2],
        ['2回の内容が違う', cache.same],
        ['応答の足したアイコンが足りない', cache.icons === cache.expectedIcons],
      ]),
    ],
    `説明 ${splitRecord(first)}、アイコン ${splitRecord(second)}、キャッシュの断片 ${cache.parts}`,
  );
}

type RowNote = { key: string; note: string };
type Trimmed = {
  /** 公開の後のデータの行 */
  rows: RowNote[];
  /** 残る行にメモを付けた行の目印と、メモ */
  keptKey: string;
  keptNote: string;
  /** 消える行に付けたメモ */
  goneNote: string;
};

export type A8Input = {
  tabs: TabLook[];
  log: Trimmed;
  history: Trimmed;
  second: { published: boolean; logRows: number; historyRows: number };
  maxRows: { logBefore: number; logAfter: number; historyBefore: number; historyAfter: number };
};

function trimmedProblems(name: string, t: Trimmed, keep: number): string[] {
  const withKept = t.rows.filter((r) => r.note === t.keptNote);
  return failures([
    [`${name} が ${t.rows.length} 行`, t.rows.length === keep],
    [`${name} の消えた行のメモが残る`, t.rows.every((r) => r.note !== t.goneNote)],
    [
      `${name} の残る行のメモがその行にない`,
      withKept.length === 1 && withKept[0]!.key === t.keptKey,
    ],
  ]);
}

export function judgeA8(i: A8Input): Judgement {
  return judged(
    [
      ...i.tabs.flatMap(tabProblems),
      ...trimmedProblems('_記録', i.log, ERROR_LOG.keep),
      ...trimmedProblems('履歴', i.history, PUBLISH_HISTORY.keep),
      ...failures([
        ['2回目が公開できない', i.second.published],
        ['2回目の後の _記録 の行の数', i.second.logRows === ERROR_LOG.keep],
        ['2回目の後の履歴の行の数', i.second.historyRows === PUBLISH_HISTORY.keep],
      ]),
    ],
    `getMaxRows _記録 ${i.maxRows.logBefore}→${i.maxRows.logAfter}、履歴 ${i.maxRows.historyBefore}→${i.maxRows.historyAfter}`,
  );
}

export type PublishAttempt = 'published' | 'CHANGED' | 'BUSY' | 'invalid';

const ATTEMPTS = 3;

export function judgeA10(attempts: PublishAttempt[]): Judgement {
  const count = (a: PublishAttempt) => attempts.filter((x) => x === a).length;
  return judged(
    failures([['3回とも公開できない', count('published') === ATTEMPTS]]),
    `公開 ${count('published')}/${attempts.length}、CHANGED ${count('CHANGED')}回、誤り ${count('invalid')}回、BUSY ${count('BUSY')}回`,
  );
}

export function judgeB1(i: {
  value: unknown;
  display: string;
  publishedPrice: number | null | undefined;
  adminPrice: number | null | undefined;
}): Judgement {
  return judged(
    failures([
      ['値が数の 1200 でない', i.value === 1200],
      ['表示が 1,200 でない', i.display === '1,200'],
      ['公開した価格が 1200 でない', i.publishedPrice === 1200],
      ['管理画面の価格が 1200 でない', i.adminPrice === 1200],
    ]),
    `値 ${typeof i.value} ${String(i.value)}、表示 ${i.display}、公開 ${String(i.publishedPrice)}、管理画面 ${String(i.adminPrice)}`,
  );
}
