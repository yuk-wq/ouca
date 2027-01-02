// #62
import { describe, expect, it } from 'vitest';
import { moduleData, rejections } from '../../../../mock/admin/examples';
import { createMockAdminApi } from './dev-mock';
import { createGasAdminApi, type GasRun } from './gas';
import { AdminTransportError } from './types';

function fakeRun(reply: { raw: unknown } | 'fail') {
  const sent: string[] = [];
  let ok: (raw: unknown) => void = () => {};
  let ng: () => void = () => {};
  const run: GasRun = {
    withSuccessHandler: (fn) => ((ok = fn), run),
    withFailureHandler: (fn) => ((ng = fn), run),
    adminCall(json) {
      sent.push(json);
      if (reply === 'fail') ng();
      else ok(reply.raw);
    },
  };
  return { run, sent };
}

describe('管理画面の API 層（GAS）', () => {
  it('モジュールの操作は画面のシステムのバージョンを送り、ローダーの処理は送らない', async () => {
    const { run, sent } = fakeRun({ raw: '{"ok":true,"data":{}}' });
    const api = createGasAdminApi(run, '1.3.0');
    await api.call('getHome', {});
    await api.callLoader('getSystemVersion', {});
    expect(sent.map((s) => JSON.parse(s))).toEqual([
      { op: 'getHome', systemVersion: '1.3.0', args: {} },
      { op: 'getSystemVersion', args: {} },
    ]);
  });

  it('サーバーの拒否は、投げずにそのまま返す', async () => {
    const rejection = rejections.CONFLICT[0]!;
    const { run } = fakeRun({ raw: JSON.stringify(rejection) });
    expect(await createGasAdminApi(run, '1.3.0').call('getHome', {})).toEqual(rejection);
  });

  it.each([
    ['通信の失敗', 'fail' as const],
    ['JSON として読めない応答', { raw: '<html>' }],
    ['null の応答', { raw: null }],
    ['ok の欄がない応答', { raw: '{"data":1}' }],
    ['知らない拒否の code', { raw: '{"ok":false,"code":"X","detail":""}' }],
  ])('%s は AdminTransportError にする', async (_name, reply) => {
    const { run } = fakeRun(reply);
    await expect(createGasAdminApi(run, '1.3.0').call('getHome', {})).rejects.toBeInstanceOf(
      AdminTransportError,
    );
  });

  it('google.script.run がなければ AdminTransportError にする', async () => {
    await expect(createGasAdminApi(undefined, '1.3.0').call('getHome', {})).rejects.toBeInstanceOf(
      AdminTransportError,
    );
  });
});

describe('手元のモックは GAS と同じ形の結果を返す', () => {
  it('GAS の応答の JSON を読んだ結果と、モックの結果の欄が同じ', async () => {
    const mock = createMockAdminApi();
    for (const op of ['getHome', 'listProducts', 'previewPublish', 'listOrders'] as const) {
      const args = (op === 'listOrders' ? { from: null, to: null, status: null } : {}) as never;
      const { run } = fakeRun({ raw: JSON.stringify({ ok: true, data: moduleData[op] }) });
      const gas = await createGasAdminApi(run, '1.3.0').call(op, args);
      const local = await mock.call(op, args);
      expect(local.ok && gas.ok).toBe(true);
      if (local.ok && gas.ok) {
        expect(Object.keys(local.data).sort(), op).toEqual(Object.keys(gas.data).sort());
      }
    }
  });

  it('モックは切り替え、注文の変更、公開を覚える', async () => {
    const mock = createMockAdminApi();
    const before = await mock.call('listProducts', {});
    if (!before.ok) throw new Error();
    const p = before.data.products[0]!;
    await mock.call('setProductFlags', {
      id: p.id,
      revision: p.revision,
      flags: { soldOut: !p.soldOut },
    });
    const stale = await mock.call('setProductFlags', {
      id: p.id,
      revision: p.revision,
      flags: {},
    });
    expect(stale).toMatchObject({ ok: false, code: 'CONFLICT' });
    const after = await mock.call('listProducts', {});
    expect(after).toMatchObject({ ok: true, data: { hasUnpublishedChanges: true } });
    if (after.ok) expect(after.data.products[0]!.soldOut).toBe(!p.soldOut);

    await mock.call('publish', { draftHash: '' });
    expect(await mock.call('previewPublish', {})).toMatchObject({
      data: { changes: { count: 0 } },
    });
    expect(await mock.call('getHome', {})).toMatchObject({
      data: { hasUnpublishedChanges: false },
    });
  });
});
