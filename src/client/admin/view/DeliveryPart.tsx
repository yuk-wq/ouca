// 受け取り方法の一覧、並び順の変更、編集。
import { useState } from 'preact/hooks';
import type { RowFields } from '../../../shared/admin-api';
import type { DeliveryRow } from '../../../shared/types';
import { attempt } from '../api/attempt';
import { createResend } from '../api/resend';
import type { AdminApi } from '../api/types';
import { deliveryErrors, numberCell, numberText } from '../domain/form-errors';
import { yen } from '../domain/format';
import { rearrange } from '../domain/ordering';
import { withUnpublished, type SettingsPartProps } from './AppSettingsScreen';
import { findById, focusOf } from './catalog-rows';
import { CheckField, EditorScreen, TextField } from './form-parts';
import { ListScreen, ReorderScreen } from './list-parts';
import { useLoad } from './parts';
import { PartScreen } from './PartScreen';
import { useEditor } from './use-editor';
import { usePart, type Part } from './use-part';

const TITLE = '受け取り方法';

const noteOf = ({ fee, freeShippingFrom }: DeliveryRow): string =>
  (fee === null ? '送料未設定' : yen(fee)) +
  (freeShippingFrom === null ? '' : `（${yen(freeShippingFrom)}以上で無料）`);

export function DeliveryPart({ api, nav, target }: SettingsPartProps) {
  const { state, reload } = useLoad(() =>
    withUnpublished(api, attempt(api.call('getSettings', {}))),
  );
  const part = usePart(target, nav, reload);
  return (
    <PartScreen title={TITLE} state={state} onBack={nav.back} onReload={reload}>
      {({ deliveries, unpublished }) => {
        const { mode } = part;
        const delivery = mode.kind === 'row' ? findById(deliveries, mode.target) : undefined;
        if (mode.kind === 'new' || delivery) {
          return (
            <DeliveryForm
              api={api}
              deliveries={deliveries}
              delivery={delivery ?? null}
              focus={mode.kind === 'row' ? focusOf(mode.target) : null}
              part={part}
              onReload={reload}
            />
          );
        }
        const rows = (enabled: boolean) =>
          deliveries
            .filter((d) => d.enabled === enabled)
            .map((d) => ({ id: d.id, name: d.name, note: noteOf(d) }));
        if (mode.kind === 'reorder') {
          const isEnabled = (id: string) => deliveries.some((d) => d.id === id && d.enabled);
          return (
            <ReorderScreen
              units={rows(true)}
              appSettings
              save={(units) =>
                attempt(
                  api.call('reorderRows', {
                    tab: '受け取り方法',
                    before: deliveries.map(({ id, revision }) => ({ id, revision })),
                    after: rearrange(
                      deliveries.map((d) => d.id),
                      isEnabled,
                      units.map((u) => u.id),
                    ),
                  }),
                )
              }
              onCancel={part.list}
              onDone={() => part.done(true)}
              onReload={reload}
            />
          );
        }
        return (
          <ListScreen
            title={TITLE}
            sections={[
              { name: '有効', rows: rows(true) },
              { name: '無効', rows: rows(false) },
            ]}
            empty={{ text: '未登録', add: '受け取り方法を追加' }}
            unpublished={unpublished}
            nav={nav}
            onOpen={part.edit}
            onAdd={part.add}
            onReorder={rows(true).length > 1 ? part.reorder : undefined}
          />
        );
      }}
    </PartScreen>
  );
}

type Fields = RowFields<DeliveryRow>;
const same = (a: Fields, b: Fields): boolean =>
  a.name.trim() === b.name.trim() &&
  a.fee === b.fee &&
  a.freeShippingFrom === b.freeShippingFrom &&
  a.description.trim() === b.description.trim() &&
  a.enabled === b.enabled;

/** 新しい行は ID が分からないので、名前で探す（admin-api.md §5.4）。 */
const deliverySaver = (api: AdminApi, delivery: DeliveryRow | null) => {
  const find = (rows: DeliveryRow[], base: DeliveryRow | null, sent: Fields) =>
    rows.find((r) => (base ? r.id === base.id : r.name.trim() === sent.name.trim()));
  return createResend({
    base: delivery,
    read: () => attempt(api.call('getSettings', {})),
    send: (fields: Fields, base: DeliveryRow | null) =>
      attempt(
        api.call(
          'saveDelivery',
          base
            ? { id: base.id, revision: base.revision, fields }
            : { id: null, revision: null, fields },
        ),
      ),
    savedAs: ({ deliveries }, sent, base) => {
      const row = find(deliveries, base, sent);
      return row && same(row, sent) ? row : null;
    },
    isUnchanged: ({ deliveries }, base, sent) =>
      find(deliveries, base, sent)?.revision === base?.revision,
  });
};

function DeliveryForm(props: {
  api: AdminApi;
  deliveries: DeliveryRow[];
  delivery: DeliveryRow | null;
  focus: string | null;
  part: Part;
  onReload: () => void;
}) {
  const { api, deliveries, delivery, part } = props;
  const [save] = useState(() => deliverySaver(api, delivery));
  const editor = useEditor({
    initial: {
      name: delivery?.name ?? '',
      fee: numberText(delivery?.fee ?? null),
      freeShippingFrom: numberText(delivery?.freeShippingFrom ?? null),
      description: delivery?.description ?? '',
      enabled: delivery?.enabled ?? true,
    },
    validate: (v) =>
      deliveryErrors(
        {
          ...v,
          id: delivery?.id ?? '',
          fee: numberCell(v.fee),
          freeShippingFrom: numberCell(v.freeShippingFrom),
          revision: 0,
        },
        deliveries,
      ),
    known: ['名前', '料金', '送料無料になる豆代'],
    save: (v, previous) =>
      save(
        {
          ...v,
          fee: numberCell(v.fee) as number,
          freeShippingFrom: numberCell(v.freeShippingFrom) as number | null,
        },
        previous,
      ),
    onDone: part.done,
    focus: props.focus,
    appSettings: true,
  });
  const { value, set, errors } = editor;
  const noneEnabled = !value.enabled && !deliveries.some((d) => d.enabled && d.id !== delivery?.id);
  return (
    <EditorScreen
      title={delivery ? '受け取り方法を編集' : '受け取り方法を追加'}
      editor={editor}
      sheet
      onClose={part.close}
      onReload={props.onReload}
    >
      <TextField
        label="名前"
        field="名前"
        required
        value={value.name}
        error={errors['名前']}
        onInput={(name) => set({ name })}
      />
      <TextField
        label="送料"
        field="料金"
        unit="円"
        required
        value={value.fee}
        error={errors['料金']}
        onInput={(fee) => set({ fee })}
      />
      <TextField
        label="送料無料条件"
        field="送料無料になる豆代"
        unit="円以上"
        hint="空欄で条件なし"
        value={value.freeShippingFrom}
        error={errors['送料無料になる豆代']}
        onInput={(freeShippingFrom) => set({ freeShippingFrom })}
      />
      <TextField
        label="説明"
        field="説明"
        multiline
        value={value.description}
        onInput={(description) => set({ description })}
      />
      <CheckField label="有効" checked={value.enabled} onChange={(enabled) => set({ enabled })} />
      {noneEnabled ? <p class="admin__warning">有効な受け取り方法なし（公開不可）</p> : null}
    </EditorScreen>
  );
}
