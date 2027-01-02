// 読み込み中と読み込みの失敗を出す枠。読み終えたら中身を出す。
import type { ComponentChildren } from 'preact';
import { Loading, LoadFailure, Screen, TitleBar, type LoadState } from './parts';

export function PartScreen<T>(props: {
  title: string;
  state: LoadState<T>;
  onBack: () => void;
  onReload: () => void;
  children: (data: T) => ComponentChildren;
}) {
  const { state } = props;
  if (state.kind === 'ready') return <>{props.children(state.data)}</>;
  return (
    <Screen header={<TitleBar title={props.title} onBack={props.onBack} />}>
      {state.kind === 'loading' ? (
        <Loading />
      ) : (
        <LoadFailure failure={state.failure} onReload={props.onReload} />
      )}
    </Screen>
  );
}
