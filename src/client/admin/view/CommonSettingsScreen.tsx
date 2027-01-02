// 商品の共通設定のトップと、中の画面の振り分け（docs/to-be/admin-requirements.md §5.4）。
import type { Destination } from '../../../shared/admin-destinations';
import type { ScreenProps } from './AdminRoot';
import { CategoryPart } from './CategoryPart';
import { isChoice, optionsOf, useCatalogRows } from './catalog-rows';
import { IconPart } from './IconPart';
import { ItemPart } from './ItemPart';
import { LinkRow, UnpublishedNotice } from './list-parts';
import { OptionPart } from './OptionPart';
import { Loading, LoadFailure, Screen, TitleBar } from './parts';
import type { EditTarget } from './routes';

type PartName = Extract<Destination, { screen: '商品の共通設定' }>['part'];
export type PartProps = ScreenProps & { target: EditTarget | null };

export function CommonSettingsScreen({ part, ...props }: PartProps & { part: PartName | null }) {
  switch (part) {
    case '価格カテゴリ':
      return <CategoryPart {...props} />;
    case '項目':
      return <ItemPart {...props} />;
    case '項目の候補':
      return <OptionPart {...props} />;
    case 'アイコン':
      return <IconPart {...props} />;
    case null:
      return <CommonSettingsTop {...props} />;
  }
}

export function CommonSettingsTop({ api, nav }: ScreenProps) {
  const { state, reload } = useCatalogRows(api, true);
  const rows = state.kind === 'ready' ? state.data : null;
  const open = (part: PartName, target: EditTarget | null = null) =>
    nav.open({ name: 'editor', place: { screen: '商品の共通設定', part }, target });
  const names = (list: readonly { name: string }[]) =>
    list.map((r) => r.name).join('、') || '未登録';
  return (
    <Screen
      header={<TitleBar title="商品の共通設定" onBack={nav.back} />}
      footer={<UnpublishedNotice state={rows} nav={nav} />}
    >
      {state.kind === 'loading' ? <Loading /> : null}
      {state.kind === 'failed' ? <LoadFailure failure={state.failure} onReload={reload} /> : null}
      {rows ? (
        <>
          <LinkRow
            row={{ name: '価格カテゴリ', note: names(rows.categories) }}
            onOpen={() => open('価格カテゴリ')}
          />
          <LinkRow
            row={{ name: '豆の項目', note: names(rows.items) }}
            onOpen={() => open('項目')}
          />
          {rows.items.filter(isChoice).map((item) => (
            <LinkRow
              key={item.id}
              row={{
                name: `${item.name}の候補`,
                note: optionsOf(rows, item).join('、') || '未登録',
              }}
              onOpen={() => open('項目の候補', { rowId: item.id, name: item.name })}
            />
          ))}
          <LinkRow
            row={{ name: 'アイコン', note: `${rows.icons.length}件` }}
            onOpen={() => open('アイコン')}
          />
        </>
      ) : null}
    </Screen>
  );
}
