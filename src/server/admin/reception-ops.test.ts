// #273
// 受付の停止と再開、受付停止の文言、お知らせの保存（saveReception、getReception）を、注文とメニューの取得まで通して動かす。ダミーデータだけを使う。
// テストダブルの違い得る点: flush は保留の書き込みを持たない。キャッシュは期限より先に消えない。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cellOf, HISTORY, PUBLISHED_DATA } from '../../../test/helpers/publish-book';
import { patch } from '../../../test/helpers/menu-fixtures';
import {
  CLOSED,
  OPEN,
  call,
  d1,
  dataOf,
  getMenu,
  order,
  reception,
  receptionBook,
  resume,
  revisionCell,
  save,
  setA1,
  settingCell,
  stop,
} from '../../../test/helpers/reception';
import { rowsOf } from '../../../test/helpers/sheet-book';
import type { ReceptionState } from '../../shared/admin-api';
import { NEEDS_REPUBLISH_PROPERTY } from '../../shared/needs-republish';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 受付停止の文言を length 字の JSON になる長さにする */
const messageForJsonLength = (length: number): string =>
  'あ'.repeat(length - JSON.stringify({ accepting: false, closedMessage: '', notice: '' }).length);

describe('シナリオ: 受付を停止すると、公開しなくても注文を拒否する', () => {
  it('次の注文は CLOSED で拒否され、取得するメニューの受付中はオフになる', () => {
    const gas = receptionBook();
    expect(order()).toMatchObject({ ok: true });
    const res = stop();
    expect(res).toEqual({
      ok: true,
      data: {
        ...CLOSED,
        published: true,
        revisions: { accepting: 1, closedMessage: 1, notice: 1 },
      },
    });
    expect(order()).toMatchObject({ ok: false, code: 'CLOSED' });
    expect(getMenu().settings).toMatchObject(CLOSED);
    expect(rowsOf(gas, 'DB')).toHaveLength(1);
    expect(settingCell(gas, 'accepting')).toBe('FALSE');
    expect(revisionCell(gas, 'accepting')).toBe('1');
    expect(JSON.parse(d1(gas))).toEqual(CLOSED);
  });

  it('前後の空白を除いた文を書き、`=` で始まる文は数式にしない', () => {
    const gas = receptionBook();
    expect(save({ closedMessage: ' 　=1+1\n ', notice: '　' })).toMatchObject({
      ok: true,
      data: { closedMessage: '=1+1', notice: '' },
    });
    expect(settingCell(gas, 'closedMessage')).toBe('=1+1');
    expect(JSON.parse(d1(gas))).toMatchObject({ closedMessage: '=1+1', notice: '' });
    expect(reception()).toMatchObject({ closedMessage: '=1+1' });
  });
});

describe('シナリオ: 受付を再開すると、公開しなくても注文を受け付ける', () => {
  it('停止の後に再開すると、次の注文は受け付けられる', () => {
    receptionBook();
    stop();
    expect(order()).toMatchObject({ ok: false, code: 'CLOSED' });
    expect(resume().ok).toBe(true);
    expect(order()).toMatchObject({ ok: true });
    expect(getMenu().settings.accepting).toBe(true);
  });
});

describe('シナリオ: 受付停止の文言とお知らせは、公開しなくても取得するメニューに出る', () => {
  it('保存の次の取得に、変えた後の文が出る', () => {
    receptionBook();
    getMenu();
    save({ closedMessage: '年末はお休みします', notice: '新しい豆が入りました' });
    expect(getMenu().settings).toMatchObject({
      closedMessage: '年末はお休みします',
      notice: '新しい豆が入りました',
    });
  });
});

describe('シナリオ: 受付を変えても、開いたままのメニューから注文できる', () => {
  it('お知らせを変えた後の注文は CHANGED にならず、バージョン、最終公開日時、公開の履歴は変わらない', () => {
    const gas = receptionBook();
    const opened = getMenu();
    const history = rowsOf(gas, HISTORY);
    save({ notice: 'お知らせ' });
    expect(order(opened.version)).toMatchObject({ ok: true });
    expect(cellOf(gas, PUBLISHED_DATA, 1, 2)).toBe(opened.version);
    expect(cellOf(gas, PUBLISHED_DATA, 1, 3)).toBe(opened.publishedAt);
    expect(getMenu()).toMatchObject({ version: opened.version, publishedAt: opened.publishedAt });
    expect(rowsOf(gas, HISTORY)).toEqual(history);
  });
});

describe('シナリオ: 公開を押し直す必要がある間も、受付を停止できる', () => {
  it('停止でき、公開を押し直す必要があるという状態は残る', () => {
    receptionBook();
    PropertiesService.getScriptProperties().setProperty(NEEDS_REPUBLISH_PROPERTY, 'x');
    expect(stop().ok).toBe(true);
    expect(order()).toMatchObject({ ok: false, code: 'CLOSED' });
    expect(PropertiesService.getScriptProperties().getProperty(NEEDS_REPUBLISH_PROPERTY)).toBe('x');
  });
});

describe('シナリオ: 下書きの豆に誤りがあっても、受付を停止して再開できる', () => {
  it('表示の豆のカテゴリが空でも、停止と再開のどちらも成功する', () => {
    receptionBook({ publish: false, edit: (s) => patch(s.products, 2, { category: '' }) });
    expect(call('previewPublish')).toMatchObject({ code: 'INVALID' });
    expect(stop().ok).toBe(true);
    expect(resume().ok).toBe(true);
    expect(reception().accepting).toBe(true);
  });
});

describe('シナリオ: 公開中のメニューの内容が壊れていても、受付を停止できる', () => {
  it('A列が JSON として読めなくても停止でき、受付の今の値を読める', () => {
    const gas = receptionBook();
    setA1('{こわれた');
    expect(reception()).toMatchObject({ ...OPEN, published: true });
    expect(stop().ok).toBe(true);
    expect(reception()).toMatchObject({ ...CLOSED, published: true });
    expect(cellOf(gas, PUBLISHED_DATA, 1, 1)).toBe('{こわれた');
  });

  it('D1 も A列も壊れていれば、受付の今の値は設定タブの値を読む', () => {
    receptionBook();
    setA1('[1]');
    SpreadsheetApp.getActive()!.getSheetByName(PUBLISHED_DATA)!.getRange('D1').setValue('x');
    expect(reception()).toMatchObject({ ...OPEN, published: true });
  });
});

describe('シナリオ: 同じ停止の操作が2回届いても、停止のままになる', () => {
  it('2回目は先に別の保存があったと返り、受付は停止のまま', () => {
    receptionBook();
    const { published: _p, revisions, ...now } = reception();
    const args = { values: { ...now, accepting: false }, revisions };
    expect(call('saveReception', args).ok).toBe(true);
    expect(call('saveReception', args)).toEqual({
      ok: false,
      code: 'CONFLICT',
      detail: expect.any(String),
      currentRevisions: { accepting: 1, closedMessage: 1, notice: 1 },
    });
    expect(reception().accepting).toBe(false);
    expect(order()).toMatchObject({ ok: false, code: 'CLOSED' });
  });
});

describe('シナリオ: 先に別の保存があったら、上書きしない', () => {
  it('読んだときの更新番号が1つでも違えば、何も書かずに CONFLICT を返す', () => {
    const gas = receptionBook();
    const { published: _p, revisions, ...now } = reception();
    save({ notice: '別の端末のお知らせ' });
    gas.resetRecords();
    const res = call('saveReception', {
      values: { ...now, accepting: false },
      revisions: { ...revisions, accepting: 1, closedMessage: 1 },
    });
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(gas.sheetWrites).toEqual([]);
    expect(reception()).toMatchObject({ accepting: true, notice: '別の端末のお知らせ' });
  });
});

describe('シナリオ: 長すぎる文は保存しない', () => {
  it('D1 の JSON が5万字ちょうどなら保存し、メニューの取得にも出る', () => {
    const gas = receptionBook();
    const closedMessage = messageForJsonLength(50000);
    expect(save({ accepting: false, closedMessage }).ok).toBe(true);
    expect(d1(gas)).toHaveLength(50000);
    expect(getMenu().settings.closedMessage).toBe(closedMessage);
    expect(getMenu().settings.accepting).toBe(false);
  });

  it('5万1字なら保存せず、設定タブと公開中の値は変わらない', () => {
    const gas = receptionBook();
    const before = d1(gas);
    const res = save({ accepting: false, closedMessage: messageForJsonLength(50001) });
    const content =
      '停止中の画面に出す文と注文アプリ上部に出す案内が長すぎます。短くしてから、もう一度反映してください';
    expect(res).toEqual({
      ok: false,
      code: 'INVALID',
      detail: expect.any(String),
      errors: [
        {
          tab: '設定',
          places: [
            { row: 3, rowId: null },
            { row: 4, rowId: null },
          ],
          column: '受付停止の文言',
          setting: 'closedMessage',
          message:
            '設定 3行目『受付停止の文言』と4行目『お知らせ』の文が長すぎます。短くしてください',
          target: '受付の停止・再開',
          content,
        },
      ],
    });
    expect(gas.sheetWrites).toEqual([]);
    expect(d1(gas)).toBe(before);
    expect(reception()).toMatchObject(OPEN);
  });
});

describe('シナリオ: キャッシュを置き直せなくても、停止の後の注文を拒否する', () => {
  it('キャッシュに受付中の値が残っていても、注文は CLOSED になる', () => {
    receptionBook();
    getMenu();
    const cache = CacheService.getScriptCache()!;
    const fail = () => {
      throw new Error('cache');
    };
    vi.spyOn(cache, 'put').mockImplementation(fail);
    vi.spyOn(cache, 'remove').mockImplementation(fail);
    expect(stop().ok).toBe(true);
    expect(getMenu().settings.accepting).toBe(true);
    expect(order()).toMatchObject({ ok: false, code: 'CLOSED' });
  });
});

describe('シナリオ: 設定の保存の操作では、受付の3項目を変えられない', () => {
  it.each([
    ['accepting', false],
    ['closedMessage', '休み'],
    ['notice', '休み'],
  ])('saveSettings で %s を送ると BAD_REQUEST で、何も書かない', (field, value) => {
    const gas = receptionBook();
    const res = call('saveSettings', {
      changes: {
        guide: { value: '案内', revision: 0 },
        [field]: { value, revision: 0 },
      },
    });
    expect(res).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(gas.sheetWrites).toEqual([]);
    expect(dataOf<ReceptionState>('getReception')).toMatchObject(OPEN);
  });
});
