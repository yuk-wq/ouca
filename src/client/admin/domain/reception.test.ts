// #63
import { describe, expect, it } from 'vitest';
import { failedAction, receptionBand } from './reception';

const state = (over = {}) => ({ accepting: false, closedMessage: '休み', notice: '', ...over });
const none = { closedMessage: null, notice: null };

describe('受付の操作の結果を、読み直した値で決める（admin-api.md §5.4、§6.6）', () => {
  it.each([
    [
      '停止中で、入力した文も同じなら成功',
      'stop',
      { ...none, closedMessage: '　休み ' },
      state(),
      null,
    ],
    [
      '文を入力していなければ、文が違っても成功',
      'stop',
      none,
      state({ closedMessage: '別' }),
      null,
    ],
    ['受付中のままなら停止の失敗', 'stop', none, state({ accepting: true }), 'stop'],
    [
      '停止中で、入力した文が違えば案内文の反映の失敗',
      'stop',
      { ...none, notice: '案内' },
      state(),
      'texts',
    ],
    ['停止中のままなら再開の失敗', 'resume', none, state(), 'resume'],
    [
      '案内文の反映では、受付中を比べない',
      'texts',
      { ...none, closedMessage: '休み' },
      state({ accepting: true }),
      null,
    ],
  ] as const)('%s', (_name, action, edited, fresh, expected) => {
    expect(failedAction(action, edited, fresh)).toBe(expected);
  });

  it('失敗の帯の見出しは操作ごと、本文は理由ごとに決める', () => {
    expect(receptionBand('stop', { code: 'NETWORK' })).toEqual({
      title: '受付の停止失敗',
      body: '通信エラー',
      reload: false,
    });
    expect(receptionBand('texts', { ok: false, code: 'BUSY', detail: '' })).toMatchObject({
      title: '案内文の反映失敗',
      body: 'ほかの操作の処理中です',
    });
    expect(
      receptionBand('resume', { ok: false, code: 'CONFLICT', detail: '', currentRevisions: {} }),
    ).toMatchObject({ title: '受付の再開失敗', body: '他端末で更新済み' });
  });

  it('保存先の行がない誤りのときだけ、再読み込みを促す', () => {
    const error = { tab: '設定' as const, column: null, message: '', target: '', content: '文' };
    const band = (places: { row: number; rowId: null }[]) =>
      receptionBand('stop', {
        ok: false,
        code: 'INVALID',
        detail: '',
        errors: [{ ...error, places }],
      });
    expect(band([])).toMatchObject({ body: '文', reload: true });
    expect(band([{ row: 2, rowId: null }])).toMatchObject({ body: '文', reload: false });
  });
});
