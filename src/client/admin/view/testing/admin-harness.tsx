// 管理画面の部品のテストで共通に使う、API のテストダブルと操作（#62）。テストのファイルではない。
import { act, fireEvent, render, screen, within } from '@testing-library/preact';
import { loaderData, moduleData } from '../../../../../mock/admin/examples';
import type {
  AdminOrder,
  AdminRejection,
  HomeData,
  LoaderOp,
  LoaderOpMap,
  LoaderRejection,
  ModuleOp,
  ModuleOpMap,
  PublishChanges,
  RejectionCode,
} from '../../../../shared/admin-api';
import type { CategoryRow, ProductRow, ValidationError } from '../../../../shared/types';
import { AdminTransportError, type AdminApi } from '../../api/types';
import { AdminRoot } from '../AdminRoot';

export const NOW = new Date('2026-12-29T12:00:00+09:00');

type Reply<Op extends ModuleOp> = ModuleOpMap[Op]['data'] | AdminRejection;
type Handlers = {
  [Op in ModuleOp]?: (args: ModuleOpMap[Op]['args']) => Reply<Op> | Promise<Reply<Op>>;
};
type LoaderHandlers = {
  [Op in LoaderOp]?: (args: LoaderOpMap[Op]['args']) => LoaderReply<Op> | Promise<LoaderReply<Op>>;
};
type LoaderReply<Op extends LoaderOp> = LoaderOpMap[Op]['data'] | LoaderRejection;
type Version = typeof loaderData.getSystemVersion;
export type SetupOptions = {
  ops?: Handlers;
  loader?: LoaderHandlers;
  version?: () => Omit<Version, 'stoppedAt'> & { stoppedAt: string | null };
};

export const network = (): never => {
  throw new AdminTransportError('通信の失敗');
};

export const reject = (code: Exclude<RejectionCode, 'CONFLICT' | 'INVALID'>): AdminRejection => ({
  ok: false,
  code,
  detail: 'test',
});
export const conflict: AdminRejection = {
  ok: false,
  code: 'CONFLICT',
  detail: 'test',
  currentRevisions: {},
};
export const invalid = (...errors: ValidationError[]): AdminRejection => ({
  ok: false,
  code: 'INVALID',
  detail: 'test',
  errors,
});

/** 呼ばれた操作を記録し、ops にない操作はモックの例を返す。 */
export function setup({ ops = {}, loader = {}, version }: SetupOptions = {}) {
  const calls: { op: string; args: unknown }[] = [];
  const api: AdminApi = {
    async call(op, args) {
      calls.push({ op, args });
      const handler = ops[op] as ((a: unknown) => unknown) | undefined;
      const reply = (await (handler ? handler(args) : moduleData[op])) as { ok?: false };
      return (reply.ok === false ? reply : { ok: true, data: reply }) as never;
    },
    async callLoader(op, args) {
      calls.push({ op, args });
      const handler = loader[op] as ((a: unknown) => unknown) | undefined;
      const reply = (await (handler
        ? handler(args)
        : version
          ? version()
          : loaderData[op])) as { ok?: false };
      return (reply.ok === false ? reply : { ok: true, data: reply }) as never;
    },
  };
  const view = render(<AdminRoot api={api} now={() => NOW} />);
  return { ...view, calls, callsOf: (op: ModuleOp | LoaderOp) => calls.filter((c) => c.op === op) };
}

export const button = (name: string | RegExp) => screen.getByRole('button', { name });
export const queryButton = (name: string | RegExp) => screen.queryByRole('button', { name });
/** 通信の非同期の処理が終わるまで待つ。 */
export const flush = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
export async function press(name: string | RegExp) {
  fireEvent.click(button(name));
  await flush();
}
export const dialog = () => within(screen.getByRole('dialog'));
export async function pressIn(scope: ReturnType<typeof within>, name: string | RegExp) {
  fireEvent.click(scope.getByRole('button', { name }));
  await flush();
}
export const text = () => document.body.textContent ?? '';

/** 応答を後から返すときに使う。 */
export function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

export const home = (over: Partial<HomeData> = {}): HomeData => ({
  ...moduleData.getHome,
  hasUnpublishedChanges: false,
  unpublishedCount: 0,
  newOrderCount: 0,
  pendingMergeCount: 0,
  ...over,
});

export const noChanges: PublishChanges = {
  firstPublish: false,
  startsAccepting: false,
  count: 0,
  categories: [],
  items: [],
  amounts: [],
  guideChanged: false,
  display: [],
  deliveries: [],
  orderChoices: [],
  options: [],
  iconImages: [],
  orderChanged: [],
  products: [],
  otherChanged: false,
};
export const preview = (
  over: Partial<PublishChanges> = {},
  needsRepublish = false,
  draftHash = 'hash-1',
) => ({ draftHash, changes: { ...noChanges, ...over }, needsRepublish });

export const product = (id: string, name: string, over: Partial<ProductRow> = {}): ProductRow => ({
  ...moduleData.listProducts.products[0]!,
  id,
  name,
  visible: true,
  soldOut: false,
  isNew: false,
  revision: 1,
  ...over,
});
export const category = (name: string, price100g: number): CategoryRow => ({
  ...moduleData.listProducts.categories[0]!,
  id: name,
  name,
  price100g,
});
export const products = (list: ProductRow[], count = 0): ModuleOpMap['listProducts']['data'] => ({
  ...moduleData.listProducts,
  categories: [category('STANDARD', 500), category('SPECIAL', 600)],
  products: list,
  hasUnpublishedChanges: count > 0,
  unpublishedCount: count,
});

export const order = (orderNo: string, over: Partial<AdminOrder> = {}): AdminOrder => ({
  ...moduleData.listOrders.orders[0]!,
  orderNo,
  ...over,
});
export const orders = (
  list: AdminOrder[],
  over: Partial<ModuleOpMap['listOrders']['data']> = {},
): ModuleOpMap['listOrders']['data'] => ({
  orders: list,
  truncated: false,
  matchedCount: list.length,
  unconfirmedPaymentCount: null,
  ...over,
});
