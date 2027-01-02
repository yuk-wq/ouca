// モジュール（バンドルの Code）の入口。ローダーが `new Function` で評価して呼ぶ（docs/to-be/spec/loader.md §6.2）。
// export したものが、モジュールの欄になる。
import type { ModuleAdminResponse, ModuleContext } from '../loader/contract';
import { BUNDLE_ADMIN_HTML, DO_GET_PAGE } from '../shared/admin-api';
import { APP_ENTRY_URL } from '../shared/app-api';
import { formatVersionLabel } from '../shared/version';
import { deleteCategory, saveCategory, saveDelivery } from './admin/categories';
import {
  deleteBand,
  deleteItem,
  getDisplaySettings,
  renameGroup,
  saveBand,
  saveFilter,
  saveItem,
  saveOptions,
  saveSort,
  saveText,
} from './admin/display';
import {
  deleteAddedIcon,
  deleteOrderChoices,
  getOrderChoices,
  listAddedIcons,
  saveAddedIcon,
  saveOrderChoices,
} from './admin/order-choices-icons';
import { getReception, saveReception } from './admin/reception';
import { getSettings, saveSettings } from './admin/settings';
import {
  deleteProducts,
  getUnpublishedCount,
  listProducts,
  reorderRows,
  saveProduct,
  setProductFlags,
} from './admin/products';
import { confirmCustomer, listCustomers } from './admin/customers';
import { getDashboard, refreshDashboard } from './admin/dashboard';
import { listOrders, setOrderPayment, setOrderStatus } from './admin/orders';
import { getDraftCatalog, getHome, previewPublish, publish } from './admin/publish-ops';
import { getCatalog } from './catalog/get-catalog';
import { exportForInvestigation } from './export/export';
import { placeOrder } from './order/place-order';
import { publishMenu } from './publish/publish';
import { alignSheets } from './sheets/align';

export { align, republish } from './system-update';

// HTML の中の meta は効かないので、addMetaTag で付ける（docs/to-be/design.md §4.2）
const VIEWPORT = ['viewport', 'width=device-width, initial-scale=1'] as const;

export function doGet(ctx: ModuleContext, e?: unknown): GoogleAppsScript.HTML.HtmlOutput {
  const parameter = (e as { parameter?: Record<string, unknown> } | null | undefined)?.parameter;
  if (parameter?.[DO_GET_PAGE.param] === DO_GET_PAGE.admin) {
    // createTemplateFromFile は使わない（docs/to-be/design.md §4.2）
    const html = ctx.readFile(BUNDLE_ADMIN_HTML);
    if (html === null) throw new Error('admin is missing');
    return HtmlService.createHtmlOutput(html)
      .setTitle(`OUCA ${formatVersionLabel(ctx.systemVersion)}`)
      .addMetaTag(...VIEWPORT);
  }
  // アプリの経路: リンクだけのページ。シートの値は入れない
  return HtmlService.createHtmlOutput(
    `<!DOCTYPE html><html><head><base target="_top"><meta charset="utf-8"></head><body><p><a href="${APP_ENTRY_URL}">OUCA を開く</a></p></body></html>`,
  )
    .setTitle(`OUCA ${formatVersionLabel(ctx.systemVersion)}`)
    .addMetaTag(...VIEWPORT);
}

/** アプリの API（docs/to-be/spec/loader.md §6.2）。`placeOrder` は注文を受けて記録する（T4-4） */
export function api(ctx: ModuleContext, body: Record<string, unknown>): unknown {
  if (body.op === 'getCatalog') return getCatalog(ctx.spreadsheet);
  if (body.op === 'placeOrder') return placeOrder(ctx, body.order, new Date());
  throw new Error(`unsupported op: ${String(body.op)}`);
}

export const adminOps: readonly string[] = [
  'listProducts',
  'saveProduct',
  'setProductFlags',
  'deleteProducts',
  'getUnpublishedCount',
  'reorderRows',
  'getSettings',
  'saveSettings',
  'getReception',
  'saveReception',
  'saveCategory',
  'deleteCategory',
  'saveDelivery',
  'getDisplaySettings',
  'saveItem',
  'deleteItem',
  'saveOptions',
  'renameGroup',
  'saveBand',
  'deleteBand',
  'saveFilter',
  'saveSort',
  'saveText',
  'getOrderChoices',
  'saveOrderChoices',
  'deleteOrderChoices',
  'listAddedIcons',
  'saveAddedIcon',
  'deleteAddedIcon',
  'previewPublish',
  'getDraftCatalog',
  'publish',
  'getHome',
  'listOrders',
  'setOrderStatus',
  'setOrderPayment',
  'getDashboard',
  'refreshDashboard',
  'listCustomers',
  'confirmCustomer',
];

/** 管理画面の操作（docs/to-be/spec/loader.md §6.2）。認証、引数の検証、画面のバージョンの確認、操作の名前の照合はローダーが行う */
export function admin(ctx: ModuleContext, request: Record<string, unknown>): ModuleAdminResponse {
  switch (request.op) {
    case 'listProducts':
      return listProducts(ctx);
    case 'saveProduct':
      return saveProduct(ctx, request.args);
    case 'setProductFlags':
      return setProductFlags(ctx, request.args);
    case 'deleteProducts':
      return deleteProducts(ctx, request.args);
    case 'getUnpublishedCount':
      return getUnpublishedCount(ctx);
    case 'reorderRows':
      return reorderRows(ctx, request.args);
    case 'getSettings':
      return getSettings(ctx);
    case 'saveSettings':
      return saveSettings(ctx, request.args);
    case 'getReception':
      return getReception(ctx);
    case 'saveReception':
      return saveReception(ctx, request.args);
    case 'saveCategory':
      return saveCategory(ctx, request.args);
    case 'deleteCategory':
      return deleteCategory(ctx, request.args);
    case 'saveDelivery':
      return saveDelivery(ctx, request.args);
    case 'getDisplaySettings':
      return getDisplaySettings(ctx);
    case 'saveItem':
      return saveItem(ctx, request.args);
    case 'deleteItem':
      return deleteItem(ctx, request.args);
    case 'saveOptions':
      return saveOptions(ctx, request.args);
    case 'renameGroup':
      return renameGroup(ctx, request.args);
    case 'saveBand':
      return saveBand(ctx, request.args);
    case 'deleteBand':
      return deleteBand(ctx, request.args);
    case 'saveFilter':
      return saveFilter(ctx, request.args);
    case 'saveSort':
      return saveSort(ctx, request.args);
    case 'saveText':
      return saveText(ctx, request.args);
    case 'getOrderChoices':
      return getOrderChoices(ctx);
    case 'saveOrderChoices':
      return saveOrderChoices(ctx, request.args);
    case 'deleteOrderChoices':
      return deleteOrderChoices(ctx, request.args);
    case 'listAddedIcons':
      return listAddedIcons(ctx);
    case 'saveAddedIcon':
      return saveAddedIcon(ctx, request.args);
    case 'deleteAddedIcon':
      return deleteAddedIcon(ctx, request.args);
    case 'previewPublish':
      return previewPublish(ctx);
    case 'getDraftCatalog':
      return getDraftCatalog(ctx);
    case 'publish':
      return publish(ctx, request.args);
    case 'getHome':
      return getHome(ctx);
    case 'listOrders':
      return listOrders(ctx, request.args);
    case 'setOrderStatus':
      return setOrderStatus(ctx, request.args);
    case 'setOrderPayment':
      return setOrderPayment(ctx, request.args);
    case 'getDashboard':
      return getDashboard(ctx);
    case 'refreshDashboard':
      return refreshDashboard(ctx);
    case 'listCustomers':
      return listCustomers(ctx);
    case 'confirmCustomer':
      return confirmCustomer(ctx, request.args);
    default:
      throw new Error(`unsupported admin op: ${String(request.op)}`);
  }
}
export const uploadOps: readonly string[] = [];

/** 初期設定のモジュールの部分（docs/to-be/spec/loader.md §14.6）。定義に合わせる。判定に含むタブが欠けているときは、何も変えずに例外にする */
export function setup(ctx: ModuleContext): void {
  const result = alignSheets(ctx.spreadsheet, { random: Math.random });
  if (result.type === 'stopped') {
    throw new Error(`tabs are missing: ${result.missing.join(', ')}`);
  }
}

/** メニュー OUCA の操作（docs/to-be/spec/loader.md §6.2）。知らない action は例外にする */
export function menu(ctx: ModuleContext, action: 'publish' | 'export'): void {
  if (action === 'publish') {
    publishMenu(ctx);
    return;
  }
  if (action === 'export') {
    exportForInvestigation(ctx);
    return;
  }
  throw new Error(`unsupported menu action: ${String(action)}`);
}
