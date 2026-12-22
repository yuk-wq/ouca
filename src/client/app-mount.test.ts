// #33 バージョンごとの画面の入口（mountApp）の描画と破棄のテスト。
// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type { Catalog } from '../shared/types';
import { mountApp } from './app-mount';
import catalogJson from '../../mock/catalog.json';

const sampleCatalog = catalogJson as Catalog;

describe('mountApp', () => {
  it('渡されたメニューとシステムのバージョンを描画し、unmount で container を空にする', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    try {
      const mounted = mountApp(container, {
        catalog: sampleCatalog,
        systemVersion: '1.3.0',
        apiUrl: 'https://example.com/exec',
      });

      expect(container.textContent).toContain(sampleCatalog.products[0]!.name);
      expect(container.textContent).toContain('v1.3.0');

      mounted.unmount();
      expect(container.innerHTML).toBe('');
    } finally {
      container.remove();
    }
  });
});
