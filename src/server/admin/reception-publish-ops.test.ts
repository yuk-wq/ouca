// #273
// 受付の3項目を、未公開の変更、ホーム、プレビュー、初めての公開の確認でどう扱うか。ダミーデータだけを使う。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setSetting } from '../../../test/helpers/menu-fixtures';
import {
  CLOSED,
  call,
  dataOf,
  editSetting,
  receptionBook,
  stop,
  setD1,
} from '../../../test/helpers/reception';
import type { HomeData, ModuleOpMap, PublishChanges } from '../../shared/admin-api';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const preview = () => dataOf<ModuleOpMap['previewPublish']['data']>('previewPublish');
const changes = (): PublishChanges => preview().changes;
const draft = () => dataOf<ModuleOpMap['getDraftCatalog']['data']>('getDraftCatalog').catalog;
const home = () => dataOf<HomeData>('getHome');

describe('シナリオ: 初めての公開で受付が始まることを、変更内容の確認で知らせられる', () => {
  it('設定タブの受付中がオンなら startsAccepting が true で、件数は豆の数だけ', () => {
    receptionBook({ publish: false });
    expect(changes()).toMatchObject({ firstPublish: true, startsAccepting: true, count: 8 });
  });

  it('設定タブの受付中がオフなら false', () => {
    receptionBook({ publish: false, edit: (s) => setSetting(s, '受付中', false) });
    expect(changes()).toMatchObject({ firstPublish: true, startsAccepting: false, count: 8 });
  });

  it('公開の後の確認では false', () => {
    receptionBook();
    expect(changes().startsAccepting).toBe(false);
  });
});

describe('シナリオ: 受付の3項目は、未公開の変更にならない', () => {
  it('管理画面で変えても、件数は0で「そのほかの変更」も出ない', () => {
    receptionBook();
    const { draftHash } = preview();
    call('saveReception', {
      values: { accepting: false, closedMessage: '休み', notice: 'お知らせ' },
      revisions: { accepting: 0, closedMessage: 0, notice: 0 },
    });
    const after = preview();
    expect(after.changes).toMatchObject({ count: 0, otherChanged: false });
    expect(after.draftHash).toBe(draftHash);
    const none = { hasUnpublishedChanges: false, unpublishedCount: 0 };
    expect(home()).toMatchObject(none);
    expect(call('getUnpublishedCount')).toMatchObject({ data: none });
    expect(call('listProducts')).toMatchObject({ data: none });
  });

  it('設定タブを直接直しても、件数は0', () => {
    receptionBook();
    editSetting('accepting', false);
    editSetting('closedMessage', '直接の文');
    editSetting('notice', '直接のお知らせ');
    expect(changes()).toMatchObject({ count: 0, otherChanged: false });
  });

  it('受付と一緒にほかの設定を変えたときは、ほかの設定だけを数える', () => {
    receptionBook();
    stop();
    call('saveSettings', { changes: { guide: { value: '新しい案内', revision: 0 } } });
    expect(changes()).toMatchObject({ count: 1, guideChanged: true, amounts: [], display: [] });
  });
});

describe('シナリオ: プレビューは、公開中の受付の値で描く', () => {
  it('公開中は停止で設定タブがオンでも、プレビュー用のメニューの受付中はオフ', () => {
    receptionBook();
    stop();
    editSetting('accepting', true);
    editSetting('notice', 'シートのお知らせ');
    expect(draft().settings).toMatchObject(CLOSED);
  });

  it('公開の前は、設定タブの値で描く', () => {
    receptionBook({ publish: false });
    setD1(JSON.stringify(CLOSED));
    expect(draft().settings.accepting).toBe(true);
  });
});

describe('ホームの受付中', () => {
  it('公開の前は null', () => {
    receptionBook({ publish: false });
    expect(home().accepting).toBeNull();
  });

  it('下書きの受付中ではなく、公開中の値を返す。下書きに誤りがあっても返る', () => {
    receptionBook();
    stop();
    editSetting('accepting', true);
    expect(home().accepting).toBe(false);
    const sheet = SpreadsheetApp.getActive()!.getSheetByName('設定')!;
    sheet.getRange(6, 2).setValue('');
    expect(home()).toMatchObject({ accepting: false, unpublishedCount: null });
  });
});
