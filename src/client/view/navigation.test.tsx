// #34 ブラウザの「戻る」と、モックのメニューの描画。
// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/preact';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Catalog } from '../../shared/types';
import type { BackNavigation } from '../state/back-navigation';
import { createMemoryClientStorage } from '../state/storage';
import { AppRoot } from './AppRoot';
import {
  card,
  flush,
  fakeApi,
  goToOrder,
  openSheet,
  pick,
  press,
  setup,
  typeName,
  submit,
} from './testing/app-harness';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function fakeNavigation() {
  const depths: number[] = [];
  let listener: ((depth: number) => void) | null = null;
  const navigation: BackNavigation = {
    sync: (depth) => {
      depths.push(depth);
    },
    subscribe: (onBack) => {
      listener = onBack;
      return () => {
        listener = null;
      };
    },
  };
  return {
    navigation,
    last: () => depths[depths.length - 1],
    back: (depth: number) => act(() => listener?.(depth)),
  };
}

describe('戻る', () => {
  it('シートを閉じ、選んだ豆は残る', () => {
    const nav = fakeNavigation();
    setup({ backNavigation: nav.navigation });
    openSheet('ケニア');
    expect(nav.last()).toBe(1);
    screen.getByRole('radio', { name: '200g' }).click();
    nav.back(0);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(card('ケニア').getByRole('button', { name: '200g を選択中' })).toBeTruthy();
    expect(nav.last()).toBe(0);
  });

  it('注文の画面からメニューに戻る。シートを重ねていれば、先にシートを閉じる', () => {
    const nav = fakeNavigation();
    setup({ backNavigation: nav.navigation });
    pick('ケニア', 200);
    goToOrder();
    expect(nav.last()).toBe(1);
    press('変更');
    expect(nav.last()).toBe(2);
    nav.back(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'お名前' })).toBeTruthy();
    nav.back(0);
    expect(screen.queryByRole('textbox', { name: 'お名前' })).toBeNull();
    expect(card('ケニア')).toBeTruthy();
  });

  it('送信中は注文の画面のままにする', () => {
    const nav = fakeNavigation();
    setup({ backNavigation: nav.navigation, placeOrder: () => new Promise(() => {}) });
    pick('ケニア', 200);
    goToOrder();
    typeName('岡本');
    act(() => submit());
    nav.back(0);
    expect(screen.getByRole('textbox', { name: 'お名前' })).toBeTruthy();
    expect(nav.last()).toBe(1);
  });

  it('完了の画面からメニューに戻る', async () => {
    const nav = fakeNavigation();
    setup({ backNavigation: nav.navigation });
    pick('ケニア', 200);
    goToOrder();
    typeName('岡本');
    submit();
    await flush();
    expect(nav.last()).toBe(1);
    nav.back(0);
    expect(card('ケニア')).toBeTruthy();
  });

  it('backNavigation を渡さなければ history を呼ばない', () => {
    const spies = [
      vi.spyOn(window.history, 'pushState'),
      vi.spyOn(window.history, 'replaceState'),
      vi.spyOn(window.history, 'go'),
    ];
    setup();
    pick('ケニア', 200);
    goToOrder();
    press('メニューに戻る');
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});

describe('モックのメニュー', () => {
  const dir = resolve(import.meta.dirname, '../../../mock/variants');
  const load = (file: string): Catalog => {
    const json = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    return (json.catalog ?? json) as Catalog;
  };
  const draw = (catalog: Catalog) =>
    render(
      <AppRoot
        catalog={catalog}
        systemVersion="1.3.0"
        api={fakeApi(catalog).api}
        storage={createMemoryClientStorage()}
      />,
    );

  it.each(readdirSync(dir).filter((f) => f.endsWith('.json')))('%s を描ける', (file) => {
    const catalog = load(file);
    draw(catalog);
    if (!catalog.settings.accepting) return;
    expect(screen.queryAllByRole('article').length).toBe(catalog.products.length);
    for (const p of catalog.products) {
      openSheet(p.name.trim());
      expect(screen.getByRole('dialog')).toBeTruthy();
      press('閉じる');
    }
  });

  it('段階の数 3 と 10 を描ける', () => {
    const catalog = load('scale-levels.json');
    const { container } = draw(catalog);
    const levels = new Set(
      [...container.querySelectorAll('[role="img"]')].map(
        (e) => e.querySelectorAll('[data-mark]').length,
      ),
    );
    openSheet(catalog.products[0]!.name.trim());
    for (const e of screen.getByRole('dialog').querySelectorAll('[role="img"]')) {
      levels.add(e.querySelectorAll('[data-mark]').length);
    }
    expect(levels.has(3)).toBe(true);
    expect(levels.has(10)).toBe(true);
  });
});
