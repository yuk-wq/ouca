// 注文・アプリの設定のトップと、中の画面の振り分け（docs/to-be/admin-requirements.md §5.4）。
import type { ModuleOpMap, UnpublishedState } from '../../../shared/admin-api';
import type { Destination } from '../../../shared/admin-destinations';
import { attempt, type Attempt } from '../api/attempt';
import type { AdminApi } from '../api/types';
import { choiceGroups } from '../domain/ordering';
import type { ScreenProps } from './AdminRoot';
import { DeliveryPart } from './DeliveryPart';
import { LinkRow, UnpublishedNotice } from './list-parts';
import { OrderChoicePart } from './OrderChoicePart';
import { Loading, LoadFailure, Screen, Section, TitleBar, useLoad } from './parts';
import type { EditTarget } from './routes';
import { AmountsPart, GuidePart, NotifyEmailPart } from './setting-parts';

type PartName = Extract<Destination, { screen: '注文・アプリの設定' }>['part'];
export type SettingsPartProps = ScreenProps & { target: EditTarget | null };
type Unpublished = { unpublished: UnpublishedState | null };

/** 内容と、未公開の変更の件数を読む。件数を読めなくても、内容は出す。 */
export async function withUnpublished<T extends object>(
  api: AdminApi,
  read: Promise<Attempt<T>>,
): Promise<Attempt<T & Unpublished>> {
  const [result, count] = await Promise.all([read, attempt(api.call('getUnpublishedCount', {}))]);
  if (!result.ok) return result;
  return { ok: true, data: { ...result.data, unpublished: count.ok ? count.data : null } };
}

export function AppSettingsScreen({
  part,
  ...props
}: SettingsPartProps & { part: PartName | null }) {
  switch (part) {
    case '注文数量':
      return <AmountsPart {...props} />;
    case '受け取り方法':
      return <DeliveryPart {...props} />;
    case '注文時の選択肢':
      return <OrderChoicePart {...props} />;
    case '注文前の案内':
      return <GuidePart {...props} />;
    case '通知メールの送り先':
      return <NotifyEmailPart {...props} />;
    case null:
      return <AppSettingsTop {...props} />;
  }
}

type TopData = ModuleOpMap['getSettings']['data'] & ModuleOpMap['getOrderChoices']['data'];

async function readTop(api: AdminApi): Promise<Attempt<TopData>> {
  const [settings, choices] = await Promise.all([
    attempt(api.call('getSettings', {})),
    attempt(api.call('getOrderChoices', {})),
  ]);
  if (!settings.ok) return settings;
  if (!choices.ok) return choices;
  return { ok: true, data: { ...settings.data, ...choices.data } };
}

const UNSET = '未設定';
const enabledNames = (rows: readonly { name: string; enabled: boolean }[]): string =>
  rows
    .filter((r) => r.enabled)
    .map((r) => r.name)
    .join('、') || UNSET;

function notes({ settings, deliveries, orderChoices }: TopData): Record<PartName, string> {
  const { minGrams, maxGramsPerItem, maxTotalGrams, notifyEmail, guide } = settings;
  const addresses = notifyEmail.split(',').filter((a) => a.trim() !== '').length;
  return {
    注文数量: [minGrams, maxGramsPerItem, maxTotalGrams].includes(null)
      ? UNSET
      : `${minGrams}〜${maxGramsPerItem}g / 合計 ${maxTotalGrams}g`,
    受け取り方法: enabledNames(deliveries),
    注文時の選択肢: enabledNames(choiceGroups(orderChoices)),
    注文前の案内: guide.trim() === '' ? UNSET : '設定済み',
    通知メールの送り先: addresses === 0 ? UNSET : `${addresses}件`,
  };
}

const SECTIONS: readonly { name: string; parts: PartName[] }[] = [
  {
    name: '購入条件と案内',
    parts: ['注文数量', '受け取り方法', '注文時の選択肢', '注文前の案内'],
  },
  { name: '受信先', parts: ['通知メールの送り先'] },
];

function AppSettingsTop({ api, nav }: ScreenProps) {
  const { state, reload } = useLoad(() => withUnpublished(api, readTop(api)));
  const data = state.kind === 'ready' ? state.data : null;
  const note = data && notes(data);
  return (
    <Screen
      header={<TitleBar title="注文・アプリの設定" onBack={nav.back} />}
      footer={<UnpublishedNotice state={data?.unpublished ?? null} nav={nav} />}
    >
      {state.kind === 'loading' ? <Loading /> : null}
      {state.kind === 'failed' ? <LoadFailure failure={state.failure} onReload={reload} /> : null}
      {note
        ? SECTIONS.map((section) => (
            <Section key={section.name} name={section.name}>
              {section.parts.map((part) => (
                <LinkRow
                  key={part}
                  row={{ name: part, note: note[part] }}
                  onOpen={() =>
                    nav.open({
                      name: 'editor',
                      place: { screen: '注文・アプリの設定', part },
                      target: null,
                    })
                  }
                />
              ))}
            </Section>
          ))
        : null}
    </Screen>
  );
}
