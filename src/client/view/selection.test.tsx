// #34 量の選択、シート、合計バー。
// @vitest-environment happy-dom
import { cleanup, fireEvent, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import type { Catalog } from '../../shared/types';
import {
  button,
  card,
  chooseRadio,
  closeSheet,
  dialog,
  goToOrder,
  makeCatalog,
  openSheet,
  pick,
  press,
  setup,
  totalBar,
} from './testing/app-harness';

afterEach(() => {
  cleanup();
});

const enabledAmounts = () =>
  (dialog().getAllByRole('radio') as HTMLInputElement[])
    .filter((r) => !r.disabled)
    .map((r) => r.closest('label')!.textContent);

const reasonOf = (radio: HTMLElement) =>
  document.getElementById(radio.getAttribute('aria-describedby') ?? '')?.textContent;

const withChoices = (): Catalog =>
  makeCatalog({
    orderChoices: [
      {
        name: '挽き方',
        values: [
          { id: 'o00000001', value: '豆のまま', fee: 0 },
          { id: 'o00000002', value: '中挽き', fee: 50 },
        ],
      },
    ],
  });

const withDelivery = (fee: number, freeShippingFrom: number | null): Catalog =>
  makeCatalog({
    deliveries: [
      { id: 'd00000001', name: '郵送', fee, freeShippingFrom, description: '住所は後で伺います' },
    ],
  });

/** ケニアの 200g を 2500円にする。 */
const withBeans2500 = (catalog: Catalog): Catalog => ({
  ...catalog,
  products: catalog.products.map((p) => (p.id === 'kenya' ? { ...p, price100g: 1250 } : p)),
});

describe('量の選択', () => {
  it.each([
    ['何も選んでいない', [], ['100g', '150g', '200g', '250g', '300g']],
    ['合計 350g（200g と 150g）', [200, 150], ['100g']],
    ['合計 400g（200g と 200g）', [200, 200], []],
  ] as const)(
    'シナリオアウトライン: 量の選択肢と、選べない量の理由: %s',
    (_label, chosen, available) => {
      setup();
      chosen.forEach((grams, i) => pick(['ケニア', 'ブラジル'][i]!, grams));
      openSheet('コロンビア');
      expect(enabledAmounts()).toEqual(available);
      const disabled = (dialog().getAllByRole('radio') as HTMLInputElement[]).filter(
        (r) => r.disabled,
      );
      expect(disabled.length).toBe(5 - available.length);
      for (const radio of disabled) {
        expect(reasonOf(radio)).toBe('合計450gまでのため選べない量があります');
      }
    },
  );

  it('シナリオ: 種類数が上限ちょうどのとき、ほかの豆は選べない', () => {
    setup();
    pick('ケニア', 100);
    pick('ブラジル', 100);
    pick('コロンビア', 100);
    openSheet('グアテマラ');
    expect(enabledAmounts()).toEqual([]);
    expect(reasonOf(dialog().getAllByRole('radio')[0]!)).toBe(
      '選べるのは3種類までです。ほかの豆を外すと選べます',
    );
    closeSheet();
    openSheet('ケニア');
    expect(enabledAmounts()).toEqual(['100g', '150g', '200g', '250g']);
    fireEvent.click(dialog().getByRole('radio', { name: '200g' }));
    closeSheet();
    expect(card('ケニア').getByRole('button', { name: '200g を選択中' })).toBeTruthy();
  });

  it('選ぶのをやめると豆が外れる。小計はシートに出る', () => {
    setup();
    openSheet('ケニア');
    expect(dialog().queryByRole('button', { name: '選ぶのをやめる' })).toBeNull();
    fireEvent.click(dialog().getByRole('radio', { name: '200g' }));
    expect(dialog().getByText('小計 ¥1,000')).toBeTruthy();
    fireEvent.click(dialog().getByRole('button', { name: '選ぶのをやめる' }));
    expect(totalBar().textContent).toContain('豆を選んでください');
    expect(button('注文へ進む')).toHaveProperty('disabled', true);
  });
});

describe('合計バー', () => {
  it('シナリオ: 量を選ぶと合計バーが更新される', () => {
    setup();
    pick('ケニア', 200);
    const text = totalBar().textContent;
    for (const part of ['1種類', '豆代 ¥1,000', '送料 ¥0', '合計 ¥1,000', '200g']) {
      expect(text).toContain(part);
    }
    expect(text).toContain('あと2種類、250gまで選べます');
  });

  it('もう1種類も足せないときは、上限いっぱいと出す', () => {
    setup();
    pick('ケニア', 200);
    pick('ブラジル', 200);
    expect(totalBar().textContent).toContain('上限いっぱいです');
  });

  it('シナリオ: 料金のかかる受け取り方法のとき、送料込みの100gあたりが出る', () => {
    setup();
    pick('ケニア', 200);
    goToOrder();
    chooseRadio(/郵送/);
    expect(totalBar().textContent).toContain('送料込みの100gあたり約¥650');
  });

  it('シナリオ: 送料がかからない受け取り方法のとき、送料込みの100gあたりは出ない', () => {
    setup();
    pick('ケニア', 200);
    goToOrder();
    chooseRadio(/郵送/);
    chooseRadio(/手渡し/);
    expect(totalBar().textContent).not.toContain('送料込みの100gあたり');
  });

  it('シナリオ: 送料が 0 のとき、送料込みの100gあたりを出さない', () => {
    setup({ catalog: withDelivery(300, 1000) });
    pick('ケニア', 200);
    expect(totalBar().textContent).toContain('送料 ¥0');
    expect(totalBar().textContent).not.toContain('送料込みの100gあたり');
  });

  it('シナリオ: 合計バーに送料無料までの残りの金額が出る', () => {
    setup({ catalog: withBeans2500(withDelivery(300, 3000)) });
    pick('ケニア', 200);
    expect(totalBar().textContent).toContain('豆代 ¥2,500');
    expect(totalBar().textContent).toContain('あと¥500で送料無料になります');
    // 豆代 3000円ちょうど
    pick('コロンビア', 100);
    expect(totalBar().textContent).toContain('豆代 ¥3,000');
    expect(totalBar().textContent).toContain('送料 ¥0');
    expect(totalBar().textContent).not.toContain('送料無料になります');
  });

  it('シナリオ: 送料無料になる豆代が 0 なら、あと何円は出さない', () => {
    setup({ catalog: withDelivery(0, 0) });
    pick('ケニア', 200);
    expect(totalBar().textContent).toContain('送料 ¥0');
    expect(totalBar().textContent).not.toContain('送料無料になります');
  });

  it('シナリオ: 料金が 0 の受け取り方法では、送料無料になる豆代が入っていても、あと何円は出さない', () => {
    setup({ catalog: withBeans2500(withDelivery(0, 3000)) });
    pick('ケニア', 200);
    expect(totalBar().textContent).toContain('豆代 ¥2,500');
    expect(totalBar().textContent).not.toContain('送料無料になります');
  });

  it('シナリオ: 選んだ豆に、注文時の選択肢が初期値つきで出る', () => {
    setup({ catalog: withChoices() });
    openSheet('ケニア');
    expect(dialog().queryByRole('group', { name: '挽き方' })).toBeNull();
    fireEvent.click(dialog().getByRole('radio', { name: '200g' }));
    expect(dialog().getByRole('radio', { name: '豆のまま' })).toHaveProperty('checked', true);
    expect(dialog().getByRole('radio', { name: '中挽き（+¥50）' })).toHaveProperty(
      'checked',
      false,
    );
  });

  it('シナリオ: 料金のある候補を選ぶと、合計に料金が足される', () => {
    setup({ catalog: withChoices() });
    openSheet('ケニア');
    fireEvent.click(dialog().getByRole('radio', { name: '200g' }));
    fireEvent.click(dialog().getByRole('radio', { name: '中挽き（+¥50）' }));
    closeSheet();
    expect(totalBar().textContent).toContain('合計 ¥1,050');
  });

  it('シナリオ: 送料込みの100gあたりに、選択肢の料金も入る', () => {
    setup({ catalog: withChoices() });
    openSheet('ケニア');
    fireEvent.click(dialog().getByRole('radio', { name: '100g' }));
    fireEvent.click(dialog().getByRole('radio', { name: '中挽き（+¥50）' }));
    closeSheet();
    goToOrder();
    chooseRadio(/郵送/);
    expect(totalBar().textContent).toContain('豆代 ¥550');
    expect(totalBar().textContent).toContain('送料込みの100gあたり約¥850');
  });
});

describe('シート', () => {
  it('フォーカスを移し、閉じたら開いたボタンに戻す。後ろの画面は操作できない', () => {
    setup();
    const opener = card('ケニア').getByRole('button', { name: '量を選ぶ' });
    fireEvent.click(opener);
    const sheet = screen.getByRole('dialog');
    expect(sheet.getAttribute('aria-modal')).toBe('true');
    expect(screen.getByRole('dialog', { name: 'ケニア' })).toBe(sheet);
    expect(document.activeElement).toBe(sheet);
    expect(opener.closest('[inert]')).not.toBeNull();
    fireEvent.click(dialog().getByRole('button', { name: '閉じる' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(opener.closest('[inert]')).toBeNull();
  });

  it('Esc キーと、シートの外を押すと閉じる', () => {
    setup();
    openSheet('ケニア');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();

    openSheet('ケニア');
    fireEvent.click(screen.getByRole('dialog'));
    expect(screen.queryByRole('dialog')).not.toBeNull();
    fireEvent.click(screen.getByRole('dialog').parentElement!);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('画面が変わったらスクロールを先頭に戻し、シートを閉じても位置を変えない', () => {
    const { container } = setup();
    const area = container.querySelector<HTMLElement>('.ouca-app__scroll')!;
    area.scrollTop = 120;
    pick('ケニア', 200);
    expect(area.scrollTop).toBe(120);
    goToOrder();
    expect(area.scrollTop).toBe(0);
    area.scrollTop = 80;
    press('メニューに戻る');
    expect(area.scrollTop).toBe(0);
  });
});
