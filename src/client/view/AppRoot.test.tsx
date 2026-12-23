// #33 画面の根の部品（AppRoot）の振る舞い・文言・プレビュー対応のテスト。
// @vitest-environment happy-dom
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Catalog } from '../../shared/types';
import { createMockApi } from '../api/mock';
import { createMemoryClientStorage } from '../state/storage';
import { AppRoot } from './AppRoot';
import { DEFAULT_CLOSED_MESSAGE, DEFAULT_TEXTS } from './texts';
import catalogJson from '../../../mock/catalog.json';

const baseCatalog = catalogJson as Catalog;

function makeCatalog(overrides: Partial<Catalog> = {}): Catalog {
  return {
    ...baseCatalog,
    ...overrides,
    settings: {
      ...baseCatalog.settings,
      ...(overrides.settings ?? {}),
    },
    texts: overrides.texts ?? { ...baseCatalog.texts },
  };
}

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...collectSourceFiles(full));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

afterEach(() => {
  cleanup();
});

describe('AppRoot', () => {
  it('シナリオ: 渡された応答でメニューの画面が出る', () => {
    const catalog = makeCatalog();
    const api = createMockApi({ catalog, systemVersion: '1.3.0' });

    render(
      <AppRoot
        catalog={catalog}
        systemVersion="1.3.0"
        api={api}
        storage={createMemoryClientStorage()}
      />,
    );

    for (const product of catalog.products) {
      expect(screen.getByText(product.name)).toBeTruthy();
    }
    fireEvent.click(screen.getAllByRole('button', { name: '量を選ぶ' })[0]!);
    fireEvent.click(screen.getByRole('radio', { name: '100g' }));
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }));
    fireEvent.click(screen.getByRole('button', { name: '注文へ進む' }));
    expect(screen.getByText(catalog.texts['注文フォームの見出し']!)).toBeTruthy();
  });

  it('シナリオ: 受付中がオフなら、見出し、お知らせ、受付停止の文言だけの画面が出る', () => {
    const catalog = makeCatalog({
      settings: {
        ...baseCatalog.settings,
        accepting: false,
        notice: '来週再開します',
        closedMessage: 'ただいま受付を停止しています。',
      },
    });
    const api = createMockApi({ catalog, systemVersion: '1.3.0' });

    render(<AppRoot catalog={catalog} systemVersion="1.3.0" api={api} />);

    expect(screen.getByText(catalog.texts['見出し']!)).toBeTruthy();
    expect(screen.getByText('来週再開します')).toBeTruthy();
    expect(screen.getByText('ただいま受付を停止しています。')).toBeTruthy();
    expect(screen.queryByText(catalog.products[0]!.name)).toBeNull();
    expect(screen.queryByText(catalog.texts['注文フォームの見出し']!)).toBeNull();
    expect(screen.queryByText(catalog.texts['注文ボタン']!)).toBeNull();

    // 受付停止の文言が空文字・半角空白・全角空白なら既定の文言が出る
    for (const emptyValue of ['', ' ', '　']) {
      cleanup();
      const emptyClosed = makeCatalog({
        settings: { ...baseCatalog.settings, accepting: false, closedMessage: emptyValue },
      });
      render(<AppRoot catalog={emptyClosed} systemVersion="1.3.0" api={api} />);
      expect(screen.getByText(DEFAULT_CLOSED_MESSAGE)).toBeTruthy();
    }
  });

  it('シナリオ: 文言タブの文言が差し込まれる', () => {
    const catalog = makeCatalog({
      texts: { ...baseCatalog.texts, 見出し: '今週の豆' },
    });
    const api = createMockApi({ catalog, systemVersion: '1.3.0' });

    render(<AppRoot catalog={catalog} systemVersion="1.3.0" api={api} />);

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('今週の豆');
  });

  it('シナリオ: 文言が空なら既定の文言が使われる', () => {
    const api = createMockApi({ catalog: makeCatalog(), systemVersion: '1.3.0' });

    // 行がない場合
    const missingTexts = { ...baseCatalog.texts };
    delete missingTexts['見出し'];
    render(
      <AppRoot catalog={makeCatalog({ texts: missingTexts })} systemVersion="1.3.0" api={api} />,
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(DEFAULT_TEXTS['見出し']);

    // 空文字・半角空白・全角空白の場合
    for (const emptyValue of ['', ' ', '　']) {
      cleanup();
      render(
        <AppRoot
          catalog={makeCatalog({ texts: { ...baseCatalog.texts, 見出し: emptyValue } })}
          systemVersion="1.3.0"
          api={api}
        />,
      );
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(DEFAULT_TEXTS['見出し']);
    }
  });

  it('シナリオ: 文言に HTML の記号が含まれても、文字のまま出る', () => {
    const catalog = makeCatalog({
      texts: { ...baseCatalog.texts, 見出し: '<b>今週</b>' },
    });
    const api = createMockApi({ catalog, systemVersion: '1.3.0' });

    const { container } = render(<AppRoot catalog={catalog} systemVersion="1.3.0" api={api} />);

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('<b>今週</b>');
    expect(container.querySelector('b')).toBeNull();
  });

  it('シナリオ: システムのバージョンが画面の隅に出る', () => {
    const catalog = makeCatalog();
    const api = createMockApi({ catalog, systemVersion: '1.3.0' });

    render(<AppRoot catalog={catalog} systemVersion="1.3.0" api={api} />);

    expect(screen.getByText('v1.3.0')).toBeTruthy();
  });

  it('公開前のプレビュー用に根の要素・内部スクロール・メモリ保存・スコープ付き CSS を持つ', () => {
    const localGet = vi.spyOn(window.localStorage, 'getItem');
    const localSet = vi.spyOn(window.localStorage, 'setItem');
    const storage = createMemoryClientStorage();
    storage.setFavorites(['b7k2m9q4x']);
    expect(storage.getFavorites()).toEqual(['b7k2m9q4x']);
    expect(localGet).not.toHaveBeenCalled();
    expect(localSet).not.toHaveBeenCalled();

    const catalog = makeCatalog();
    const api = createMockApi({ catalog, systemVersion: '1.3.0' });
    const { container } = render(
      <AppRoot catalog={catalog} systemVersion="1.3.0" api={api} storage={storage} />,
    );
    expect(container.querySelector('.ouca-app')).not.toBeNull();
    expect(container.querySelector('.ouca-app__scroll')).not.toBeNull();
    expect(container.querySelector('.ouca-app__overlay')).not.toBeNull();

    // app.css のすべてのセレクタが .ouca-app 配下に閉じ込められている
    const css = readFileSync(resolve(import.meta.dirname, 'app.css'), 'utf8');
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = [...stripped.matchAll(/([^{}@]+)\{/g)].map((m) => m[1]!.trim());
    expect(selectors.length).toBeGreaterThan(0);
    for (const group of selectors) {
      for (const sel of group.split(',').map((s) => s.trim())) {
        if (!sel) continue;
        expect(sel.startsWith('.ouca-app'), `スコープ外のセレクタ: ${sel}`).toBe(true);
      }
    }

    // src/client/ 内で dangerouslySetInnerHTML を使っていない
    const clientDir = resolve(import.meta.dirname, '..');
    for (const file of collectSourceFiles(clientDir)) {
      const text = readFileSync(file, 'utf8');
      expect(text.includes('dangerouslySetInnerHTML'), file).toBe(false);
    }
  });
});
