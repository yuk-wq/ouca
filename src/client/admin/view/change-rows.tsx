// 変更点と誤りの一覧。変更内容の確認と、公開前のプレビューで使う。
import type { AdminSection, Destination } from '../../../shared/admin-destinations';
import type { ConfirmRow } from '../domain/change-texts';
import { Section } from './parts';
import type { Navigation } from './routes';

const SECTIONS: readonly AdminSection[] = ['商品管理', '注文管理'];

export const ErrorLead = ({ count }: { count: number }) => (
  <p class="admin__lead admin__danger">公開できません。誤りが{count}件あります。</p>
);

/** counted は、区分の見出しに件数を出すか。 */
export function ChangeSections(props: {
  rows: readonly ConfirmRow[];
  counted?: boolean;
  disabled?: boolean;
  nav: Navigation;
}) {
  return (
    <>
      {SECTIONS.map((name) => {
        const inSection = props.rows.filter((r) => r.section === name);
        if (inSection.length === 0) return null;
        return (
          <Section key={name} name={name} count={props.counted ? inSection.length : undefined}>
            {inSection.map((row, i) => (
              <ChangeRowView
                key={i}
                row={row}
                disabled={props.disabled ?? false}
                onOpen={(place) => props.nav.open({ name: 'editor', place, target: row.target })}
              />
            ))}
          </Section>
        );
      })}
    </>
  );
}

/** 直す画面がない行は、押せない行にする。 */
function ChangeRowView(props: {
  row: ConfirmRow;
  disabled: boolean;
  onOpen: (place: Destination) => void;
}) {
  const { destination, title, lines } = props.row;
  const body = (
    <>
      <span class="admin__row-title">{title}</span>
      {lines.map((line, i) => (
        <span key={i} class={line.danger ? 'admin__meta admin__danger' : 'admin__meta'}>
          {line.text}
          {line.after === undefined ? null : <strong>{line.after}</strong>}
        </span>
      ))}
    </>
  );
  return destination ? (
    <button
      type="button"
      class="admin__row admin__row--link"
      disabled={props.disabled}
      onClick={() => props.onOpen(destination)}
    >
      {body}
    </button>
  ) : (
    <div class="admin__row">{body}</div>
  );
}
