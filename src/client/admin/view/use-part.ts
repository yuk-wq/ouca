// 一覧と編集の画面の行き来。変更内容の確認から対象を直接開いたときは、閉じると一覧を挟まずに戻る（admin-api.md §5.5）。
import { useState } from 'preact/hooks';
import type { EditTarget, Navigation } from './routes';

type Mode =
  | { kind: 'list' }
  | { kind: 'reorder' }
  | { kind: 'new' }
  | { kind: 'row'; target: EditTarget; direct: boolean };

export function usePart(target: EditTarget | null, nav: Navigation, reload: () => void) {
  const [mode, setMode] = useState<Mode>(
    target ? { kind: 'row', target, direct: true } : { kind: 'list' },
  );
  const list = () => setMode({ kind: 'list' });
  return {
    mode,
    add: () => setMode({ kind: 'new' }),
    edit: (rowId: string) => setMode({ kind: 'row', target: { rowId }, direct: false }),
    reorder: () => setMode({ kind: 'reorder' }),
    list,
    close: () => (mode.kind === 'row' && mode.direct ? nav.back() : list()),
    /** 編集の画面を終える。changed なら、一覧を読み直す。 */
    done: (changed: boolean) => {
      if (mode.kind === 'row' && mode.direct) nav.back();
      else {
        list();
        if (changed) reload();
      }
    },
  };
}
export type Part = ReturnType<typeof usePart>;
