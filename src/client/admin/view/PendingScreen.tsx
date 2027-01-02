// まだ作っていない画面。編集の画面は T5-5（#63）、集計とシステム更新は T5-6（#64）、プレビューは T5-7（#107）が置き換える。
import { Screen, TitleBar } from './parts';
import type { EditorPlace, EditTarget, Navigation } from './routes';

export function PendingScreen(props: {
  place: EditorPlace;
  target: EditTarget | null;
  nav: Navigation;
}) {
  const { place, target, nav } = props;
  return (
    <Screen
      header={<TitleBar title={'part' in place ? place.part : place.screen} onBack={nav.back} />}
    >
      {target?.name ? <h2 class="admin__section-title">{target.name}</h2> : null}
      <p class="admin__empty">準備中</p>
    </Screen>
  );
}
