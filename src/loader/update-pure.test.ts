// システムを更新と前のバージョンに戻すの、GAS を呼ばない判断（docs/to-be/spec/loader.md §15.2〜§15.4、§15.7、§14.4）。
import { describe, expect, it } from 'vitest';
import { makeBundle } from '../../test/fakes/gas';
import { TABS } from '../server/sheets/schema';
import type { ActivePointer } from './codec';
import { SETUP_CHECK_TABS } from './setup-tabs';
import {
  UPDATE_STAGES,
  checkReleaseShape,
  decideRollback,
  decideWritePlan,
  findMissingTabs,
  formatUpdatedAt,
  isReadable,
  isSameVersion,
  stageLabel,
} from './update';

const parsed = (bundle: unknown): unknown => JSON.parse(JSON.stringify(bundle));

describe('シナリオ: 「更新する」を押すと、新しいシステムのバージョンに切り替わる', () => {
  const NAME = 'シナリオ: 「更新する」を押すと、新しいシステムのバージョンに切り替わる';

  it(`${NAME}（工程は、取得と確認、保存、切り替え、列と行の追加、公開のやり直しの順の5つ）`, () => {
    expect([...UPDATE_STAGES]).toEqual(['fetch', 'save', 'switch', 'align', 'republish']);
  });

  it(`${NAME}（どの工程にも、画面に出す名前があり、工程ごとに違う）`, () => {
    const labels = UPDATE_STAGES.map((stage) => stageLabel(stage));
    for (const label of labels) expect(label).not.toBe('');
    expect(new Set(labels).size).toBe(UPDATE_STAGES.length);
  });
});

describe('シナリオアウトライン: 形が合わないバンドルは何も変えずに止まる', () => {
  const NAME = 'シナリオアウトライン: 形が合わないバンドルは何も変えずに止まる';
  const good = makeBundle({ version: '1.3.0' });

  it(`${NAME}（形が合うバンドルは、そのまま返る）`, () => {
    expect(checkReleaseShape(parsed(good))).toEqual(good);
  });

  it(`${NAME}（schemaVersion がこのローダーが扱えるものと違う）`, () => {
    expect(checkReleaseShape(parsed({ ...good, schemaVersion: 2 }))).toBeNull();
    expect(checkReleaseShape(parsed({ ...good, schemaVersion: 0 }))).toBeNull();
  });

  it(`${NAME}（サーバーのモジュール（Code）がない）`, () => {
    const files = good.files.filter((f) => f.name !== 'Code');
    expect(checkReleaseShape(parsed({ ...good, files }))).toBeNull();
  });

  it(`${NAME}（画面の HTML（index）がない）`, () => {
    const files = good.files.filter((f) => f.name !== 'index');
    expect(checkReleaseShape(parsed({ ...good, files }))).toBeNull();
  });

  it(`${NAME}（JSON として読めない。読んだ値がオブジェクトでないとき）`, () => {
    for (const value of [null, undefined, 'text', 5, [], [good]]) {
      expect(checkReleaseShape(value)).toBeNull();
    }
  });

  it(`${NAME}（バージョンが空、app が違う、ファイルの形が違うバンドルも通らない）`, () => {
    expect(checkReleaseShape(parsed({ ...good, version: '' }))).toBeNull();
    expect(checkReleaseShape(parsed({ ...good, app: 'other' }))).toBeNull();
    expect(checkReleaseShape(parsed({ ...good, files: 'x' }))).toBeNull();
  });
});

describe('シナリオ: 判定に含むタブが欠けていれば、何も作らずに止める', () => {
  const NAME = 'シナリオ: 判定に含むタブが欠けていれば、何も作らずに止める';
  const all = [...SETUP_CHECK_TABS];

  it(`${NAME}（足りないタブがなければ、空）`, () => {
    expect(findMissingTabs(all)).toEqual([]);
    expect(findMissingTabs([...all, '_コード', '_公開の履歴', '定義にないタブ'])).toEqual([]);
  });

  it(`${NAME}（DB がなければ、足りないタブとして DB を返す）`, () => {
    expect(findMissingTabs(all.filter((n) => n !== 'DB'))).toEqual(['DB']);
  });

  it(`${NAME}（複数のときは、定義（TABS）の並びで返す。受け取った並びには従わない）`, () => {
    const order = TABS.map((t) => t.name as string);
    const missing = findMissingTabs(all.filter((n) => n !== '豆' && n !== 'DB' && n !== '文言'));
    expect(missing.sort((a, b) => order.indexOf(a) - order.indexOf(b))).toEqual(missing);
    expect(missing).toEqual(['豆', 'DB', '文言']);
    expect(findMissingTabs([...all.filter((n) => n !== '豆' && n !== 'DB')].reverse())).toEqual([
      '豆',
      'DB',
    ]);
  });

  it(`${NAME}（判定に含むタブが1つもなければ、判定に含むタブのすべてを返す。空のスプレッドシートとして作らない）`, () => {
    expect(findMissingTabs([])).toEqual(all);
    expect(findMissingTabs(['シート1', '_コード', '_記録'])).toEqual(all);
  });

  it(`${NAME}（判定に含まないタブ（_公開の履歴、_記録、_コード）がなくても、足りないとは言わない）`, () => {
    expect(findMissingTabs(all)).toEqual([]);
  });
});

describe('シナリオ: 今の保存場所のコードが読めないとき、同じバージョンかの比べ先を決めている', () => {
  const NAME = 'シナリオ: 今の保存場所のコードが読めないとき、同じバージョンかの比べ先を決めている';
  const pointer: ActivePointer = { slot: 'A', id: 'a1', prev: null };

  it(`${NAME}（読める: 見出しが読めて、その id が指定の id と同じ）`, () => {
    expect(isReadable(pointer, { id: 'a1', version: '1.2.0' })).toBe(true);
  });

  it(`${NAME}（読めない: 見出しが読めない、または id が違う）`, () => {
    expect(isReadable(pointer, null)).toBe(false);
    expect(isReadable(pointer, { id: 'other', version: '1.2.0' })).toBe(false);
  });

  it(`${NAME}（読めるとき、取ったバージョンが今と同じなら同じ。1.2 と 1.2.0 も同じ。違えば違う。古いときも違う）`, () => {
    expect(isSameVersion('1.3.0', '1.3.0')).toBe(true);
    expect(isSameVersion('1.2', '1.2.0')).toBe(true);
    expect(isSameVersion('1.3.0', '1.2.0')).toBe(false);
    expect(isSameVersion('1.2.9', '1.3.0')).toBe(false);
  });

  it(`${NAME}（読めないとき（今のバージョンが null）は、比べずに違うバージョンとして扱う）`, () => {
    expect(isSameVersion('1.3.0', null)).toBe(false);
    expect(isSameVersion('', null)).toBe(false);
  });
});

describe('シナリオ: 「更新する」を押すと、新しいシステムのバージョンに切り替わる（書く先と新しい指定）', () => {
  const NAME = 'シナリオ: 「更新する」を押すと、新しいシステムのバージョンに切り替わる';

  it(`${NAME}（読める: 使っていない保存場所に書き、戻す先は今の保存場所になる）`, () => {
    expect(decideWritePlan({ slot: 'A', id: 'a1', prev: null }, true)).toEqual({
      slot: 'B',
      prev: { slot: 'A', id: 'a1' },
    });
    expect(decideWritePlan({ slot: 'B', id: 'b1', prev: { slot: 'A', id: 'a1' } }, true)).toEqual({
      slot: 'A',
      prev: { slot: 'B', id: 'b1' },
    });
  });

  it(`${NAME}（読めない: 今の保存場所に書き、prev は変えない。読める前のバージョンを上書きしない）`, () => {
    expect(decideWritePlan({ slot: 'A', id: 'a1', prev: { slot: 'B', id: 'b1' } }, false)).toEqual({
      slot: 'A',
      prev: { slot: 'B', id: 'b1' },
    });
    expect(decideWritePlan({ slot: 'B', id: 'b1', prev: null }, false)).toEqual({
      slot: 'B',
      prev: null,
    });
  });
});

describe('シナリオ: 前のバージョンに戻す', () => {
  const NAME = 'シナリオ: 前のバージョンに戻す';
  const pointer: ActivePointer = { slot: 'B', id: 'b1', prev: { slot: 'A', id: 'a1' } };

  it(`${NAME}（prev の保存場所が読めて、id が prev.id と同じなら、指定は前の保存場所に戻り、prev は null になる）`, () => {
    expect(decideRollback(pointer, { id: 'a1', version: '1.2.0' })).toEqual({
      slot: 'A',
      id: 'a1',
      prev: null,
    });
  });
});

describe('シナリオ: 戻す先がないときは何もしない', () => {
  const NAME = 'シナリオ: 戻す先がないときは何もしない';

  it(`${NAME}（prev がないときは戻せない）`, () => {
    expect(
      decideRollback({ slot: 'A', id: 'a1', prev: null }, { id: 'a1', version: '1.2.0' }),
    ).toBeNull();
  });

  it(`${NAME}（prev の保存場所が読めない、または id が違う（保存の後、切り替えの前に止まった後）ときは戻せない）`, () => {
    const pointer: ActivePointer = { slot: 'B', id: 'b1', prev: { slot: 'A', id: 'a1' } };
    expect(decideRollback(pointer, null)).toBeNull();
    expect(decideRollback(pointer, { id: 'overwritten', version: '1.3.0' })).toBeNull();
  });
});

describe('シナリオ: 止まった場所と最後に更新した日時が記録され、返る', () => {
  const NAME = 'シナリオ: 止まった場所と最後に更新した日時が記録され、返る';

  it(`${NAME}（最後に更新した日時は、日本時間で秒まで。形は YYYY-MM-DDTHH:mm:ss+09:00）`, () => {
    expect(formatUpdatedAt(new Date('2026-12-20T03:04:05.678Z'))).toBe('2026-12-20T12:04:05+09:00');
  });

  it(`${NAME}（日本時間では翌日になる時刻は、日付が翌日になる）`, () => {
    expect(formatUpdatedAt(new Date('2026-12-31T15:00:00Z'))).toBe('2027-01-01T00:00:00+09:00');
    expect(formatUpdatedAt(new Date('2026-12-31T14:59:59Z'))).toBe('2026-12-31T23:59:59+09:00');
  });
});
