// #34 豆カード、項目の表示、ハート、アイコンの部品。
// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, within } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Catalog, ScaleItem } from '../../shared/types';
import { createBrowserClientStorage } from '../state/storage';
import {
  card,
  dialog,
  makeCatalog,
  openSheet,
  press,
  product,
  setup,
  withSettings,
} from './testing/app-harness';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

const marks = (element: HTMLElement) => ({
  all: element.querySelectorAll('[data-mark]').length,
  on: element.querySelectorAll('[data-mark="on"]').length,
});

describe('豆カード', () => {
  it('シナリオ: 豆カードに名前と、カードに出す項目が出る', () => {
    setup();
    const kenya = card('ケニア');
    expect(kenya.getByRole('heading', { name: 'ケニア' })).toBeTruthy();
    expect(kenya.getByRole('img', { name: /焙煎度.*7段階.*6/ })).toBeTruthy();
    expect(kenya.queryByRole('img', { name: /甘味/ })).toBeNull();
  });

  it('シナリオ: 売り切れの豆は選べず、売り切れと表示される', () => {
    const catalog = makeCatalog({
      products: [product('kenya', 'ケニア', { soldOut: true })],
    });
    setup({ catalog });
    expect(card('ケニア').getByText('売り切れ')).toBeTruthy();
    expect(card('ケニア').queryByRole('button', { name: '量を選ぶ' })).toBeNull();

    openSheet('ケニア');
    const radios = dialog().getAllByRole('radio') as HTMLInputElement[];
    expect(radios.length).toBe(5);
    expect(radios.every((r) => r.disabled)).toBe(true);
    expect(dialog().getByText('売り切れです')).toBeTruthy();
    expect(dialog().getByRole('button', { name: /お気に入り/ })).toBeTruthy();
  });

  it('シナリオ: NEW の豆に NEW の表示が出る', () => {
    const catalog = makeCatalog({
      products: [product('kenya', 'ケニア', { isNew: true }), product('brazil', 'ブラジル')],
    });
    setup({ catalog });
    expect(card('ケニア').getByText('NEW')).toBeTruthy();
    expect(card('ブラジル').queryByText('NEW')).toBeNull();
  });

  it('シナリオ: カードに出す有無の項目は、値が有の豆にだけバッジで出る', () => {
    const base = makeCatalog();
    const catalog: Catalog = {
      ...base,
      items: [
        ...base.items,
        { id: 'i00000009', name: '限定', kind: 'flag', onCard: true, onDetail: true },
      ],
      products: [
        product('kenya', 'ケニア', { isNew: true, values: { 限定: true } }),
        product('brazil', 'ブラジル', { values: { 限定: false } }),
      ],
    };
    setup({ catalog });
    const badges = within(card('ケニア').getByRole('list', { name: 'バッジ' }))
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(badges).toEqual(['NEW', '限定']);
    expect(card('ブラジル').queryByText('限定')).toBeNull();

    openSheet('ブラジル');
    expect(dialog().getByText('限定')).toBeTruthy();
    expect(dialog().getByText('なし')).toBeTruthy();
  });

  it('おすすめ順はカテゴリの見出し、ほかの並びはカードにカテゴリの名前を出す', () => {
    setup();
    expect(screen.getByRole('heading', { name: 'STANDARD' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'DECAF カフェインレス' })).toBeNull();
    expect(card('ケニア').queryByText('STANDARD')).toBeNull();
    expect(card('ケニア').getByText('100g ¥500')).toBeTruthy();
  });
});

describe('項目の表示', () => {
  it.each([
    ['dots', 3, 1],
    ['dots', 7, 7],
    ['beans', 5, 3],
    ['bar', 10, 10],
    ['dots', 5, null],
  ] as const)(
    'シナリオアウトライン: 段階評価の項目の表示は段階の数が変わっても描ける: %s %i段階の%s',
    (display, levels, value) => {
      const item: ScaleItem = {
        id: 'i00000009',
        name: '深さ',
        kind: 'scale',
        levels,
        ends: ['弱', '強'],
        display,
        onCard: true,
        onDetail: true,
        bands: [],
      };
      const catalog = makeCatalog({
        items: [item],
        filters: [],
        sorts: [],
        products: [product('kenya', 'ケニア', { values: { 深さ: value } })],
      });
      setup({ catalog });
      const scale = card('ケニア').getByRole('img', { name: /深さ/ });
      expect(scale.getAttribute('aria-label')).toContain(`${levels}段階`);
      expect(marks(scale)).toEqual({ all: levels, on: value ?? 0 });
      expect(card('ケニア').getByText('弱')).toBeTruthy();
      expect(card('ケニア').getByText('強')).toBeTruthy();
    },
  );

  it('シナリオ: 選択式の項目はチップで出る', () => {
    const catalog = makeCatalog({
      products: [product('kenya', 'ケニア', { values: { タグ: ['ベリー', 'ナッツ'] } })],
    });
    setup({ catalog });
    openSheet('ケニア');
    const chips = within(dialog().getByRole('list', { name: 'タグ' })).getAllByRole('listitem');
    expect(chips.map((c) => c.textContent)).toEqual(['ベリー', 'ナッツ']);
  });

  // #259
  it('豆のタグは、カードと詳細で、項目「タグ」のブロックのチップで出る。タグのない豆には出ない', () => {
    const catalog = makeCatalog({
      products: [
        product('kenya', 'ケニア', { values: { タグ: ['ベリー', 'ナッツ'] } }),
        product('brazil', 'ブラジル', { values: { タグ: [] } }),
      ],
    });
    setup({ catalog });
    const chips = (at: ReturnType<typeof card>) =>
      at.getAllByRole('list', { name: 'タグ' }).map((list) => list.textContent);
    expect(chips(card('ケニア'))).toEqual(['ベリーナッツ']);
    expect(card('ブラジル').queryByText('タグ')).toBeNull();
    openSheet('ケニア');
    expect(chips(dialog())).toEqual(['ベリーナッツ']);
  });

  it('カードに出さない設定にした項目「タグ」は、詳細だけに出る', () => {
    const base = makeCatalog();
    setup({
      catalog: {
        ...base,
        items: base.items.map((i) => (i.name === 'タグ' ? { ...i, onCard: false } : i)),
        products: [product('kenya', 'ケニア', { values: { タグ: ['ベリー'] } })],
      },
    });
    expect(card('ケニア').queryByText('ベリー')).toBeNull();
    openSheet('ケニア');
    expect(dialog().getByText('ベリー')).toBeTruthy();
  });

  it('シナリオ: 同じグループの名前の段階評価の項目は、1つのブロックで並ぶ', () => {
    setup();
    openSheet('ケニア');
    const group = within(dialog().getByRole('group', { name: '味のバランス' }));
    expect(group.getByRole('heading', { name: '味のバランス' })).toBeTruthy();
    expect(group.getAllByRole('img').length).toBe(4);
  });
});

describe('ハート', () => {
  const heart = () => card('ケニア').getByRole('button', { name: /お気に入り/ });

  it('シナリオ: ハートを押すとお気に入りになり、開き直しても残る', () => {
    setup({ storage: createBrowserClientStorage() });
    expect(heart().getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(heart());
    expect(heart().getAttribute('aria-pressed')).toBe('true');
    expect(JSON.parse(window.localStorage.getItem('ouca:favorites')!)).toEqual(['kenya']);
    cleanup();
    setup({ storage: createBrowserClientStorage() });
    expect(heart().getAttribute('aria-pressed')).toBe('true');
  });

  it('シナリオ: localStorage が使えなくてもハートを押せる', () => {
    vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    setup({ storage: createBrowserClientStorage() });
    press(/お気に入り（ケニア）/);
    expect(heart().getAttribute('aria-pressed')).toBe('true');
    openSheet('ケニア');
    expect(
      dialog()
        .getByRole('button', { name: /お気に入り/ })
        .getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('シナリオ: お気に入りを使わない設定なら、ハートが出ない', () => {
    setup({ catalog: withSettings(makeCatalog(), { favoritesEnabled: false }) });
    expect(card('ケニア').queryByRole('button', { name: /お気に入り/ })).toBeNull();
    openSheet('ケニア');
    expect(dialog().queryByRole('button', { name: /お気に入り/ })).toBeNull();
  });
});

describe('アイコン', () => {
  it('シナリオ: 足したアイコンは img で出し、形が違う画像は出さない', () => {
    const image = 'data:image/png;base64,iVBORw0KGgo=';
    const base = makeCatalog();
    const catalog: Catalog = {
      ...base,
      categories: [
        { ...base.categories[0]!, icon: '追加_よい' },
        { ...base.categories[1]!, icon: '追加_悪い' },
      ],
      products: [
        product('kenya', 'ケニア', { icon: '追加_よい' }),
        product('brazil', 'ブラジル', { icon: '追加_悪い', category: 'SPECIAL' }),
      ],
      addedIcons: { 追加_よい: image, 追加_悪い: 'data:text/html;base64,PHNjcmlwdD4=' },
    };
    const { container } = setup({ catalog });
    const images = [...container.querySelectorAll('img')];
    expect(images.map((i) => i.getAttribute('src'))).toEqual([image, image]);
    expect(card('ケニア').queryByRole('img', { name: '既定のアイコン' })).toBeNull();
    expect(card('ブラジル').getByRole('img', { name: '既定のアイコン' })).toBeTruthy();
    expect(container.querySelector('svg')).toBeNull();
  });
});
