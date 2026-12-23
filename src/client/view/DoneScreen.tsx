// 完了の画面と受付停止の画面（app-screens.md §1、§5.2）。
import type { Catalog } from '../../shared/types';
import type { Completed } from '../state/use-order-submit';
import { PageHeader, ShopNotice } from './MenuHeader';
import { MESSAGES, doneGrams, doneTotal, orderNo } from './messages';
import { resolveClosedMessage, resolveText } from './texts';

export function DoneScreen({
  catalog,
  completed,
  onBack,
}: {
  catalog: Catalog;
  completed: Completed;
  onBack: () => void;
}) {
  return (
    <>
      <PageHeader title={MESSAGES.done} />
      <main class="ouca-app__done">
        <p class="ouca-app__card-name">{orderNo(completed.orderNo)}</p>
        <p class="ouca-app__text">{resolveText(catalog.texts, '完了の文')}</p>
        <p>{doneTotal(completed.total)}</p>
        <p>{doneGrams(completed.grams)}</p>
        <button type="button" class="ouca-app__button" onClick={onBack}>
          {MESSAGES.toMenu}
        </button>
      </main>
    </>
  );
}

export function ClosedScreen({ catalog }: { catalog: Catalog }) {
  return (
    <>
      <PageHeader title={resolveText(catalog.texts, '見出し')} />
      <ShopNotice text={catalog.settings.notice} />
      <main>
        <p class="ouca-app__closed">{resolveClosedMessage(catalog.settings.closedMessage)}</p>
      </main>
    </>
  );
}
