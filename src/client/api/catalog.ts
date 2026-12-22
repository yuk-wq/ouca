// アプリの入口のページ専用の getCatalog 呼び出し（注文を送る処理や端末保存を含めない）。
import type { AppApiResponse } from '../../shared/app-api';
import type { Catalog } from '../../shared/types';
import { postAppApi } from './response';
import type { RequestOptions } from './types';

export function fetchCatalog(
  apiUrl: string,
  options: { fetchImpl?: typeof fetch; reqOptions?: RequestOptions } = {},
): Promise<AppApiResponse<Catalog>> {
  return postAppApi<Catalog>(apiUrl, { op: 'getCatalog' }, options);
}
