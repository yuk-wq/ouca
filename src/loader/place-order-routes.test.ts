// T4-4（#29）。ローダーと本物のモジュール（src/server/module.ts）をつないで、doPost の placeOrder と、予備の経路 placeOrder(本文) が同じ本文を受けることを確かめる。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installGas, postEvent, type Gas } from '../../test/fakes/gas';
import { parse, parseOutput } from '../../test/fakes/loader-helpers';
import {
  SERVER_VERSION,
  addOrderTabs,
  dbRows,
  lineRows,
  orderOf,
  uuidOf,
} from '../../test/helpers/order-book';
import { setUpWithRealModule } from '../../test/helpers/real-module';
import * as loader from './main';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 初期設定が済み、メニューが公開されている状態。ローダーは保存した ID で開く */
function readyGas(): Gas {
  const gas = installGas();
  setUpWithRealModule(gas, SERVER_VERSION);
  addOrderTabs(gas);
  gas.resetRecords();
  return gas;
}

const body = (order = orderOf()) => ({ op: 'placeOrder', order });
const post = (b: unknown) => parseOutput(loader.doPost(postEvent(b)));

describe('シナリオ: 正しい注文が記録され、受付番号と金額が返る', () => {
  it('doPost の応答の data に OrderResult、systemVersion に稼働中のバージョンが入り、DB タブに1行が書かれる', () => {
    const gas = readyGas();
    const res = post(body());
    expect(res).toMatchObject({
      ok: true,
      systemVersion: SERVER_VERSION,
      data: { ok: true, subtotal: 500, shipping: 0, total: 500, grams: 100 },
    });
    expect(res.data.orderNo).toMatch(/^\d{6}-01$/);
    expect(dbRows(gas)).toHaveLength(1);
    expect(lineRows(gas)).toHaveLength(1);
  });

  it('モジュールは、ローダーが開いた ctx.spreadsheet を使い、自分で getActive を呼ばない', () => {
    const gas = readyGas();
    expect(post(body()).data.ok).toBe(true);
    expect(gas.getActiveCalls).toBe(0);
  });
});

describe('シナリオ: 予備の経路の placeOrder も同じ本文を受ける', () => {
  it('google.script.run の placeOrder(本文) は、doPost と同じ応答の JSON の文字列を返し、同じ requestId なら新しく記録しない', () => {
    const gas = readyGas();
    const viaPost = post(body());
    const viaRun = loader.placeOrder(JSON.stringify(body()));
    expect(typeof viaRun).toBe('string');
    expect(parse(viaRun)).toEqual(viaPost);
    expect(dbRows(gas)).toHaveLength(1);
  });

  it('別の requestId なら、予備の経路からも記録され、連番が進む', () => {
    const gas = readyGas();
    post(body(orderOf({ requestId: uuidOf(1) })));
    const res = parse(loader.placeOrder(JSON.stringify(body(orderOf({ requestId: uuidOf(2) })))));
    expect(res.data.orderNo).toMatch(/^\d{6}-02$/);
    expect(dbRows(gas)).toHaveLength(2);
  });

  it('画面のシステムのバージョンが違えば、どちらの経路でも、data に OUTDATED が入る', () => {
    readyGas();
    const stale = body(orderOf({ systemVersion: '0.0.1' }));
    expect(post(stale).data).toMatchObject({ ok: false, code: 'OUTDATED' });
    expect(parse(loader.placeOrder(JSON.stringify(stale))).data).toMatchObject({
      ok: false,
      code: 'OUTDATED',
    });
  });
});
