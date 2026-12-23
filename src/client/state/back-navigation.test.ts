// #34 ブラウザの履歴を使う「戻る」の扱い。
// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBrowserBackNavigation } from './back-navigation';

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, '');
});

const pop = (state: unknown) => window.dispatchEvent(new PopStateEvent('popstate', { state }));

function spies() {
  return {
    push: vi.spyOn(window.history, 'pushState').mockImplementation(() => {}),
    go: vi.spyOn(window.history, 'go').mockImplementation(() => {}),
  };
}

describe('createBrowserBackNavigation', () => {
  it('深さが増えたら履歴を足し、減ったら戻す。URL は変えない', () => {
    const { push, go } = spies();
    const nav = createBrowserBackNavigation();
    nav.sync(0);
    nav.sync(1);
    nav.sync(2);
    nav.sync(2);
    expect(push.mock.calls).toEqual([
      [{ oucaDepth: 1 }, ''],
      [{ oucaDepth: 2 }, ''],
    ]);
    nav.sync(0);
    expect(go.mock.calls).toEqual([[-2]]);
  });

  it('popstate の深さを渡し、その深さを今の深さにする。解除の後は渡さない', () => {
    const { push, go } = spies();
    const nav = createBrowserBackNavigation();
    const onBack = vi.fn();
    const unsubscribe = nav.subscribe(onBack);
    nav.sync(2);
    pop({ oucaDepth: 1 });
    pop(null);
    expect(onBack.mock.calls).toEqual([[1], [0]]);
    push.mockClear();
    nav.sync(0);
    expect(go).not.toHaveBeenCalled();
    nav.sync(1);
    expect(push).toHaveBeenCalledTimes(1);
    unsubscribe();
    pop({ oucaDepth: 0 });
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it('読み込み直した後に残った深さは 0 にする', () => {
    window.history.replaceState({ oucaDepth: 1 }, '');
    createBrowserBackNavigation();
    expect(window.history.state).toEqual({ oucaDepth: 0 });
  });
});
