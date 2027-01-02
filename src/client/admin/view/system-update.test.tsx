// #64
// @vitest-environment happy-dom
import { cleanup, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import type { LoaderOpMap } from '../../../shared/admin-api';
import { UPDATE_TEXTS } from '../../../loader/texts';
import { rollbackResultText, updateResultText } from '../../../loader/update-texts';
import {
  button,
  deferred,
  dialog,
  flush,
  home,
  network,
  press,
  pressIn,
  queryButton,
  reject,
  setup,
  text,
  type SetupOptions,
} from './testing/admin-harness';
import { heading } from './testing/editor-harness';

afterEach(cleanup);

type Version = LoaderOpMap['getSystemVersion']['data'];
type Apply = LoaderOpMap['applySystemUpdate']['data'];
const UPDATE = 'システムを更新';
const ROLLBACK = '前のバージョンに戻す';
const RELOAD = '画面を再読み込みしてください';
const version = (over: Partial<Version> = {}): Version => ({
  systemVersion: '1.3.0',
  activeSlot: 'A',
  canRollback: true,
  previousVersion: '1.2.0',
  lastUpdatedAt: '2026-12-22T17:01:00+09:00',
  stoppedAt: null,
  ...over,
});
const available = {
  result: 'available' as const,
  currentVersion: '1.3.0',
  version: '1.4.0',
  notes: '絞り込みの見た目を変更\n<b>注文</b>の表示を修正',
};
const updated: Apply = {
  result: 'updated',
  systemVersion: '1.4.0',
  previousVersion: '1.3.0',
  republish: 'done',
};

async function open(loader: SetupOptions['loader'] = {}, path: string[] = []) {
  const view = setup({
    ops: { getHome: () => home() },
    loader: { getSystemVersion: () => version(), checkSystemUpdate: () => available, ...loader },
  });
  await flush();
  for (const name of [/^システム更新/, ...path]) await press(name);
  return view;
}
const alert = () => screen.getByRole('alert').textContent;
/** 帯や案内に分けて出しても、文は loader.md §8.2 のまま。 */
const expectText = (whole: string) => {
  for (const line of whole.split('\n')) expect(text()).toContain(line);
};

describe('更新の画面', () => {
  it('シナリオ: 更新の画面に、今のシステムのバージョンが出る', async () => {
    const view = await open();
    expect(text()).toContain('今のバージョンv1.3.0最終更新日時 2026/12/22 17:01');
    expect(text()).toContain('前のバージョンv1.2.0');
    expect(view.callsOf('checkSystemUpdate')).toHaveLength(0);
    expect(view.calls.filter((c) => c.op === 'getSystemVersion')).toHaveLength(2);
  });

  it('戻す先がないときと、今のバージョンを読めないときも止まらない', async () => {
    await open({
      getSystemVersion: () =>
        version({
          systemVersion: null,
          canRollback: false,
          previousVersion: null,
          lastUpdatedAt: null,
        }),
    });
    expect(text()).toContain('今のバージョン読めません');
    expect(text()).toContain('前のバージョンなし');
    expect(text()).not.toContain('最終更新日時');
    expect(button(ROLLBACK)).toHaveProperty('disabled', true);
    expect(button(UPDATE)).toHaveProperty('disabled', false);
  });

  it('状態を読めなくても、再読み込みとシステムの更新を押せる', async () => {
    await open({ getSystemVersion: network });
    expect(alert()).toContain('読込失敗通信エラー');
    expect(button('再読み込み')).toBeTruthy();
    await press(UPDATE);
    expect(heading('更新内容の確認')).toBeTruthy();
  });
});

describe('システムを更新', () => {
  it('シナリオ: 「システムを更新」を押すと、確認の内容が出て、確認すると更新される', async () => {
    const wait = deferred<Apply>();
    const view = await open({ applySystemUpdate: () => wait.promise }, [UPDATE]);
    expect(heading('更新内容の確認')).toBeTruthy();
    expect(text()).toContain('v1.3.0 → v1.4.0');
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '絞り込みの見た目を変更',
      '<b>注文</b>の表示を修正',
    ]);
    expect(text()).toContain('更新中は注文不可の場合あり');
    expect(view.callsOf('applySystemUpdate')).toHaveLength(0);

    await press('v1.4.0 に更新');
    expect(view.callsOf('applySystemUpdate')[0]!.args).toEqual({ expectedVersion: '1.4.0' });
    expect(text()).toContain('画面を閉じない');
    expect(button('更新中')).toHaveProperty('disabled', true);
    expect(button('戻る')).toHaveProperty('disabled', true);
    wait.resolve(updated);
    await flush();
    expectText(updateResultText(updated));
    expect(text()).toContain('管理画面が開かない場合 復旧用のページ（ブックマーク）');
    // 開いている画面は前のバージョンのままなので、読み直しを促す
    expect(text()).toContain(RELOAD);
    expect(text()).not.toContain('メニューの再公開が必要');
    await press('ホームに戻る');
    expect(heading('OUCA_ADMIN')).toBeTruthy();
  });

  it('確認の画面から戻ると、何も更新しない。今のバージョンを読めないときと変更点がないときも確認できる', async () => {
    const view = await open(
      { checkSystemUpdate: () => ({ ...available, currentVersion: null, notes: '' }) },
      [UPDATE],
    );
    expect(text()).toContain('v1.4.0 に更新します（今のバージョンは読めません）。');
    expect(text()).not.toContain('変更点');
    await press('戻る');
    expect(heading('システム更新')).toBeTruthy();
    expect(view.callsOf('applySystemUpdate')).toHaveLength(0);
  });

  it('シナリオ: 取得し直したバンドルのバージョンが違うときは、何も変わらず知らせる', async () => {
    await open({ applySystemUpdate: () => ({ result: 'mismatch', version: '1.3.9' }) }, [
      UPDATE,
      'v1.4.0 に更新',
    ]);
    expect(alert()).toContain(UPDATE_TEXTS.updateMismatch);
    expect(heading('システム更新')).toBeTruthy();
    await press(UPDATE);
    expect(heading('更新内容の確認')).toBeTruthy();
  });

  it('シナリオ: 更新が途中で止まったら、止まった場所が出て、もう一度押せる', async () => {
    // 切り替えの後に止まると、取り直したバージョンは今と同じになる
    const view = await open({
      getSystemVersion: () => version({ stoppedAt: 'align' }),
      checkSystemUpdate: () => ({ result: 'same', version: '1.3.0' }),
      applySystemUpdate: () => ({ result: 'same', systemVersion: '1.3.0', republish: 'done' }),
    });
    expect(alert()).toBe('前回の更新が途中で停止停止箇所 列と行の追加');
    expect(text()).toContain('最終更新日時 2026/12/22 17:01');
    await press(UPDATE);
    expect(text()).toContain('既に v1.3.0 です。列と行の追加と、メニューの公開をやり直しますか？');
    await press('更新する');
    expect(view.callsOf('applySystemUpdate')[0]!.args).toEqual({ expectedVersion: '1.3.0' });
    expectText(updateResultText({ result: 'same', systemVersion: '1.3.0', republish: 'done' }));
    expect(text()).not.toContain(RELOAD);
  });

  it('押した更新が止まったら、止まった場所の文を出し、状態を読み直す', async () => {
    const failed: Apply = { result: 'failed', stoppedAt: 'republish', systemVersion: '1.4.0' };
    let now = version();
    await open(
      {
        getSystemVersion: () => now,
        applySystemUpdate: () => {
          now = version({ systemVersion: '1.4.0', stoppedAt: 'republish' });
          return failed;
        },
      },
      [UPDATE, 'v1.4.0 に更新'],
    );
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(alert()).toBe(updateResultText(failed));
    expect(text()).toContain('今のバージョンv1.4.0');
    expect(text()).toContain(RELOAD);
  });

  it('切り替えた後に止まった更新を、同じ画面で最後まで進めても、再読み込みを促す', async () => {
    let now = version();
    let result: Apply = { result: 'failed', stoppedAt: 'republish', systemVersion: '1.4.0' };
    await open(
      {
        getSystemVersion: () => now,
        checkSystemUpdate: () =>
          now.stoppedAt === null ? available : { result: 'same', version: '1.4.0' },
        applySystemUpdate: () => {
          now = version({ systemVersion: '1.4.0', stoppedAt: 'republish' });
          return result;
        },
      },
      [UPDATE, 'v1.4.0 に更新', UPDATE],
    );
    result = { result: 'same', systemVersion: '1.4.0', republish: 'done' };
    await press('更新する');
    expectText(updateResultText(result));
    expect(button('ホームに戻る')).toBeTruthy();
    expect(text()).toContain(RELOAD);
  });

  it('状態を読めないときは、既に最新でも確認に進み、更新を最後まで行える', async () => {
    await open(
      {
        getSystemVersion: network,
        checkSystemUpdate: () => ({ result: 'same', version: '1.3.0' }),
      },
      [UPDATE],
    );
    expect(heading('更新内容の確認')).toBeTruthy();
    expect(button('更新する')).toBeTruthy();
  });

  it('止まっていなくて既に最新なら、更新せずに知らせる', async () => {
    const view = await open({ checkSystemUpdate: () => ({ result: 'same', version: '1.3.0' }) }, [
      UPDATE,
    ]);
    expect(screen.getByRole('status').textContent).toBe('既に v1.3.0 です。');
    expect(view.callsOf('applySystemUpdate')).toHaveLength(0);
  });

  it.each([
    { result: 'failed', reason: 'fetch' },
    { result: 'failed', reason: 'shape' },
    { result: 'failed', reason: 'missingTabs', missing: ['豆', 'DB'] },
  ] as const)('確認で止まったら、理由ごとの文を出す（$reason）', async (data) => {
    const reply = {
      ...data,
      missing: data.reason === 'missingTabs' ? [...data.missing] : undefined,
    };
    await open({ checkSystemUpdate: () => reply }, [UPDATE]);
    expect(alert()).toBe(updateResultText(reply));
    expect(button(UPDATE)).toHaveProperty('disabled', false);
  });

  it('確認の通信に失敗したら知らせて、もう一度押せる', async () => {
    await open({ checkSystemUpdate: network }, [UPDATE]);
    expect(alert()).toContain('更新できません通信エラー');
    expect(button(UPDATE)).toHaveProperty('disabled', false);
  });

  it('更新の応答が届かないときは、成功とも失敗とも出さず、状態を確認し直せる', async () => {
    let now = version();
    await open(
      {
        getSystemVersion: () => now,
        applySystemUpdate: () => {
          now = version({ systemVersion: '1.4.0', previousVersion: '1.3.0' });
          return network();
        },
      },
      [UPDATE, 'v1.4.0 に更新'],
    );
    expect(alert()).toContain('結果を確認できません通信エラー');
    expect(queryButton(UPDATE)).toBeNull();
    await press('状態を再確認');
    expect(text()).toContain('今のバージョンv1.4.0');
    expect(text()).toContain(RELOAD);
  });

  it('ほかの操作が動いているときは、何も変わっていないので押し直せる', async () => {
    await open({ applySystemUpdate: () => reject('BUSY') as never }, [UPDATE, 'v1.4.0 に更新']);
    expect(alert()).toBe(UPDATE_TEXTS.busy);
    expect(button(UPDATE)).toHaveProperty('disabled', false);
  });
});

describe('公開のやり直しができなかったとき', () => {
  it('シナリオ: 公開のやり直しができなかったときは、公開を押し直すよう案内する', async () => {
    const data: Apply = { ...updated, republish: 'needsRepublish' };
    await open({ applySystemUpdate: () => data }, [UPDATE, 'v1.4.0 に更新']);
    expectText(updateResultText(data));
    expect(text()).toContain('前回公開した内容のまま動いています');
    expect(text()).toContain('メニューの再公開が必要');
    cleanup();
    setup({ ops: { getHome: () => home({ needsRepublish: true }) } });
    await flush();
    expect(text()).toContain('メニューの再公開が必要');
    expect(text()).toContain('未公開の変更も同時に公開されます');
  });
});

describe('前のバージョンに戻す', () => {
  it('シナリオ: 前のバージョンに戻せる（管理画面）', async () => {
    const data = {
      result: 'rolledBack' as const,
      systemVersion: '1.2.0',
      republish: 'needsRepublish' as const,
    };
    const wait = deferred<typeof data>();
    const view = await open({ rollbackSystem: () => wait.promise }, [ROLLBACK]);
    expect(dialog().getByRole('heading', { name: '前のバージョンに戻しますか' })).toBeTruthy();
    expect(screen.getByRole('dialog').textContent).toContain('v1.3.0 → v1.2.0');
    expect(screen.getByRole('dialog').textContent).toContain('再切り替えは「システムを更新」のみ');
    await pressIn(dialog(), 'キャンセル');
    expect(view.callsOf('rollbackSystem')).toHaveLength(0);

    await press(ROLLBACK);
    await pressIn(dialog(), '戻す');
    expect(button('戻しています')).toHaveProperty('disabled', true);
    expect(button(UPDATE)).toHaveProperty('disabled', true);
    wait.resolve(data);
    await flush();
    expectText(rollbackResultText(data));
    expect(text()).toContain(RELOAD);
  });

  it('戻す先がなくなっていたら、何も変えずに知らせる', async () => {
    await open({ rollbackSystem: () => ({ result: 'nothingToRollBack' }) }, [ROLLBACK]);
    await pressIn(dialog(), '戻す');
    expect(alert()).toBe(UPDATE_TEXTS.nothingToRollBack);
  });

  it('戻す応答が届かないときも、状態を確認し直す', async () => {
    await open({ rollbackSystem: network }, [ROLLBACK]);
    await pressIn(dialog(), '戻す');
    expect(alert()).toContain('結果を確認できません');
  });
});
