// #34 メニューの画面の見出し、お知らせ、案内文、画面の高さ、絞り込み、並べ替え。
// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { button, card, makeCatalog, press, setup, withSettings } from './testing/app-harness';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const names = () => screen.queryAllByRole('article').map((a) => a.querySelector('h3')!.textContent);

function stubHeight(height: number) {
  const current = { height };
  const listeners: (() => void)[] = [];
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => current.height);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        listeners.push(callback);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  return (next: number) => {
    current.height = next;
    act(() => listeners.forEach((l) => l()));
  };
}

const TAGLINE = '丁寧に焙煎した、豆のある暮らし';
const withNotice = () => withSettings(makeCatalog(), { notice: '今週は郵送のみ' });

describe('お知らせと案内文', () => {
  it('シナリオ: お知らせと案内文が出る', () => {
    setup({
      catalog: withSettings(makeCatalog(), { notice: '今週は郵送のみ', guide: '1行目\n2行目' }),
    });
    expect(screen.getByText('今週は郵送のみ')).toBeTruthy();
    press('ご注文の前に');
    expect(screen.getByText(/1行目/).textContent).toBe('1行目\n2行目');
  });

  it('シナリオ: 案内文は初めは閉じている', () => {
    setup({ catalog: withSettings(makeCatalog(), { guide: '焙煎してからお届けします。' }) });
    expect(screen.queryByText('焙煎してからお届けします。')).toBeNull();
    expect(button('ご注文の前に').getAttribute('aria-expanded')).toBe('false');
    press('ご注文の前に');
    expect(screen.getByText('焙煎してからお届けします。')).toBeTruthy();
    expect(button('ご注文の前に').getAttribute('aria-expanded')).toBe('true');
  });

  it('シナリオ: お知らせが空なら、お知らせは出ない', () => {
    for (const empty of ['', ' 　\n']) {
      setup({ catalog: withSettings(makeCatalog(), { notice: empty, guide: empty }) });
      expect(screen.queryByRole('region', { name: 'お知らせ' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'ご注文の前に' })).toBeNull();
      cleanup();
    }
  });
});

describe('画面の高さ', () => {
  it('シナリオ: 画面の高さが低いときは、タグラインを隠し、お知らせを1行にする', () => {
    stubHeight(591);
    setup({ catalog: withNotice() });
    expect(screen.queryByText(TAGLINE)).toBeNull();
    const notice = button('今週は郵送のみ');
    expect(notice.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(notice);
    expect(button('今週は郵送のみ').getAttribute('aria-expanded')).toBe('true');
  });

  it('シナリオ: 画面の高さが十分なときは、タグラインとお知らせの全文が出る', () => {
    for (const height of [592, 0]) {
      stubHeight(height);
      setup({ catalog: withNotice() });
      expect(screen.getByText(TAGLINE)).toBeTruthy();
      expect(screen.getByText('今週は郵送のみ')).toBeTruthy();
      expect(screen.queryByRole('button', { name: '今週は郵送のみ' })).toBeNull();
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it('根の要素の大きさで判断し、大きさが変わったら判断し直す。window の高さは使わない', () => {
    const resize = stubHeight(592);
    setup({ catalog: withNotice() });
    vi.stubGlobal('innerHeight', 300);
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(screen.getByText(TAGLINE)).toBeTruthy();
    resize(591);
    expect(screen.queryByText(TAGLINE)).toBeNull();
    resize(592);
    expect(screen.getByText(TAGLINE)).toBeTruthy();
  });
});

describe('絞り込み', () => {
  it('シナリオ: 絞り込みを選ぶと、条件に合う豆だけが出る', () => {
    setup();
    expect(screen.queryByRole('button', { name: '深め' })).toBeNull();
    press('絞り込み');
    press('深め');
    expect(button('深め').getAttribute('aria-pressed')).toBe('true');
    expect(names()).toEqual(['ケニア']);
    // 閉じても、選んでいる候補の名前がボタンに出る
    press(/^絞り込み（深め）/);
    expect(screen.queryByRole('button', { name: '深め' })).toBeNull();
    expect(button('絞り込み（深め）').getAttribute('aria-expanded')).toBe('false');
    press('絞り込みを解除');
    expect(names().length).toBe(4);
  });

  it('シナリオ: 絞り込みの結果が0件のときは、その旨が出る', () => {
    setup();
    press('絞り込み');
    press('お気に入り');
    expect(names()).toEqual([]);
    expect(screen.getByText('条件に合う豆は0件です')).toBeTruthy();
    press('絞り込みを解除');
    expect(names().length).toBe(4);
  });

  it('豆が1つもないメニューは、絞り込みに触れずに豆がないことを出す', () => {
    setup({ catalog: makeCatalog({ products: [] }) });
    expect(screen.getByText('今は注文できる豆がありません')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /絞り込み/ })).toBeNull();
  });
});

describe('並べ替え', () => {
  it('シナリオ: 並べ替えを選ぶと、豆の順が変わる', () => {
    setup();
    fireEvent.change(screen.getByRole('combobox', { name: '並べ替え' }), {
      target: { value: '1' },
    });
    expect(names()).toEqual(['グアテマラ', 'ブラジル', 'コロンビア', 'ケニア']);
    expect(screen.queryByRole('heading', { name: 'STANDARD' })).toBeNull();
    expect(card('ケニア').getByText('STANDARD')).toBeTruthy();
  });

  it('候補が1つ以下なら出さない', () => {
    setup({ catalog: makeCatalog({ sorts: makeCatalog().sorts.slice(0, 1) }) });
    expect(screen.queryByRole('combobox', { name: '並べ替え' })).toBeNull();
  });
});
