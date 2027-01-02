// 公開前のプレビュー（docs/to-be/design.md §4.6、docs/to-be/admin-requirements.md §5.5）。
// お客さんの画面の部品を、下書きから作ったメニューで描く。
import type { ComponentChildren } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import type { Catalog, ValidationError } from '../../../shared/types';
import { APP_VERSION } from '../../../shared/version';
import type { AppApiClient } from '../../api/types';
import { createMemoryClientStorage } from '../../state/storage';
import { AppRoot } from '../../view/AppRoot';
import '../../view/app.css';
import { attempt } from '../api/attempt';
import { errorRow } from '../domain/change-texts';
import type { ScreenProps } from './AdminRoot';
import { ChangeSections, ErrorLead } from './change-rows';
import { Loading, LoadFailure, Notice, Screen, TitleBar, useLoad } from './parts';

type Content = { errors: ValidationError[] } | { catalog: Catalog };

const refuse = () => Promise.reject(new Error('プレビューでは通信しない'));
const PREVIEW_API: AppApiClient = { getCatalog: refuse, placeOrder: refuse };

export function PreviewScreen({ api, nav }: ScreenProps) {
  const { state, reload } = useLoad(async () => {
    const result = await attempt(api.call('getDraftCatalog', {}));
    if (result.ok) return { ok: true as const, data: { catalog: result.data.catalog } as Content };
    return result.failure.code === 'INVALID'
      ? { ok: true as const, data: { errors: result.failure.errors } as Content }
      : result;
  });
  const title = <TitleBar title="プレビュー" onBack={nav.back} />;
  const content = state.kind === 'ready' ? state.data : null;
  if (content && 'catalog' in content) {
    return <PreviewContent catalog={content.catalog} title={title} />;
  }
  return (
    <Screen header={title}>
      {state.kind === 'loading' ? <Loading /> : null}
      {state.kind === 'failed' ? (
        <LoadFailure failure={state.failure} reloadLabel="再試行" onReload={reload} />
      ) : null}
      {content ? (
        <>
          <ErrorLead count={content.errors.length} />
          <ChangeSections rows={content.errors.map(errorRow)} nav={nav} />
        </>
      ) : null}
    </Screen>
  );
}

function PreviewContent({ catalog, title }: { catalog: Catalog; title: ComponentChildren }) {
  const storage = useMemo(createMemoryClientStorage, []);
  const [asAccepting, setAsAccepting] = useState(false);
  const [orderBlocked, setOrderBlocked] = useState(false);
  const shown = useMemo<Catalog>(
    () =>
      asAccepting ? { ...catalog, settings: { ...catalog.settings, accepting: true } } : catalog,
    [catalog, asAccepting],
  );
  return (
    <Screen
      header={
        <>
          {title}
          <p class="admin__preview-band">
            <span class="admin__badge admin__badge--warning">未公開</span>
            <span>非表示の豆は出ません</span>
          </p>
          {catalog.settings.accepting ? null : (
            <div class="admin__preview-reception">
              <span class="admin__badge">停止中</span>
              <label class="admin__check">
                受付中として見る
                <input
                  type="checkbox"
                  role="switch"
                  class="admin__switch"
                  checked={asAccepting}
                  onChange={(e) => {
                    setAsAccepting(e.currentTarget.checked);
                    setOrderBlocked(false);
                  }}
                />
              </label>
            </div>
          )}
        </>
      }
    >
      <div class="admin__preview">
        {/* 通知は合計バーに重なるので、表示領域の次の操作で消す。注文のボタンは、この後で出し直す */}
        <div class="admin__preview-frame" onClickCapture={() => setOrderBlocked(false)}>
          <AppRoot
            catalog={shown}
            systemVersion={APP_VERSION}
            api={PREVIEW_API}
            storage={storage}
            onOrderBlocked={() => setOrderBlocked(true)}
          />
        </div>
        {orderBlocked ? (
          <div class="admin__preview-notice">
            <Notice
              tone="warning"
              title="プレビューでは注文不可"
              action={{ label: '閉じる', run: () => setOrderBlocked(false) }}
            />
          </div>
        ) : null}
      </div>
    </Screen>
  );
}
