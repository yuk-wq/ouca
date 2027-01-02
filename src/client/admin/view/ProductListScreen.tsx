// 豆の一覧（docs/to-be/admin-requirements.md §5.3）。
import { useRef, useState } from 'preact/hooks';
import type { ModuleOpMap, UnpublishedState } from '../../../shared/admin-api';
import type { ProductRow, ValidationError } from '../../../shared/types';
import { attempt, type Failure } from '../api/attempt';
import { yen } from '../domain/format';
import { canReload, canRetry, failureText, UPDATED_ELSEWHERE } from '../domain/messages';
import { groupProducts } from '../domain/product-groups';
import type { ScreenProps } from './AdminRoot';
import { unpublishedText } from './HomeScreen';
import {
  Dialog,
  FailureBand,
  Loading,
  LoadFailure,
  Notice,
  Screen,
  Section,
  TitleBar,
  useLoad,
} from './parts';

type ListData = ModuleOpMap['listProducts']['data'];
type Flags = ModuleOpMap['setProductFlags']['args']['flags'];
type Save =
  | { kind: 'saving'; flags: Flags }
  | { kind: 'saved' }
  | { kind: 'failed'; flags: Flags; failure: Failure };

const FLAGS = [
  ['visible', '表示'],
  ['soldOut', '売り切れ'],
  ['isNew', 'NEW'],
] as const;

/** 保存していない切り替えを、画面に重ねて出すか。検証の誤りで止まった切り替えは、元に戻して出す。 */
const unsavedFlags = (save: Save | undefined): Flags =>
  save && (save.kind === 'saving' || (save.kind === 'failed' && save.failure.code !== 'INVALID'))
    ? save.flags
    : {};

export function ProductListScreen({ api, nav }: ScreenProps) {
  const { state, setState, reload } = useLoad(() => attempt(api.call('listProducts', {})));
  const [saves, setSaves] = useState<Record<string, Save>>({});
  const [selected, setSelected] = useState<string[] | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteFailure, setDeleteFailure] = useState<Failure | null>(null);
  const countRequest = useRef(0);

  const data = state.kind === 'ready' ? state.data : null;
  const shown = (data?.products ?? []).map((p) => ({ ...p, ...unsavedFlags(saves[p.id]) }));
  const groups = groupProducts(shown, data?.categories ?? []);
  // 保存中は、画面を離れる操作と読み直しを止める。失敗を見落とすことと、古い内容で上書きすることを防ぐ
  const saving = Object.values(saves).some((s) => s.kind === 'saving');

  const update = (change: (d: ListData) => ListData) =>
    setState((s) => (s.kind === 'ready' ? { kind: 'ready', data: change(s.data) } : s));
  const setSave = (id: string, save: Save) => setSaves((s) => ({ ...s, [id]: save }));

  function reloadAll(): void {
    setSaves({});
    setSelected(null);
    setDeleteFailure(null);
    void reload();
  }

  async function refreshCount(): Promise<void> {
    const id = (countRequest.current += 1);
    const result = await attempt(api.call('getUnpublishedCount', {}));
    if (countRequest.current !== id) return;
    // 数えられなくても、保存した直後なので未公開の変更はある
    const unpublished: UnpublishedState = result.ok
      ? result.data
      : { hasUnpublishedChanges: true, unpublishedCount: null };
    update((d) => ({ ...d, ...unpublished }));
  }

  async function save(product: ProductRow, flags: Flags): Promise<void> {
    const { id, revision } = product;
    setSave(id, { kind: 'saving', flags });
    const result = await attempt(api.call('setProductFlags', { id, revision, flags }));
    if (!result.ok) {
      setSave(id, { kind: 'failed', flags, failure: result.failure });
      return;
    }
    update((d) => ({
      ...d,
      products: d.products.map((p) =>
        p.id === id ? { ...p, ...flags, revision: result.data.revision } : p,
      ),
    }));
    setSave(id, { kind: 'saved' });
    await refreshCount();
  }

  async function remove(ids: string[]): Promise<void> {
    setDeleting(true);
    setDeleteFailure(null);
    const targets = (data?.products ?? [])
      .filter((p) => ids.includes(p.id))
      .map(({ id, revision }) => ({ id, revision }));
    const result = await attempt(api.call('deleteProducts', { targets }));
    setDeleting(false);
    setConfirming(false);
    if (result.ok) reloadAll();
    else setDeleteFailure(result.failure);
  }

  /** error は、切り替えを止めた誤り。該当の入力欄へ移る。 */
  const openForm = (product: ProductRow | null, error?: ValidationError) =>
    nav.open({
      name: 'editor',
      place: { screen: '豆の追加・編集' },
      target: product
        ? {
            rowId: product.id,
            name: product.name,
            ...(error && { column: error.column, itemId: error.itemId }),
          }
        : null,
    });
  const renderGroup = (name: string, products: ProductRow[]) => (
    <Section name={name} count={products.length}>
      {products.map((p) =>
        selected ? (
          <SelectRow
            key={p.id}
            product={p}
            price={priceText(p, data!)}
            checked={selected.includes(p.id)}
            onToggle={() =>
              setSelected(
                selected.includes(p.id)
                  ? selected.filter((id) => id !== p.id)
                  : [...selected, p.id],
              )
            }
          />
        ) : (
          <ProductRowView
            key={p.id}
            product={p}
            price={priceText(p, data!)}
            save={saves[p.id]}
            busy={saving}
            onEdit={(error) => openForm(p, error)}
            onSave={(flags) => void save(p, flags)}
            onReload={reloadAll}
          />
        ),
      )}
    </Section>
  );
  const names = [...groups.shown, ...groups.hidden].filter((p) => selected?.includes(p.id));
  const empty = data !== null && shown.length === 0;

  return (
    <Screen
      header={
        selected ? (
          <TitleBar title={`${selected.length}件を選択中`}>
            <button
              type="button"
              class="admin__button"
              onClick={() => {
                setSelected(null);
                setDeleteFailure(null);
              }}
            >
              キャンセル
            </button>
          </TitleBar>
        ) : (
          <TitleBar title="豆の追加・編集" onBack={nav.back} disabled={saving}>
            {data && !empty ? (
              <>
                <button
                  type="button"
                  class="admin__link"
                  disabled={saving}
                  onClick={() => setSelected([])}
                >
                  選択
                </button>
                <AddButton disabled={saving} onAdd={() => openForm(null)} />
              </>
            ) : null}
          </TitleBar>
        )
      }
      footer={
        selected ? (
          <button
            type="button"
            class="admin__button admin__button--danger admin__button--wide"
            disabled={selected.length === 0}
            onClick={() => setConfirming(true)}
          >
            {selected.length}件を削除
          </button>
        ) : saving || data?.hasUnpublishedChanges ? (
          <Notice
            tone="warning"
            title={saving ? '保存中' : unpublishedText(data?.unpublishedCount ?? null)}
            action={{ label: 'ホームに戻る', run: () => nav.home(), disabled: saving }}
          />
        ) : null
      }
      dialog={
        confirming && selected ? (
          <Dialog
            title={`${selected.length}件の豆を削除しますか？`}
            onClose={() => {
              if (!deleting) setConfirming(false);
            }}
          >
            <ul>
              {names.map((p) => (
                <li key={p.id}>{p.name}</li>
              ))}
            </ul>
            <p>削除した豆は元に戻せません。</p>
            <p>ホーム画面で公開操作を行うまでは注文アプリには反映されません</p>
            <div class="admin__actions">
              <button
                type="button"
                class="admin__button"
                disabled={deleting}
                onClick={() => setConfirming(false)}
              >
                キャンセル
              </button>
              <button
                type="button"
                class="admin__button admin__button--danger"
                disabled={deleting}
                onClick={() => void remove(selected)}
              >
                {deleting ? '削除中' : `${selected.length}件を削除`}
              </button>
            </div>
          </Dialog>
        ) : null
      }
    >
      {state.kind === 'loading' ? <Loading /> : null}
      {state.kind === 'failed' ? <LoadFailure failure={state.failure} onReload={reload} /> : null}
      {deleteFailure ? (
        <FailureBand
          title="削除失敗"
          body={failureText(deleteFailure, '削除')}
          action={
            deleteFailure.code !== 'BUSY' && canReload(deleteFailure)
              ? { label: '再読み込み', run: reloadAll }
              : undefined
          }
        />
      ) : null}
      {empty ? (
        <div class="admin__empty">
          <p>豆はまだ登録されていません</p>
          <AddButton onAdd={() => openForm(null)} />
        </div>
      ) : null}
      {data && !empty ? (
        <>
          {renderGroup('メニューに表示', groups.shown)}
          {renderGroup('非表示', groups.hidden)}
        </>
      ) : null}
      {data && !selected ? (
        <button
          type="button"
          class="admin__row admin__row--link"
          disabled={saving}
          onClick={() =>
            nav.open({ name: 'editor', place: { screen: '商品の共通設定' }, target: null })
          }
        >
          <span class="admin__row-title">商品の共通設定</span>
          <span class="admin__meta">価格カテゴリ、豆の項目、アイコン</span>
        </button>
      ) : null}
    </Screen>
  );
}

const AddButton = (props: { disabled?: boolean; onAdd: () => void }) => (
  <button
    type="button"
    class="admin__button admin__button--primary"
    disabled={props.disabled}
    onClick={props.onAdd}
  >
    豆を追加
  </button>
);

function priceText(product: ProductRow, data: ListData): string {
  const price =
    product.price100g ?? data.categories.find((c) => c.name === product.category)?.price100g;
  return price == null ? product.category : `${product.category}　100g ${yen(price)}`;
}

function SelectRow(props: {
  product: ProductRow;
  price: string;
  checked: boolean;
  onToggle: () => void;
}) {
  const { product } = props;
  return (
    <article class="admin__row" aria-label={product.name}>
      <label class="admin__check">
        <input
          type="checkbox"
          aria-label={`${product.name}を選択`}
          checked={props.checked}
          onChange={props.onToggle}
        />
        <span>
          <span class="admin__row-title">{product.name}</span>
          <span class="admin__meta">{props.price}</span>
        </span>
      </label>
    </article>
  );
}

function ProductRowView(props: {
  product: ProductRow;
  price: string;
  save: Save | undefined;
  /** どれかの豆の保存中か。 */
  busy: boolean;
  onEdit: (error?: ValidationError) => void;
  onSave: (flags: Flags) => void;
  onReload: () => void;
}) {
  const { product, save } = props;
  const failed = save?.kind === 'failed' ? save : null;
  // 送り直しても直らない失敗の後は、読み直すまで切り替えられない
  const locked =
    save?.kind === 'saving' ||
    (failed !== null && !canRetry(failed.failure) && failed.failure.code !== 'INVALID');
  return (
    <article class="admin__row" aria-label={product.name}>
      <button
        type="button"
        class="admin__row-open"
        aria-label={`${product.name}を編集`}
        disabled={props.busy}
        onClick={() => props.onEdit()}
      >
        <span class="admin__row-title">{product.name}</span>
        <span class="admin__meta">{props.price}</span>
      </button>
      <div class="admin__flags">
        {FLAGS.map(([flag, label]) => (
          <label key={flag} class="admin__check">
            <input
              type="checkbox"
              checked={product[flag]}
              disabled={locked}
              // 保存に失敗した切り替えが残っていれば、一緒に送る
              onChange={() => props.onSave({ ...unsavedFlags(save), [flag]: !product[flag] })}
            />
            {label}
          </label>
        ))}
        {save && save.kind !== 'failed' ? (
          <span class="admin__meta" role="status">
            {save.kind === 'saving' ? '保存中' : '保存済み'}
          </span>
        ) : null}
      </div>
      {failed ? (
        <SaveFailure
          flags={failed.flags}
          failure={failed.failure}
          busy={props.busy}
          onRetry={() => props.onSave(failed.flags)}
          onEdit={props.onEdit}
          onReload={props.onReload}
        />
      ) : null}
    </article>
  );
}

function SaveFailure(props: {
  flags: Flags;
  failure: Failure;
  busy: boolean;
  onRetry: () => void;
  onEdit: (error: ValidationError) => void;
  onReload: () => void;
}) {
  const { failure } = props;
  const reload = { label: '再読み込み', run: props.onReload, disabled: props.busy };
  if (failure.code === 'CONFLICT') return <FailureBand title={UPDATED_ELSEWHERE} action={reload} />;
  const names = FLAGS.filter(([flag]) => flag in props.flags).map(([, label]) => label);
  // places が空の誤りは、保存先の行がない（validation.md §3）
  const fixable = failure.code === 'INVALID' && failure.errors.every((e) => e.places.length > 0);
  return (
    <FailureBand
      title={`${names.join('・')}の保存失敗`}
      body={failureText(failure, '保存')}
      action={
        canRetry(failure)
          ? { label: '再保存', run: props.onRetry }
          : fixable
            ? {
                label: '豆を編集',
                run: () => props.onEdit(failure.errors[0]!),
                disabled: props.busy,
              }
            : canReload(failure)
              ? reload
              : undefined
      }
    />
  );
}
