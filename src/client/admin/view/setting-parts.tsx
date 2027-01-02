// 設定タブの値を直す画面（注文数量、注文前の案内、通知メールの送り先）。
import { useState } from 'preact/hooks';
import type { SettingName, SettingsFields } from '../../../shared/admin-api';
import type { SettingsRow } from '../../../shared/types';
import { attempt } from '../api/attempt';
import { createResend } from '../api/resend';
import type { AdminApi } from '../api/types';
import {
  AMOUNT_FIELDS,
  amountErrors,
  emailErrors,
  numberCell,
  numberText,
  type AmountField,
  type FieldErrors,
} from '../domain/form-errors';
import type { SettingsPartProps } from './AppSettingsScreen';
import { focusOf } from './catalog-rows';
import { EditorScreen, TextField } from './form-parts';
import { Section, useLoad } from './parts';
import { PartScreen } from './PartScreen';
import type { EditTarget, Navigation } from './routes';
import { useEditor } from './use-editor';

type Values = Partial<Pick<SettingsFields, SettingName>>;
type FormProps = {
  api: AdminApi;
  nav: Navigation;
  settings: SettingsRow;
  target: EditTarget | null;
  onReload: () => void;
};

const same = (a: unknown, b: unknown): boolean =>
  typeof a === 'string' && typeof b === 'string' ? a.trim() === b.trim() : a === b;
const changedIn = (values: Values, base: SettingsRow): SettingName[] =>
  (Object.keys(values) as SettingName[]).filter((f) => !same(values[f], base[f]));

/** 変えた設定だけを送る。ほかの設定の更新番号は比べない（admin-api.md §2）。 */
const settingsSaver = (api: AdminApi, settings: SettingsRow) =>
  createResend({
    base: settings,
    read: () => attempt(api.call('getSettings', {})),
    send: async (values: Values, base: SettingsRow) => {
      const changes = Object.fromEntries(
        changedIn(values, base).map((f) => [f, { value: values[f], revision: base.revisions[f] }]),
      );
      if (Object.keys(changes).length === 0) return { ok: true, data: null };
      return attempt(api.call('saveSettings', { changes }));
    },
    savedAs: ({ settings: now }, sent, base) => {
      const fields = changedIn(sent, base);
      if (!fields.every((f) => same(sent[f], now[f]))) return null;
      const pick = <T extends object>(from: T) =>
        Object.fromEntries(fields.map((f) => [f, from[f as unknown as keyof T]]));
      return { ...base, ...pick(now), revisions: { ...base.revisions, ...pick(now.revisions) } };
    },
    isUnchanged: ({ settings: now }, base, sent) =>
      changedIn(sent, base).every((f) => now.revisions[f] === base.revisions[f]),
  });

const settingsPart = (title: string, Form: (props: FormProps) => preact.JSX.Element) =>
  function SettingsPart({ api, nav, target }: SettingsPartProps) {
    const { state, reload } = useLoad(() => attempt(api.call('getSettings', {})));
    return (
      <PartScreen title={title} state={state} onBack={nav.back} onReload={reload}>
        {({ settings }) => <Form {...{ api, nav, settings, target }} onReload={reload} />}
      </PartScreen>
    );
  };

/** form は画面の入力、toValues は送る値。 */
function useSettingsEditor<Form extends object>(
  { api, nav, settings, target }: FormProps,
  form: Form,
  toValues: (form: Form) => Values,
  validate: (form: Form) => FieldErrors,
) {
  const [save] = useState(() => settingsSaver(api, settings));
  return useEditor<Form>({
    initial: form,
    validate,
    known: Object.keys(form),
    save: (value, previous) => save(toValues(value), previous),
    onDone: nav.back,
    focus: focusOf(target),
    appSettings: true,
  });
}

const AMOUNT_SECTIONS: readonly {
  name: string;
  fields: { field: AmountField; label: string; unit: string }[];
}[] = [
  {
    name: '1種類あたり',
    fields: [
      { field: 'minGrams', label: '最小', unit: 'g' },
      { field: 'maxGramsPerItem', label: '上限', unit: 'g' },
      { field: 'stepGrams', label: '選択単位', unit: 'g' },
    ],
  },
  {
    name: '1注文あたり',
    fields: [
      { field: 'maxTypes', label: '種類数上限', unit: '種類' },
      { field: 'maxTotalGrams', label: '合計上限', unit: 'g' },
    ],
  },
  { name: '抽出目安', fields: [{ field: 'gramsPerCup', label: '1杯あたり', unit: 'g' }] },
];
const PREVIEW_MAX = 30;

/** お客さんが選べる量。入力の途中で数が多くなるときは、先頭だけを出す。 */
function previewText(min: number, max: number, step: number): string {
  const count = Math.floor((max - min) / step) + 1;
  const shown = Array.from(
    { length: Math.min(count, PREVIEW_MAX) },
    (_, i) => `${min + i * step}g`,
  ).join('、');
  return count > PREVIEW_MAX ? `${shown} ほか${count - PREVIEW_MAX}件` : shown;
}

export const AmountsPart = settingsPart('注文数量', function AmountsForm(props) {
  const { settings, nav } = props;
  const initial = Object.fromEntries(
    AMOUNT_FIELDS.map((f) => [f, numberText(settings[f])]),
  ) as Record<AmountField, string>;
  const editor = useSettingsEditor(
    props,
    initial,
    (form) => Object.fromEntries(AMOUNT_FIELDS.map((f) => [f, numberCell(form[f])])) as Values,
    amountErrors,
  );
  const { value, set, errors } = editor;
  const now = amountErrors(value);
  const canPreview = !now.minGrams && !now.maxGramsPerItem && !now.stepGrams;
  const gram = (field: AmountField) => numberCell(value[field]) as number;
  return (
    <EditorScreen
      title="注文数量"
      editor={editor}
      sheet={false}
      onClose={nav.back}
      onReload={props.onReload}
    >
      {AMOUNT_SECTIONS.map((section, i) => (
        <Section key={section.name} name={section.name}>
          {section.fields.map(({ field, label, unit }) => (
            <TextField
              key={field}
              label={label}
              field={field}
              unit={unit}
              required
              value={value[field]}
              error={errors[field]}
              onInput={(text) => set({ [field]: text })}
            />
          ))}
          {i === 0 && canPreview ? (
            <div class="admin__details">
              <p class="admin__meta">選択可能な量</p>
              <p>{previewText(gram('minGrams'), gram('maxGramsPerItem'), gram('stepGrams'))}</p>
            </div>
          ) : null}
        </Section>
      ))}
    </EditorScreen>
  );
});

export const GuidePart = settingsPart('注文前の案内', function GuideForm(props) {
  const { settings, nav } = props;
  const editor = useSettingsEditor(
    props,
    { guide: settings.guide },
    ({ guide }) => ({ guide }),
    () => ({}),
  );
  return (
    <EditorScreen
      title="注文前の案内"
      editor={editor}
      sheet={false}
      onClose={nav.back}
      onReload={props.onReload}
    >
      <TextField
        label="注文前の案内"
        labelHidden
        field="guide"
        multiline
        value={editor.value.guide}
        error={editor.errors.guide}
        onInput={(guide) => editor.set({ guide })}
      />
      <p class="admin__meta">休業・発送予定（即時反映）</p>
      <button
        type="button"
        class="admin__link"
        onClick={() =>
          editor.leave(() =>
            nav.open({ name: 'editor', place: { screen: '受付の停止・再開' }, target: null }),
          )
        }
      >
        受付の停止・再開
      </button>
    </EditorScreen>
  );
});

export const NotifyEmailPart = settingsPart('通知メールの送り先', function EmailForm(props) {
  const { settings, nav } = props;
  const editor = useSettingsEditor(
    props,
    { notifyEmail: settings.notifyEmail },
    ({ notifyEmail }) => ({ notifyEmail: notifyEmail.trim() }),
    ({ notifyEmail }) => emailErrors(notifyEmail),
  );
  return (
    <EditorScreen
      title="通知メールの送り先"
      editor={editor}
      sheet={false}
      saveLabel="保存"
      onClose={nav.back}
      onReload={props.onReload}
    >
      <TextField
        label="メールアドレス"
        field="notifyEmail"
        value={editor.value.notifyEmail}
        error={editor.errors.notifyEmail}
        onInput={(notifyEmail) => editor.set({ notifyEmail })}
      />
    </EditorScreen>
  );
});
