// 豆フォーム（docs/to-be/admin-requirements.md §5.3）。
import { useEffect, useRef, useState } from 'preact/hooks';
import type { BandRow, ItemRow, ItemValue, OptionColumn, ProductRow } from '../../../shared/types';
import { attempt, type Attempt } from '../api/attempt';
import type { AdminApi } from '../api/types';
import { yen } from '../domain/format';
import { numberCell, numberText, productErrors, type FieldErrors } from '../domain/form-errors';
import { groupOf, itemUnits } from '../domain/ordering';
import type { ScreenProps } from './AdminRoot';
import {
  findById,
  focusOf,
  isChoice,
  optionsOf,
  useCatalogRows,
  type CatalogRows,
} from './catalog-rows';
import { AddLink, CheckField, Choices, EditorScreen, RadioField, TextField } from './form-parts';
import { IconField, IconPicker } from './icon-parts';
import { Loading, LoadFailure, Screen, Section, TitleBar } from './parts';
import { ProductListScreen } from './ProductListScreen';
import type { EditTarget } from './routes';
import { useEditor } from './use-editor';

type Form = Omit<ProductRow, 'id' | 'revision' | 'price100g'> & {
  useCategoryPrice: boolean;
  price: string;
  /** このフォームで足した候補。項目の ID から名前。 */
  added: Record<string, string[]>;
};

const formOf = (p: ProductRow | null): Form => ({
  name: p?.name ?? '',
  category: p?.category ?? '',
  icon: p?.icon ?? '',
  description: p?.description ?? '',
  visible: p?.visible ?? false,
  soldOut: p?.soldOut ?? false,
  isNew: p?.isNew ?? false,
  values: p?.values ?? {},
  useCategoryPrice: p === null || p.price100g === null,
  price: numberText(p?.price100g ?? null),
  added: {},
});

const emptyValue = (item: ItemRow): ItemValue =>
  isChoice(item) ? [] : item.kind === '有無' ? false : null;
const selectedOf = (form: Form, item: ItemRow): string[] => {
  const value = form.values[item.id];
  return Array.isArray(value) ? value : [];
};

export function ProductFormScreen(props: ScreenProps & { target: EditTarget | null }) {
  const { api, nav, target } = props;
  const { state, reload } = useCatalogRows(api, true);
  if (state.kind !== 'ready') {
    return (
      <Screen
        header={<TitleBar title={target ? '豆を編集' : '豆を追加'} onBack={nav.back} close />}
      >
        {state.kind === 'loading' ? (
          <Loading />
        ) : (
          <LoadFailure failure={state.failure} onReload={reload} />
        )}
      </Screen>
    );
  }
  const product = target && findById(state.data.products, target);
  // 対象がシートから消えているとき（admin-api.md §5.5）
  if (target && !product) return <ProductListScreen {...props} />;
  return (
    <ProductForm
      api={api}
      nav={nav}
      rows={state.data}
      product={product ?? null}
      focus={focusOf(target)}
      onReload={reload}
    />
  );
}

/** 足した候補を先に保存してから、豆を保存する（admin-api.md §2）。columns は、読んだ後に保存した候補の列。 */
async function saveForm(
  api: AdminApi,
  rows: CatalogRows,
  product: ProductRow | null,
  form: Form,
  columns: Map<string, OptionColumn>,
): Promise<Attempt<unknown>> {
  for (const item of rows.items.filter(isChoice)) {
    const added = form.added[item.id] ?? [];
    let name = item.name;
    let column = columns.get(item.id) ?? rows.optionColumns.find((c) => c.item === item.name);
    for (let sends = 1; ; sends++) {
      const { options = [], revision = 0 } = column ?? {};
      const missing = added.filter((a) => !options.includes(a));
      if (missing.length === 0) break;
      const result = await attempt(
        api.call('saveOptions', {
          item: name,
          revision,
          options: [
            ...options.map((o) => ({ name: o, previousName: o })),
            ...missing.map((m) => ({ name: m, previousName: null })),
          ],
        }),
      );
      if (result.ok) {
        const { revision: next } = result.data;
        columns.set(item.id, { item: name, options: [...options, ...missing], revision: next });
        break;
      }
      // ほかの画面が候補を変えていたら、読み直した候補に足して1回だけ送り直す
      if (result.failure.code !== 'CONFLICT' || sends > 1) return result;
      const fresh = await attempt(api.call('listProducts', {}));
      if (!fresh.ok) return fresh;
      const now = fresh.data.items.find((i) => i.id === item.id);
      if (!now) return result;
      name = now.name;
      column = fresh.data.optionColumns.find((c) => c.item === name);
    }
  }
  const { useCategoryPrice, price, added: _added, values, ...rest } = form;
  const fields = {
    ...rest,
    price100g: useCategoryPrice ? null : (numberCell(price) as number),
    values: Object.fromEntries(rows.items.map((i) => [i.id, values[i.id] ?? emptyValue(i)])),
  };
  return attempt(
    api.call(
      'saveProduct',
      product
        ? { id: product.id, revision: product.revision, fields }
        : { id: null, revision: null, fields },
    ),
  );
}

function validateForm(rows: CatalogRows, product: ProductRow | null, form: Form): FieldErrors {
  const { useCategoryPrice, price, added, ...fields } = form;
  const optionColumns = rows.items.filter(isChoice).map((item) => ({
    item: item.name,
    options: [...optionsOf(rows, item), ...(added[item.id] ?? [])],
    revision: 0,
  }));
  const errors = productErrors(
    {
      ...fields,
      id: product?.id ?? '',
      revision: 0,
      price100g: useCategoryPrice ? null : numberCell(price),
    },
    { ...rows, optionColumns },
  );
  if (!useCategoryPrice && price.trim() === '') errors['100g価格'] = '0以上の整数';
  return errors;
}

function ProductForm(
  props: Pick<ScreenProps, 'api' | 'nav'> & {
    rows: CatalogRows;
    product: ProductRow | null;
    focus: string | null;
    onReload: () => void;
  },
) {
  const { api, nav, rows, product } = props;
  const columns = useRef(new Map<string, OptionColumn>());
  const [picking, setPicking] = useState(false);
  const [bands, setBands] = useState<BandRow[]>([]);
  const editor = useEditor<Form>({
    initial: formOf(product),
    validate: (form) => validateForm(rows, product, form),
    known: ['名前', 'カテゴリ', '100g価格', 'アイコン', ...rows.items.map((i) => `item:${i.id}`)],
    save: (form) => saveForm(api, rows, product, form, columns.current),
    onDone: nav.back,
    focus: props.focus,
  });
  const { value: form, set, errors } = editor;
  // 区分けの名前は選んだ段の補足なので、読めなくても入力を止めない
  useEffect(() => {
    void attempt(api.call('getDisplaySettings', {})).then((r) => {
      if (r.ok) setBands(r.data.bands);
    });
  }, []);

  if (picking) {
    return (
      <IconPicker
        current={form.icon}
        icons={rows.icons}
        onClose={() => setPicking(false)}
        onSelect={(icon) => {
          set({ icon });
          setPicking(false);
        }}
      />
    );
  }

  const setValue = (item: ItemRow, value: ItemValue) =>
    set({ values: { ...form.values, [item.id]: value } });
  const itemField = (item: ItemRow) => (
    <ItemField
      key={item.id}
      item={item}
      form={form}
      options={optionsOf(rows, item)}
      bands={bands}
      error={errors[`item:${item.id}`]}
      onChange={(value) => setValue(item, value)}
      onOptions={(selected, added) =>
        set({
          values: { ...form.values, [item.id]: selected },
          added: { ...form.added, [item.id]: added },
        })
      }
    />
  );

  return (
    <EditorScreen
      title={product ? '豆を編集' : '豆を追加'}
      editor={editor}
      sheet
      onClose={nav.back}
      onReload={props.onReload}
      header={
        <button
          type="button"
          class="admin__link"
          disabled={editor.busy}
          onClick={() =>
            editor.leave(() =>
              nav.open({ name: 'editor', place: { screen: '商品の共通設定' }, target: null }),
            )
          }
        >
          商品の共通設定
        </button>
      }
    >
      <Section name="基本情報">
        <TextField
          label="名前"
          field="名前"
          required
          value={form.name}
          error={errors['名前']}
          placeholder="例: エチオピア イルガチェフェ ウォッシュド"
          onInput={(name) => set({ name })}
        />
        <RadioField
          label="価格カテゴリ"
          field="カテゴリ"
          options={rows.categories.map((c) => ({
            value: c.name,
            text: c.name,
            note: c.price100g === null ? '' : `100g ${yen(c.price100g)}`,
          }))}
          value={form.category}
          error={errors['カテゴリ']}
          onSelect={(category) => set({ category })}
        />
        <CheckField
          label="価格カテゴリの価格を使う"
          checked={form.useCategoryPrice}
          onChange={(useCategoryPrice) => set({ useCategoryPrice })}
        />
        {form.useCategoryPrice ? null : (
          <TextField
            label="100g価格"
            field="100g価格"
            unit="円"
            required
            value={form.price}
            error={errors['100g価格']}
            onInput={(price) => set({ price })}
          />
        )}
      </Section>
      <Section name="商品説明">
        <TextField
          label="説明文"
          field="説明"
          multiline
          value={form.description}
          placeholder="豆の特徴を入力"
          onInput={(description) => set({ description })}
        />
      </Section>
      <Section name="味の目安">
        {itemUnits(rows.items).map((unit) =>
          unit.grouped ? (
            <div key={unit.id}>
              <h3 class="admin__group">{groupOf(unit.items[0]!)}</h3>
              {unit.items.map(itemField)}
            </div>
          ) : (
            itemField(unit.items[0]!)
          ),
        )}
      </Section>
      <Section name="アイコン">
        <IconField
          labelHidden
          name={form.icon}
          icons={rows.icons}
          error={errors['アイコン']}
          onChange={() => setPicking(true)}
        />
      </Section>
      <Section name="メニューでの扱い">
        {/* 新しい豆は、表示しない状態で保存する（R-13） */}
        <CheckField
          label="表示"
          toggle
          checked={form.visible}
          disabled={product === null}
          onChange={(visible) => set({ visible })}
        />
        <Choices
          label="売り切れ・NEW"
          field="売り切れ・NEW"
          look="chips"
          options={['売り切れ', 'NEW']}
          selected={[...(form.soldOut ? ['売り切れ'] : []), ...(form.isNew ? ['NEW'] : [])]}
          onToggle={(option) =>
            set(option === 'NEW' ? { isNew: !form.isNew } : { soldOut: !form.soldOut })
          }
        />
      </Section>
    </EditorScreen>
  );
}

/** 項目の種類に合う入力欄。種類を読めない項目は出さない（商品の共通設定で直す）。 */
function ItemField(props: {
  item: ItemRow;
  form: Form;
  options: string[];
  bands: BandRow[];
  error: string | undefined;
  onChange: (value: ItemValue) => void;
  onOptions: (selected: string[], added: string[]) => void;
}) {
  const { item, form, error } = props;
  const value = form.values[item.id];
  const field = `item:${item.id}`;
  if (item.kind === '') return null;
  if (item.kind === '有無') {
    return (
      <CheckField
        label={item.name}
        toggle
        field={field}
        error={error}
        checked={value === true}
        onChange={props.onChange}
      />
    );
  }
  if (item.kind === '段階評価') {
    const level = typeof value === 'number' ? value : null;
    const band = props.bands.find(
      (b) => b.item === item.name && level !== null && level >= b.from! && level <= b.to!,
    );
    return (
      <Choices
        label={item.name}
        field={field}
        look="segment"
        options={Array.from({ length: item.levels ?? 0 }, (_, i) => String(i + 1))}
        selected={level === null ? [] : [String(level)]}
        note={band?.name}
        ends={[item.endLow, item.endHigh]}
        error={error}
        onToggle={(o) => props.onChange(Number(o) === level ? null : Number(o))}
      />
    );
  }
  const added = form.added[item.id] ?? [];
  const selected = selectedOf(form, item);
  // 足したばかりの候補は、選んでいるものだけを候補に足す
  const change = (next: string[], candidates = added) =>
    props.onOptions(
      next,
      candidates.filter((c) => next.includes(c)),
    );
  const select = (option: string): string[] =>
    item.kind === '選択式（単一選択）' ? [option] : [...selected, option];
  return (
    <Choices
      label={item.name}
      field={field}
      look="chips"
      options={[...new Set([...props.options, ...added, ...selected])]}
      selected={selected}
      error={error}
      onToggle={(o) => change(selected.includes(o) ? selected.filter((s) => s !== o) : select(o))}
    >
      <AddOption
        onAdd={(text) => {
          const name = text.trim();
          if (name === '' || selected.includes(name)) return;
          change(select(name), props.options.includes(name) ? added : [...added, name]);
        }}
      />
    </Choices>
  );
}

function AddOption(props: { onAdd: (name: string) => void }) {
  const [name, setName] = useState<string | null>(null);
  if (name === null) return <AddLink label="候補を追加" onClick={() => setName('')} />;
  const add = () => {
    props.onAdd(name);
    setName(null);
  };
  return (
    <div class="admin__add-option">
      <TextField
        label="候補の名前"
        labelHidden
        field="新しい候補"
        placeholder="候補の名前を入力"
        value={name}
        onInput={setName}
        onEnter={add}
      />
      <button type="button" class="admin__button" onClick={add}>
        追加
      </button>
    </div>
  );
}
