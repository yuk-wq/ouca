// 変更内容の確認の行の文言と、行から移る対象（docs/to-be/spec/admin-api.md §5.5）。純粋関数。
import type { Change } from '../../../shared/admin-api';
import {
  errorDestination,
  errorSection,
  type AdminSection,
  type ChangeRow,
  type Destination,
} from '../../../shared/admin-destinations';
import { calledOf, settingCalled } from '../../../shared/menu/error-texts';
import type { SettingField, ValidationError } from '../../../shared/types';
import { yen } from './format';

/** 行の下段の1行。after は強調して出す後の値、danger は赤字。 */
export type ChangeLine = { text: string; after?: string; danger?: boolean };
export type ChangeText = { title: string; lines: ChangeLine[] };

/** 直す画面で最初に開く対象。rowId は行の ID、name は画面に出す名前（注文時の選択肢は、この名前で対象を決める）。 */
export type EditTarget = {
  rowId?: string;
  name?: string;
  /** 誤りから移るときだけ。入力欄を探す名前。 */
  column?: string | null;
  itemId?: string;
  setting?: SettingField;
};

/** 変更内容の確認の画面に出す1行。destination が null の行は押せない。 */
export type ConfirmRow = ChangeText & {
  section: AdminSection;
  destination: Destination | null;
  target: EditTarget | null;
};

const MAX_FIELDS = 3;

const from = (label: string, before: string, after: string): ChangeLine => ({
  text: `${label} ${before} → `,
  after,
});

const freeFrom = (v: number | null): string => (v === null ? '条件なし' : `${yen(v)}以上`);

const STATE_WORDS = {
  added: '追加する',
  deleted: '削除する',
  enabled: '有効にする',
  disabled: '無効にする',
  shown: '表示する',
  hidden: '非表示にする',
} as const;

const stateLine = (state: keyof typeof STATE_WORDS): ChangeLine =>
  state === 'deleted' ? { text: STATE_WORDS[state], danger: true } : { text: STATE_WORDS[state] };

function fieldsLine(fields: readonly string[], renamed = false): ChangeLine[] {
  const all = renamed ? ['名前', ...fields] : fields;
  if (all.length === 0) return [];
  const rest = all.length - MAX_FIELDS;
  const names = all.slice(0, MAX_FIELDS).join('、');
  return [{ text: rest > 0 ? `${names}ほか${rest}件を変更` : `${names}を変更` }];
}

const priceLine = (
  p:
    | ({ kind: 'price100g' | 'fee' } & Change<number>)
    | ({ kind: 'freeShippingFrom' } & Change<number | null>),
): ChangeLine =>
  p.kind === 'freeShippingFrom'
    ? from('送料無料', freeFrom(p.before), freeFrom(p.after))
    : from(p.kind === 'fee' ? '送料' : '100g', yen(p.before), yen(p.after));

export function changeText(row: ChangeRow): ChangeText {
  switch (row.field) {
    case 'categories':
    case 'deliveries': {
      const c = row.change;
      const head = row.field === 'categories' ? '価格カテゴリ' : '受け取り方法';
      return {
        title: `${head} ${c.name}`,
        lines:
          c.state === 'changed'
            ? [...c.prices.map(priceLine), ...fieldsLine(c.fields, c.renamedFrom !== null)]
            : [stateLine(c.state)],
      };
    }
    case 'items': {
      const c = row.change;
      return {
        title: `項目 ${c.name}`,
        lines:
          c.state === 'changed'
            ? fieldsLine(c.fields, c.renamedFrom !== null)
            : [stateLine(c.state)],
      };
    }
    case 'options': {
      const c = row.change;
      return {
        title: `${c.item}の候補`,
        lines: [
          ...(c.added.length > 0 ? [{ text: `${c.added.join('、')}を追加` }] : []),
          ...(c.removed.length > 0 ? [{ text: `${c.removed.join('、')}を削除` }] : []),
          ...(c.reordered ? [{ text: '並びを変更' }] : []),
        ],
      };
    }
    case 'iconImages':
      return { title: `アイコン ${row.name}`, lines: [{ text: '画像を変更' }] };
    case 'orderChanged':
      return { title: `${calledOf(row.name)}の並び順`, lines: [{ text: '並び順を変更' }] };
    case 'products': {
      const c = row.change;
      if (c.state !== 'changed') return { title: c.name, lines: [stateLine(c.state)] };
      const flags = [
        ...(c.soldOut === null ? [] : [c.soldOut ? '売り切れにする' : '売り切れを解除']),
        ...(c.isNew === null ? [] : [c.isNew ? 'NEW を付ける' : 'NEW を外す']),
      ];
      return {
        title: c.name,
        lines: [
          ...(flags.length > 0 ? [{ text: flags.join('、') }] : []),
          ...(c.price ? [from('100g', yen(c.price.before), yen(c.price.after))] : []),
          ...fieldsLine(c.fields),
        ],
      };
    }
    case 'otherChanged':
      return { title: 'そのほかの変更', lines: [] };
    case 'amounts':
      return {
        title: '注文数量',
        lines: [{ text: `${row.names.map(settingCalled).join('、')}を変更` }],
      };
    case 'orderChoices': {
      const c = row.change;
      const lines = c.values.flatMap((v): ChangeLine[] => {
        if (v.state !== 'changed') return [{ text: `${v.value} を${STATE_WORDS[v.state]}` }];
        return [
          ...(v.renamedFrom ? [{ text: `${v.value} の名前を変更` }] : []),
          ...(v.fee ? [from(v.value, yen(v.fee.before), yen(v.fee.after))] : []),
        ];
      });
      return {
        title: `注文時の選択肢 ${c.name}`,
        lines: [...lines, ...(c.reordered ? [{ text: '候補の並びを変更' }] : [])],
      };
    }
    case 'guideChanged':
      return { title: '注文前の案内', lines: [{ text: '文を変更' }] };
    case 'display':
      return { title: '表示設定', lines: [{ text: `${row.parts.join('、')}を変更` }] };
  }
}

/** 行から移るときの対象。画面そのものか一覧を開く行は null。 */
export function editTarget(row: ChangeRow): EditTarget | null {
  switch (row.field) {
    case 'products':
    case 'deliveries':
    case 'categories':
    case 'items':
      return { rowId: row.change.id, name: row.change.name };
    case 'orderChoices':
      return { name: row.change.name };
    case 'options':
      return { rowId: row.change.itemId, name: row.change.item };
    case 'iconImages':
      return { name: row.name };
    default:
      return null;
  }
}

export const confirmRow = (row: ChangeRow): ConfirmRow => ({
  section: row.section,
  destination: row.destination,
  target: editTarget(row),
  ...changeText(row),
});

/** 誤りの行（docs/to-be/spec/validation.md §1.5）。複数の行にまたがる誤りは、最初の行へ移る。 */
export const errorRow = (e: ValidationError): ConfirmRow => ({
  section: errorSection(e),
  destination: errorDestination(e),
  target: {
    rowId: e.places[0]?.rowId ?? undefined,
    name: e.target,
    column: e.column,
    itemId: e.itemId,
    setting: e.setting,
  },
  title: e.target,
  lines: [{ text: e.content, danger: true }],
});
