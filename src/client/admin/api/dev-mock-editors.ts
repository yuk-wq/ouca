// 手元の開発サーバー用のモックのうち、編集の画面の操作。行の追加、変更、削除、並び替えを、開いている間だけ覚える。
import { moduleData } from '../../../../mock/admin/examples';
import catalogJson from '../../../../mock/catalog.json';
import type {
  ModuleOp,
  ModuleOpMap,
  ReorderableTab,
  RowTarget,
  SaveRowArgs,
} from '../../../shared/admin-api';
import { withAddedIconPrefix } from '../../../shared/added-icons';
import type {
  AddedIconRow,
  Catalog,
  CategoryRow,
  DeliveryRow,
  ItemKindLabel,
  ItemRow,
  OptionColumn,
  OrderChoiceRow,
  ProductRow,
} from '../../../shared/types';

const catalog = catalogJson as Catalog;
const KINDS = {
  scale: '段階評価',
  single: '選択式（単一選択）',
  multi: '選択式（複数選択）',
  flag: '有無',
} as const satisfies Record<Catalog['items'][number]['kind'], ItemKindLabel>;

type Row = { id: string; revision: number };
export type Handlers = { [Op in ModuleOp]?: (args: ModuleOpMap[Op]['args']) => unknown };

/** 更新番号が違えば null（CONFLICT）を返す、1つのタブの行。 */
function createTable<R extends Row>(initial: R[]) {
  let rows = initial;
  return {
    rows: () => rows,
    set: (next: R[]) => (rows = next),
    save({ id, revision, fields }: SaveRowArgs<Omit<R, 'id' | 'revision'>>, blank: R) {
      if (id === null) {
        const own = `new${rows.length}${Date.now() % 1000}`;
        rows = [...rows, { ...blank, ...fields, id: own, revision: 1 }];
        return { id: own, revision: 1, rewrittenTabs: [] };
      }
      if (!rows.some((r) => r.id === id && r.revision === revision)) return null;
      rows = rows.map((r) => (r.id === id ? { ...r, ...fields, revision: revision + 1 } : r));
      return { id, revision: revision + 1, rewrittenTabs: [] };
    },
    remove({ id, revision }: RowTarget) {
      if (!rows.some((r) => r.id === id && r.revision === revision)) return null;
      rows = rows.filter((r) => r.id !== id);
      return { id, rewrittenTabs: [] };
    },
    reorder(after: string[]) {
      rows = after.map((id) => rows.find((r) => r.id === id)!);
      return { order: after };
    },
  };
}
type Table = { reorder: (after: string[]) => unknown };

export function createEditorMock(products: ProductRow[]) {
  const row = { revision: 1 };
  const beans = createTable(products);
  const categories = createTable<CategoryRow>(
    catalog.categories.map((c) => ({ ...c, ...row, icon: c.icon ?? '' })),
  );
  const items = createTable<ItemRow>(
    catalog.items.map((i) => ({
      ...row,
      id: i.id,
      name: i.name,
      kind: KINDS[i.kind],
      levels: i.kind === 'scale' ? i.levels : null,
      endLow: i.kind === 'scale' ? i.ends[0] : '',
      endHigh: i.kind === 'scale' ? i.ends[1] : '',
      display: '',
      group: (i.kind === 'scale' && i.group) || '',
      onCard: i.onCard,
      onDetail: i.onDetail,
    })),
  );
  const deliveries = createTable<DeliveryRow>(
    catalog.deliveries.map((d) => ({ ...d, ...row, enabled: true })),
  );
  const choices = createTable<OrderChoiceRow>(
    catalog.orderChoices.flatMap(({ name, values }) =>
      values.map((v) => ({ ...v, ...row, name, enabled: true })),
    ),
  );
  const icons = createTable<AddedIconRow>(moduleData.listAddedIcons.icons);
  let options: OptionColumn[] = catalog.items.flatMap((i) =>
    i.kind === 'single' || i.kind === 'multi'
      ? [{ item: i.name, options: i.options, revision: 1 }]
      : [],
  );
  let settings = moduleData.getSettings.settings;
  let reception = moduleData.getReception;
  const tables: Partial<Record<ReorderableTab, Table>> = {
    豆: beans,
    カテゴリ: categories,
    項目: items,
    受け取り方法: deliveries,
    注文時の選択肢: choices,
    アイコン: icons,
  };

  const handlers: Handlers = {
    getSettings: () => ({ settings, categories: categories.rows(), deliveries: deliveries.rows() }),
    saveSettings: ({ changes }) => {
      const revisions: Record<string, number> = {};
      for (const [name, change] of Object.entries(changes)) {
        revisions[name] = change.revision + 1;
        settings = { ...settings, [name]: change.value };
      }
      settings = { ...settings, revisions: { ...settings.revisions, ...revisions } };
      return { revisions };
    },
    getReception: () => reception,
    getDraftCatalog: () => {
      const { accepting, closedMessage, notice } = reception;
      const { catalog: draft } = moduleData.getDraftCatalog;
      const received = { ...draft.settings, accepting, closedMessage, notice };
      return { catalog: { ...draft, settings: received } };
    },
    saveReception: ({ values }) => (reception = { ...reception, ...values }),
    saveProduct: (args) => beans.save(args, products[0]!),
    saveCategory: (args) => categories.save(args, categories.rows()[0]!),
    deleteCategory: (args) => categories.remove(args),
    saveDelivery: (args) => deliveries.save(args, deliveries.rows()[0]!),
    saveItem: ({ fields, ...target }) => {
      const before = items.rows().find((i) => i.id === target.id);
      const group = fields.kind === '段階評価' ? '味のバランス' : '';
      const layout = before ?? { group, display: '' as const, onCard: false, onDetail: true };
      if (before) {
        options = options.map((c) => (c.item === before.name ? { ...c, item: fields.name } : c));
      } else if (fields.kind.startsWith('選択式')) {
        options = [...options, { item: fields.name, options: [], revision: 1 }];
      }
      const args = { ...target, fields: { ...layout, ...fields } } as SaveRowArgs<ItemRow>;
      return items.save(args, items.rows()[0]!);
    },
    deleteItem: (args) => items.remove(args),
    saveOptions: ({ item, revision, options: next }) => {
      options = options.map((c) =>
        c.item === item ? { item, options: next.map((o) => o.name), revision: revision + 1 } : c,
      );
      return { revision: revision + 1, rewrittenTabs: ['豆'] };
    },
    getOrderChoices: () => ({ orderChoices: choices.rows() }),
    saveOrderChoices: ({ name, before, values }) => {
      const own = values.map((v, i) => ({
        ...v,
        name,
        id: v.id ?? `new${i}${Date.now() % 1000}`,
        revision: 1,
      }));
      const others = choices.rows().filter((r) => !before.some((b) => b.id === r.id));
      choices.set([...others, ...own]);
      return { values: own.map(({ id, revision }) => ({ id, revision })) };
    },
    deleteOrderChoices: ({ before }) => {
      const ids = before.map((b) => b.id);
      choices.set(choices.rows().filter((r) => !ids.includes(r.id)));
      return { ids };
    },
    listAddedIcons: () => ({ icons: icons.rows() }),
    saveAddedIcon: ({ fields, ...target }) => {
      const named = { ...fields, name: withAddedIconPrefix(fields.name) };
      return icons.save(
        { ...target, fields: named } as SaveRowArgs<AddedIconRow>,
        icons.rows()[0]!,
      );
    },
    deleteAddedIcon: (args) => icons.remove(args),
    reorderRows: ({ tab, after }) => tables[tab]?.reorder(after) ?? { order: after },
  };
  return { handlers, beans, categories, items, optionColumns: () => options };
}
