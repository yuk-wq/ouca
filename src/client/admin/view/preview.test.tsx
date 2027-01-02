// #107
// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, fireEvent, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Catalog, ValidationError } from '../../../shared/types';
import { isLowHeight } from '../../domain/screen-size';
import {
  card,
  dialog,
  goToOrder,
  makeCatalog,
  openSheet,
  orderKenya,
  pick,
  product as bean,
  withSettings,
} from '../../view/testing/app-harness';
import {
  button,
  deferred,
  flush,
  home,
  invalid,
  network,
  press,
  preview,
  queryButton,
  reject,
  setup,
  text,
  type SetupOptions,
} from './testing/admin-harness';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const BLOCKED = 'プレビューでは注文不可';
const closed = () =>
  withSettings(makeCatalog(), { accepting: false, closedMessage: '受付停止の案内' });
const emptyRoast: ValidationError = {
  tab: '豆',
  places: [{ row: 5, rowId: 'b7k2m9q4x' }],
  column: '項目の値',
  message: '豆 5行目『ケニア』焙煎度が空です',
  target: 'ケニア',
  content: '焙煎度が空です',
};

/** 変更内容の確認から、プレビューを開く。 */
async function open(catalog: Catalog = makeCatalog(), ops: SetupOptions['ops'] = {}) {
  const view = setup({
    ops: {
      getHome: () => home({ hasUnpublishedChanges: true, unpublishedCount: 1 }),
      previewPublish: () =>
        preview({ count: 1, products: [{ id: 'kenya', name: 'ケニア', state: 'shown' }] }),
      getDraftCatalog: () => ({ catalog }),
      ...ops,
    },
  });
  await flush();
  await press('変更内容を確認');
  const before = view.calls.length;
  await press('プレビュー');
  return { ...view, opened: () => view.calls.slice(before).map((c) => c.op) };
}
const acceptingSwitch = () => screen.queryByRole('switch', { name: '受付中として見る' });

describe('公開前のプレビュー', () => {
  it('シナリオ: 下書きの内容でプレビューが出る', async () => {
    const draft = makeCatalog({
      products: [bean('kenya', 'ケニア', { description: '下書きの説明文' })],
    });
    const view = await open(draft);
    expect(screen.getByRole('heading', { name: 'プレビュー' })).toBeTruthy();
    openSheet('ケニア');
    expect(dialog().getByText('下書きの説明文')).toBeTruthy();
    expect(view.opened()).toEqual(['getDraftCatalog']);
    await press('戻る');
    expect(screen.getByRole('heading', { name: '変更内容の確認' })).toBeTruthy();
  });

  it('シナリオ: プレビューは本物の画面部品で描かれる（足した項目もそのまま出る）', async () => {
    const base = makeCatalog();
    const added = { ...base.items.find((i) => i.name === '酸味')!, id: 'added', name: '余韻' };
    await open({
      ...base,
      items: [...base.items, { ...added, onDetail: true }],
      products: [bean('kenya', 'ケニア', { values: { ...base.products[0]!.values, 余韻: 3 } })],
    });
    openSheet('ケニア');
    expect(dialog().getAllByText('余韻').length).toBeGreaterThan(0);
  });

  it('シナリオ: プレビューから注文はできない', async () => {
    const fetched = vi.fn();
    vi.stubGlobal('fetch', fetched);
    const view = await open();
    orderKenya();
    await flush();
    // 表示領域の外に出す
    expect(screen.getByText(BLOCKED).closest('.ouca-app')).toBeNull();
    expect(fetched).not.toHaveBeenCalled();
    expect(view.opened()).toEqual(['getDraftCatalog']);

    await press('閉じる');
    expect(screen.queryByText(BLOCKED)).toBeNull();
    // 注文フォームに留まり、入力も残る
    expect(screen.getByRole('textbox', { name: 'お名前' })).toHaveProperty('value', '岡本');
    await press('この内容で注文する');
    expect(screen.getByText(BLOCKED)).toBeTruthy();
  });

  it('名前を入れる前に注文のボタンを押しても、注文不可の通知が出て、次に表示領域を押すと消える', async () => {
    await open();
    pick('ケニア', 200);
    goToOrder();
    await press('この内容で注文する');
    expect(screen.getByText(BLOCKED)).toBeTruthy();
    await press('メニューに戻る');
    expect(screen.queryByText(BLOCKED)).toBeNull();
  });

  it('シナリオ: プレビューの間は、プレビューであることが常に出る', async () => {
    await open();
    const shown = () => screen.getByText('未公開').closest('.ouca-app') === null;
    expect(shown()).toBe(true);
    pick('ケニア', 200);
    goToOrder();
    expect(shown()).toBe(true);
  });

  it('シナリオ: プレビューで押したハートは、端末に保存されない', async () => {
    const write = vi.spyOn(Storage.prototype, 'setItem');
    await open();
    const heart = () => card('ケニア').getByRole('button', { name: /お気に入り/ });
    fireEvent.click(heart());
    expect(heart().getAttribute('aria-pressed')).toBe('true');
    expect(write).not.toHaveBeenCalled();
  });

  it('シナリオ: プレビューは、端末に保存された前回の名前と端末ID を読み書きしない', async () => {
    localStorage.setItem('ouca:lastName', '前回の名前');
    localStorage.setItem('ouca:deviceId', 'device-1');
    const read = vi.spyOn(Storage.prototype, 'getItem');
    const write = vi.spyOn(Storage.prototype, 'setItem');
    await open();
    pick('ケニア', 200);
    goToOrder();
    expect(screen.getByRole('textbox', { name: 'お名前' })).toHaveProperty('value', '');
    await press('この内容で注文する');
    expect(read).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it('シナリオ: 受付が停止中でも、「受付中として見る」でメニューを確認できる', async () => {
    const view = await open(closed());
    expect(screen.queryByRole('article', { name: 'ケニア' })).toBeNull();
    fireEvent.click(acceptingSwitch()!);
    await flush();
    expect(card('ケニア')).toBeTruthy();
    expect(screen.getByText('停止中')).toBeTruthy();
    fireEvent.click(acceptingSwitch()!);
    await flush();
    expect(screen.queryByRole('article', { name: 'ケニア' })).toBeNull();
    expect(view.opened()).toEqual(['getDraftCatalog']);
  });

  it('シナリオ: 表示がオフの豆はプレビューに出ないことが分かる', async () => {
    await open();
    expect(screen.getByText('非表示の豆は出ません').closest('.ouca-app')).toBeNull();
  });

  it('シナリオ: 受付停止中や売り切れの見え方も確認できる', async () => {
    await open(closed());
    expect(screen.getByText('受付停止の案内').closest('.ouca-app')).not.toBeNull();
    cleanup();
    await open(makeCatalog({ products: [bean('kenya', 'ケニア', { soldOut: true })] }));
    expect(card('ケニア').getByText('売り切れ')).toBeTruthy();
    expect(acceptingSwitch()).toBeNull();
  });

  it('シナリオ: 誤りがある下書きでは、プレビューの代わりに誤りの場所が分かる', async () => {
    const view = await open(makeCatalog(), { getDraftCatalog: () => invalid(emptyRoast) });
    expect(text()).toContain('公開できません。誤りが1件あります。');
    expect(screen.getByRole('region', { name: '商品管理' }).textContent).toContain(
      'ケニア焙煎度が空です',
    );
    expect(screen.queryByText('未公開')).toBeNull();
    await press(/^ケニア/);
    expect(screen.getByRole('heading', { name: '豆を編集' })).toBeTruthy();
    await press('閉じる');
    expect(screen.getByRole('heading', { name: 'プレビュー' })).toBeTruthy();
    expect(view.callsOf('getDraftCatalog')).toHaveLength(2);
  });

  it('読み込み中と読み込みの失敗を出し、「再試行」で読み直す', async () => {
    const reply = deferred<{ catalog: Catalog }>();
    let count = 0;
    await open(makeCatalog(), {
      getDraftCatalog: () => ((count += 1) === 1 ? network() : reply.promise),
    });
    expect(text()).toContain('読込失敗通信エラー');
    await press('再試行');
    expect(screen.getByRole('status').textContent).toBe('読み込み中');
    reply.resolve({ catalog: makeCatalog() });
    await flush();
    expect(card('ケニア')).toBeTruthy();
  });

  it('システムのバージョンが違うときは「再試行」を出さない', async () => {
    await open(makeCatalog(), { getDraftCatalog: () => reject('OUTDATED') });
    expect(text()).toContain('この画面のシステムが古くなっています');
    expect(queryButton('再試行')).toBeNull();
    expect(button('戻る')).toBeTruthy();
  });

  it('「受付中として見る」を切り替えると、注文不可の通知が消える', async () => {
    await open(closed());
    fireEvent.click(acceptingSwitch()!);
    pick('ケニア', 200);
    goToOrder();
    await press('この内容で注文する');
    expect(screen.getByText(BLOCKED)).toBeTruthy();
    fireEvent.click(acceptingSwitch()!);
    await flush();
    expect(screen.queryByText(BLOCKED)).toBeNull();
  });

  it('表示領域は、高さが低いときの調整が働かない高さにし、管理画面の継承する値を受け取らない', () => {
    const css = readFileSync(resolve(import.meta.dirname, 'admin.css'), 'utf8');
    const frame = /\n\.admin__preview-frame \{([^}]*)\}/.exec(css)![1]!;
    const height = Number(/\bheight: (\d+)px/.exec(frame)![1]);
    expect(isLowHeight(height)).toBe(false);
    expect(frame).toContain('box-sizing: content-box');
    expect(frame).toContain('all: initial');
  });

  it('管理画面の CSS は、プレビューの中の部品を選ばない', () => {
    const css = readFileSync(resolve(import.meta.dirname, 'admin.css'), 'utf8');
    const selectors = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)]
      .flatMap((m) => m[1]!.split(/,(?![^(]*\))/))
      .map((s) => s.trim());
    // 表示領域を囲む部品の中を、要素の名前や疑似クラスで選ぶルール
    const broad = selectors.filter((s) =>
      /^\.(ouca-admin|admin__screen|admin__main)\s+(?!.*\.admin__)/.test(s),
    );
    expect(broad.length).toBeGreaterThan(0);
    for (const s of broad) expect(s).toContain(':not(.ouca-app *)');
  });
});
