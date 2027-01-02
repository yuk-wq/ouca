// アイコンの見本と選択欄。足したアイコンは img で出し、SVG を HTML に埋め込まない（docs/to-be/design.md §4.3）。
import { useEffect } from 'preact/hooks';
import { ADDED_ICON_PREFIX, checkIconImage } from '../../../shared/added-icons';
import type { AddedIconRow } from '../../../shared/types';
import { Screen, Section, TitleBar } from './parts';

/** 画面に出す名前。足したアイコンは、グループの頭を除く。 */
export const iconLabel = (name: string): string =>
  name === ''
    ? 'アイコンなし'
    : name.startsWith(ADDED_ICON_PREFIX)
      ? name.slice(ADDED_ICON_PREFIX.length)
      : name;

/** 形が違う画像は出さない。 */
export const IconImage = ({ image }: { image: string | undefined }) =>
  image !== undefined && checkIconImage(image) === 'ok' ? (
    <img class="admin__icon" src={image} alt="" />
  ) : (
    <span class="admin__icon" />
  );

/** 豆と価格カテゴリの編集の、今のアイコンと「変更」。 */
export function IconField(props: {
  name: string;
  icons: readonly AddedIconRow[];
  error?: string;
  /** 区分の見出しで何の欄か分かるとき。 */
  labelHidden?: boolean;
  onChange: () => void;
}) {
  return (
    <div class="admin__input" data-field="アイコン" data-invalid={Boolean(props.error)}>
      {props.labelHidden ? null : <span class="admin__label">アイコン</span>}
      <div class="admin__with-image">
        <IconImage image={props.icons.find((i) => i.name === props.name)?.image} />
        <span>{iconLabel(props.name)}</span>
        <button
          type="button"
          class="admin__button"
          aria-label="アイコンを変更"
          onClick={props.onChange}
        >
          変更
        </button>
      </div>
      {props.error ? <p class="admin__error">{props.error}</p> : null}
    </div>
  );
}

/** 選ぶと閉じる。アイコンセットの見本は T7-3（#42）が足す。 */
export function IconPicker(props: {
  current: string;
  icons: readonly AddedIconRow[];
  onSelect: (name: string) => void;
  onClose: () => void;
}) {
  useEffect(() => window.scrollTo(0, 0), []);
  const added = new Set(props.icons.map((i) => i.name));
  const others = [...new Set(['', props.current])].filter((name) => !added.has(name));
  const option = (name: string, image?: string) => (
    <button
      key={name}
      type="button"
      class="admin__icon-option"
      aria-pressed={props.current === name}
      onClick={() => props.onSelect(name)}
    >
      {name === '' ? null : <IconImage image={image} />}
      {iconLabel(name)}
    </button>
  );
  return (
    <Screen header={<TitleBar title="アイコンを選択" onBack={props.onClose} close />}>
      <div class="admin__icons">{others.map((name) => option(name))}</div>
      {props.icons.length > 0 ? (
        <Section name="追加">
          <div class="admin__icons" role="group" aria-label="追加">
            {props.icons.map((i) => option(i.name, i.image))}
          </div>
        </Section>
      ) : null}
    </Screen>
  );
}
