// 管理画面の画面の移り先。
import type { Destination } from '../../../shared/admin-destinations';
import type { SettingField } from '../../../shared/types';
import type { EditTarget as RowTarget } from '../domain/change-texts';

/** 直す画面で最初に開く対象。setting は、設定の誤りから移るときの入力欄。 */
export type EditTarget = RowTarget & { setting?: SettingField };

/** この Issue の外の画面。part のない画面は、その画面のトップを開く。 */
export type EditorPlace =
  | Destination
  | {
      screen:
        '商品の共通設定' | '注文・アプリの設定' | '集計・顧客管理' | 'システム更新' | 'プレビュー';
    };

export type Route =
  | { name: 'home'; published?: boolean }
  | { name: 'products' }
  | { name: 'changes' }
  | { name: 'orders' }
  | { name: 'editor'; place: EditorPlace; target: EditTarget | null };

/** 画面を重ねて開く。重ねた画面を閉じると、前の画面が内容を読み直す。 */
export type Navigation = {
  open(route: Route): void;
  back(): void;
  home(options?: { published: boolean }): void;
};
