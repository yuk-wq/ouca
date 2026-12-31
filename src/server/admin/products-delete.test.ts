// #259
// 豆の削除 deleteProducts（docs/to-be/spec/admin-api.md §2、§5.3、§6.1）。モジュールの admin(ctx, request) を、テストダブルの GAS とスプレッドシートの上で動かす。ダミーデータだけを使う。
// テストダブルの違い得る点: 行を消すと下の行が詰まる動きは、公開の履歴の行の削除で確かめた動きと同じとみなす（docs/to-be/spikes.md）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { patch, setValues } from '../../../test/helpers/menu-fixtures';
import { beanId } from '../../../test/helpers/publish-book';
import {
  call,
  col,
  fieldsOf,
  idsInSheet,
  save,
  setup,
  shown,
  writes,
} from '../../../test/helpers/products-ops';
import * as mod from '../module';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const remove = (...targets: [n: number, revision: number][]) =>
  call('deleteProducts', {
    targets: targets.map(([n, revision]) => ({ id: beanId(n), revision })),
  });
const deletes = (gas: ReturnType<typeof setup>) =>
  gas.events.filter((e) => /^sheet:豆:deleteRow/.test(e));

describe('シナリオ: 選んだ豆をまとめて削除する', () => {
  const NAME = 'シナリオ: 選んだ豆をまとめて削除する';

  it(`${NAME}（選んだ2つの行だけが消え、消した豆の ID が返る。残りの行の並びと中身は変わらない）`, () => {
    const gas = setup();
    expect(remove([2, 0], [5, 0])).toEqual({
      ok: true,
      data: { ids: [beanId(2), beanId(5)] },
    });
    expect(idsInSheet(gas, 7)).toEqual([1, 3, 4, 6, 7, 8].map(beanId));
    expect([1, 2, 3, 4, 5, 6].map((n) => shown(gas, n, '名前'))).toEqual([
      'エチオピア',
      'コロンビア',
      'ケニア',
      'ルワンダ',
      'ペルー',
      'タンザニア',
    ]);
    expect(gas.tab('豆')!.lastRow()).toBe(7);
  });

  it(`${NAME}（送る順がシートの行の順と違っても、選んだ行だけが消える。隣り合う行も消える）`, () => {
    const gas = setup();
    expect(remove([8, 0], [1, 0], [2, 0])).toMatchObject({ ok: true });
    expect(idsInSheet(gas, 6)).toEqual([3, 4, 5, 6, 7].map(beanId));
  });

  it(`${NAME}（保存した豆は、保存した後の更新番号で消せる）`, () => {
    const gas = setup();
    expect(save(3, { description: '直した' })).toMatchObject({ ok: true, data: { revision: 1 } });
    expect(remove([3, 1])).toEqual({ ok: true, data: { ids: [beanId(3)] } });
    expect(idsInSheet(gas, 8)).not.toContain(beanId(3));
  });

  it(`${NAME}（消す行の誤りは確認しない。焙煎度が空の豆も、表示の豆のすべても消せる）`, () => {
    const gas = setup((s) => setValues(s, 4, {}));
    expect(remove([3, 0])).toMatchObject({ ok: true });
    expect(remove(...[1, 2, 4, 5, 6, 7, 8].map((n): [number, number] => [n, 0]))).toMatchObject({
      ok: true,
    });
    expect(gas.tab('豆')!.lastRow()).toBe(1);
    const preview = call('previewPublish', {});
    expect(preview).toMatchObject({ ok: false, code: 'INVALID' });
    expect(JSON.stringify(preview)).toContain('表示中の豆が0件です');
  });

  it(`${NAME}（確認と書き込みを、1回のロックの中で行う。モジュールの操作の一覧にある）`, () => {
    const gas = setup();
    remove([2, 0], [5, 0]);
    const lock = gas.events.indexOf('lock:tryLock');
    const release = gas.events.indexOf('lock:releaseLock');
    const at = gas.events.flatMap((e, i) => (/deleteRow/.test(e) ? [i] : []));
    expect(gas.events.filter((e) => e === 'lock:tryLock')).toHaveLength(1);
    expect(at.length).toBeGreaterThan(0);
    for (const i of at) expect(i > lock && i < release).toBe(true);
    expect(mod.adminOps).toContain('deleteProducts');
  });
});

describe('シナリオ: 選んだ豆の1つが先に変わっていたら、1つも消さない', () => {
  const NAME = 'シナリオ: 選んだ豆の1つが先に変わっていたら、1つも消さない';

  it(`${NAME}（CONFLICT と、変わっていた豆だけの今の更新番号が返り、行は1つも消えない）`, () => {
    const gas = setup((s) => patch(s.products, 6, { revision: 2 }));
    expect(remove([2, 0], [5, 1])).toMatchObject({
      ok: false,
      code: 'CONFLICT',
      currentRevisions: { [beanId(5)]: 2 },
    });
    expect(idsInSheet(gas)).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map(beanId));
    expect(deletes(gas)).toEqual([]);
    expect(writes(gas)).toEqual([]);
  });

  it(`${NAME}（選んだ豆の行がない、または2行あるときも、1つも消さずに INVALID）`, () => {
    const gas = setup((s) => patch(s.products, 7, { id: beanId(5) }));
    expect(remove([2, 0], [9, 0])).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '豆', places: [], column: null, target: '豆の追加・編集' }],
    });
    expect(remove([2, 0], [5, 0])).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '豆', places: [{ row: 6 }, { row: 7 }], column: 'ID' }],
    });
    expect(deletes(gas)).toEqual([]);
  });

  it(`${NAME}（targets が空、同じ ID を含む、形が違うときは BAD_REQUEST。シートを読まない）`, () => {
    const gas = setup();
    for (const args of [
      { targets: [] },
      {
        targets: [
          { id: beanId(1), revision: 0 },
          { id: beanId(1), revision: 0 },
        ],
      },
      { targets: [{ id: beanId(1) }] },
      { targets: [{ id: 1, revision: 0 }] },
      { targets: 'x' },
      {},
      null,
    ]) {
      expect(call('deleteProducts', args)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    }
    expect(deletes(gas)).toEqual([]);
  });

  it(`${NAME}（ロックが取れないときは BUSY で、何も消さない）`, () => {
    const gas = setup();
    gas.config.lockAcquired = false;
    expect(remove([2, 0])).toMatchObject({ ok: false, code: 'BUSY' });
    expect(deletes(gas)).toEqual([]);
  });
});

describe('シナリオ: 段階評価の値が空の豆を表示にする保存は止める', () => {
  const NAME = 'シナリオ: 段階評価の値が空の豆を表示にする保存は止める';
  const hiddenWithoutRoast = () =>
    setup((s) => {
      patch(s.products, 5, { visible: false });
      setValues(s, 5, {});
    });

  it(`${NAME}（setProductFlags は、保存せずに、焙煎度が空である誤りを返す）`, () => {
    const gas = hiddenWithoutRoast();
    const res = call('setProductFlags', { id: beanId(4), revision: 0, flags: { visible: true } });
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    expect((res as { errors: unknown[] }).errors[0]).toMatchObject({
      tab: '豆',
      places: [{ row: 5, rowId: beanId(4) }],
      column: '項目の値',
      message: '豆 5行目『ケニア』焙煎度が空です',
      target: 'ケニア',
      content: '焙煎度が空です',
    });
    expect(shown(gas, 4, '表示')).toBe('FALSE');
    expect(writes(gas)).toEqual([]);
  });

  it(`${NAME}（saveProduct で表示にする保存も止める。非表示のままの保存と、表示のほかの切り替えは通る）`, () => {
    const gas = hiddenWithoutRoast();
    expect(save(4, { visible: true })).toMatchObject({ ok: false, code: 'INVALID' });
    expect(save(4, { description: '直した' })).toMatchObject({ ok: true });
    expect(
      call('setProductFlags', { id: beanId(4), revision: 1, flags: { soldOut: true } }),
    ).toMatchObject({ ok: true });
    expect(shown(gas, 4, '表示')).toBe('FALSE');
  });

  it(`${NAME}（新しい豆は非表示で保存するので、段階評価の値が空でも通る。名前が空なら止める）`, () => {
    const gas = setup();
    const fields = { ...fieldsOf(beanId(1)), name: '新しい豆', visible: true, values: {} };
    expect(call('saveProduct', { id: null, revision: null, fields })).toMatchObject({ ok: true });
    expect(gas.tab('豆')!.display(10, col(gas, '表示'))).toBe('FALSE');
    expect(
      call('saveProduct', { id: null, revision: null, fields: { ...fields, name: '' } }),
    ).toMatchObject({ ok: false, code: 'INVALID' });
  });

  it(`${NAME}（非表示の豆でも、項目の値のセルが JSON として読めないときは、保存を止めてセルを書き換えない）`, () => {
    const gas = setup((s) => patch(s.products, 5, { visible: false, valuesText: '{"壊れた":' }));
    const res = save(4, { description: '直した' });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ message: '豆 5行目『ケニア』項目の値が JSON の形になっていません' }],
    });
    expect(writes(gas)).toEqual([]);
  });
});
