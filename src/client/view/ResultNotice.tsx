// 注文の結果の知らせ（app-screens.md §5.2、§6）。
import type { Catalog } from '../../shared/types';
import type { Notice } from '../state/use-order-submit';
import { MESSAGES, menuChange, soldOutNames } from './messages';

function linesOf(notice: Notice, catalog: Catalog): string[] {
  switch (notice.kind) {
    case 'message':
      return notice.soldOutNames.length > 0
        ? [notice.message, soldOutNames(notice.soldOutNames)]
        : [notice.message];
    case 'menuChanged':
      return [
        notice.message ?? MESSAGES.menuChanged,
        ...notice.changes.map((c) => menuChange(c, catalog)),
      ];
    case 'outdated':
      return [notice.message];
    case 'unknown':
      return [MESSAGES.unknown];
    case 'notSent':
      return [MESSAGES.notSent];
  }
}

export function ResultNotice({
  notice,
  catalog,
  onClose,
  onReload,
}: {
  notice: Notice;
  catalog: Catalog;
  onClose: () => void;
  onReload: () => void;
}) {
  return (
    <div class="ouca-app__result" role="alert">
      {linesOf(notice, catalog).map((line) => (
        <p key={line} class="ouca-app__text">
          {line}
        </p>
      ))}
      <div class="ouca-app__tool-row">
        {notice.kind === 'outdated' ? (
          <button type="button" class="ouca-app__button" onClick={onReload}>
            {MESSAGES.reload}
          </button>
        ) : null}
        <button type="button" class="ouca-app__button ouca-app__button--sub" onClick={onClose}>
          {MESSAGES.close}
        </button>
      </div>
    </div>
  );
}
