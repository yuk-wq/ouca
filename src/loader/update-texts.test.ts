// ダイアログの文を選んで組み立てる（docs/to-be/spec/loader.md §8.2、§15.7）。文の中身は texts.test.ts が文書の表と比べる。ここでは、どの場面にどの文を使い、何を入れるかを確かめる。
import { describe, expect, it } from 'vitest';
import { fill } from '../../test/fakes/update-helpers';
import { LOADER_TEXTS } from './texts';
import { stageLabel } from './update';
import {
  rollbackConfirmText,
  rollbackResultText,
  updateConfirmText,
  updateResultText,
} from './update-texts';

describe('シナリオ: 更新の前にシステムのバージョンと変更点が表示され、確認を求められる', () => {
  const NAME = 'シナリオ: 更新の前にシステムのバージョンと変更点が表示され、確認を求められる';

  it(`${NAME}（今のバージョンが読めるとき。1行目、空行、変更点の行、変更点の文、空行、問いの順）`, () => {
    const text = updateConfirmText({
      version: '1.3.0',
      currentVersion: '1.2.0',
      notes: '絞り込みの見た目を変更しました',
      same: false,
    });
    expect(text).toBe(
      [
        fill(LOADER_TEXTS.updateConfirmReadable, {
          新しいバージョン: '1.3.0',
          今のバージョン: '1.2.0',
        }),
        '',
        '変更点',
        '絞り込みの見た目を変更しました',
        '',
        LOADER_TEXTS.updateConfirmQuestion,
      ].join('\n'),
    );
  });

  it(`${NAME}（今のバージョンが読めないときは、1行目が読めない場合の文になる）`, () => {
    const text = updateConfirmText({
      version: '1.3.0',
      currentVersion: null,
      notes: '変更',
      same: false,
    });
    expect(text.split('\n')[0]).toBe(
      fill(LOADER_TEXTS.updateConfirmUnreadable, { 新しいバージョン: '1.3.0' }),
    );
  });

  it(`${NAME}（変更点が空の文字列なら、変更点の行と変更点の文を省く）`, () => {
    const text = updateConfirmText({
      version: '1.3.0',
      currentVersion: '1.2.0',
      notes: '',
      same: false,
    });
    expect(text).toBe(
      [
        fill(LOADER_TEXTS.updateConfirmReadable, {
          新しいバージョン: '1.3.0',
          今のバージョン: '1.2.0',
        }),
        '',
        LOADER_TEXTS.updateConfirmQuestion,
      ].join('\n'),
    );
    expect(text).not.toContain('変更点');
  });

  it(`${NAME}（同じバージョンのときは、同じバージョンの確認の文）`, () => {
    expect(
      updateConfirmText({ version: '1.3.0', currentVersion: '1.3.0', notes: '変更', same: true }),
    ).toBe(fill(LOADER_TEXTS.updateConfirmSame, { 新しいバージョン: '1.3.0' }));
  });
});

describe('シナリオ: 更新の結果が、メニュー OUCA のダイアログと、管理画面と復旧用のページの画面に出る', () => {
  const NAME =
    'シナリオ: 更新の結果が、メニュー OUCA のダイアログと、管理画面と復旧用のページの画面に出る';

  it(`${NAME}（更新した）`, () => {
    expect(
      updateResultText({
        result: 'updated',
        systemVersion: '1.3.0',
        previousVersion: '1.2.0',
        republish: 'done',
      }),
    ).toBe(fill(LOADER_TEXTS.updated, { 新しいバージョン: '1.3.0' }));
  });

  it(`${NAME}（同じバージョンで、公開済みのメニューを作り直した、またはまだ公開していない）`, () => {
    expect(updateResultText({ result: 'same', systemVersion: '1.3.0', republish: 'done' })).toBe(
      fill(LOADER_TEXTS.updateSameRepublished, { 新しいバージョン: '1.3.0' }),
    );
    expect(
      updateResultText({ result: 'same', systemVersion: '1.3.0', republish: 'notPublished' }),
    ).toBe(fill(LOADER_TEXTS.updateSameNotPublished, { 新しいバージョン: '1.3.0' }));
  });

  it(`${NAME}（公開を押し直す必要があるときは、更新した文の後に、公開を押し直す文が付く）`, () => {
    const text = updateResultText({
      result: 'updated',
      systemVersion: '1.3.0',
      previousVersion: null,
      republish: 'needsRepublish',
    });
    const updated = fill(LOADER_TEXTS.updated, { 新しいバージョン: '1.3.0' });
    expect(text.startsWith(updated)).toBe(true);
    expect(text.endsWith(LOADER_TEXTS.needsRepublishAfterUpdate)).toBe(true);
  });

  it(`${NAME}（同じバージョンで、公開を押し直す必要があるときも、公開を押し直す文が付く）`, () => {
    const text = updateResultText({
      result: 'same',
      systemVersion: '1.3.0',
      republish: 'needsRepublish',
    });
    expect(text).toContain(LOADER_TEXTS.needsRepublishAfterUpdate);
    expect(text).toContain('1.3.0');
  });

  it(`${NAME}（republish が done と notPublished のときは、公開を押し直す文を付けない）`, () => {
    for (const republish of ['done', 'notPublished'] as const) {
      expect(updateResultText({ result: 'same', systemVersion: '1.3.0', republish })).not.toContain(
        LOADER_TEXTS.needsRepublishAfterUpdate,
      );
    }
  });

  it(`${NAME}（取得できない、形が違う、タブが欠けているは、理由の文。タブの名前は「、」でつなぐ）`, () => {
    expect(updateResultText({ result: 'failed', reason: 'fetch' })).toBe(
      LOADER_TEXTS.updateFetchFailed,
    );
    expect(updateResultText({ result: 'failed', reason: 'shape' })).toBe(
      LOADER_TEXTS.updateShapeFailed,
    );
    expect(
      updateResultText({ result: 'failed', reason: 'missingTabs', missing: ['豆', 'DB'] }),
    ).toBe(fill(LOADER_TEXTS.updateMissingTabs, { 足りないタブ: '豆、DB' }));
  });

  it(`${NAME}（理由のある止まり方は、工程の名前の文でなく理由の文。管理画面の失敗の結果も同じ）`, () => {
    expect(
      updateResultText({
        result: 'failed',
        stoppedAt: 'align',
        systemVersion: '1.3.0',
        reason: 'missingTabs',
        missing: ['DB'],
      }),
    ).toBe(fill(LOADER_TEXTS.updateMissingTabs, { 足りないタブ: 'DB' }));
  });

  it(`${NAME}（工程の中の例外で止まったときは、工程の画面に出す名前と今のバージョンの文。読めなければ読めない場合の文）`, () => {
    expect(updateResultText({ result: 'failed', stoppedAt: 'save', systemVersion: '1.2.0' })).toBe(
      fill(LOADER_TEXTS.updateStopped, { 工程の名前: stageLabel('save'), 今のバージョン: '1.2.0' }),
    );
    expect(updateResultText({ result: 'failed', stoppedAt: 'switch', systemVersion: null })).toBe(
      fill(LOADER_TEXTS.updateStoppedUnreadable, { 工程の名前: stageLabel('switch') }),
    );
  });
});

describe('シナリオ: 前のバージョンに戻す（ダイアログの文）', () => {
  const NAME = 'シナリオ: 前のバージョンに戻す';

  it(`${NAME}（確認の文。今のバージョンが読めるとき、読めないとき）`, () => {
    expect(rollbackConfirmText({ previousVersion: '1.2.0', currentVersion: '1.3.0' })).toBe(
      fill(LOADER_TEXTS.rollbackConfirmReadable, {
        前のバージョン: '1.2.0',
        今のバージョン: '1.3.0',
      }),
    );
    expect(rollbackConfirmText({ previousVersion: '1.2.0', currentVersion: null })).toBe(
      fill(LOADER_TEXTS.rollbackConfirmUnreadable, { 前のバージョン: '1.2.0' }),
    );
  });

  it(`${NAME}（戻した。公開を押し直す必要があるときは、戻した文の後に、戻した後の公開を押し直す文が付く）`, () => {
    expect(
      rollbackResultText({ result: 'rolledBack', systemVersion: '1.2.0', republish: 'done' }),
    ).toBe(fill(LOADER_TEXTS.rolledBack, { 前のバージョン: '1.2.0' }));
    const text = rollbackResultText({
      result: 'rolledBack',
      systemVersion: '1.2.0',
      republish: 'needsRepublish',
    });
    expect(text.startsWith(fill(LOADER_TEXTS.rolledBack, { 前のバージョン: '1.2.0' }))).toBe(true);
    expect(text.endsWith(LOADER_TEXTS.needsRepublishAfterRollback)).toBe(true);
  });
});

describe('シナリオ: 戻す先がないときは何もしない（ダイアログの文）', () => {
  it('シナリオ: 戻す先がないときは何もしない（戻す先がないことを知らせる文）', () => {
    expect(rollbackResultText({ result: 'nothingToRollBack' })).toBe(
      LOADER_TEXTS.nothingToRollBack,
    );
  });
});

describe('シナリオ: 更新の照合で、取り直したバンドルのバージョンが違えば、何も変えずに拒否する（画面の文）', () => {
  const NAME =
    'シナリオ: 更新の照合で、取り直したバンドルのバージョンが違えば、何も変えずに拒否する';

  it(`${NAME}（mismatch のときは、照合で違ったときの固定文言を返す。空の文字列にしない）`, () => {
    const text = updateResultText({ result: 'mismatch', version: '1.2.9' });
    expect(text).toBe(LOADER_TEXTS.updateMismatch);
    expect(text).not.toBe('');
  });
});
