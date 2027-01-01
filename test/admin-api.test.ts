// T2-5（#59）管理画面の操作の一覧と入出力。型（src/shared/admin-api.ts）、モック（mock/admin/）、
// 仕様（docs/to-be/spec/admin-api.md）が食い違わないことを確認する。
// 型の性質は expectTypeOf と @ts-expect-error で確かめる（npm run typecheck で落ちる）。
// 実装（所有アカウント認証、ロック、更新番号の照合、ハッシュの計算）のテストは T4-0、T4-8、T4-9 で書く。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  ADMIN_OPS,
  BUNDLE_ADMIN_HTML,
  DO_GET_PAGE,
  LOADER_OPS,
  MODULE_OPS,
  REJECTION_CODES,
  UPLOAD_FIELDS,
  UPLOAD_OPS,
  type AdminOrder,
  type AdminRejection,
  type LoaderOpMap,
  type LoaderRejection,
  type LoaderRequest,
  type ModuleOpMap,
  type ModuleRequest,
  type PublishChanges,
  type RejectionCode,
  type UploadOp,
} from '../src/shared/admin-api';
import { SCHEMA_VERSION } from '../src/shared/types';
import {
  boundaries,
  loaderData,
  loaderRequests,
  moduleData,
  moduleRequests,
  rejections,
} from '../mock/admin/examples';

const root = resolve(__dirname, '..');
const doc = readFileSync(resolve(root, 'docs/to-be/spec/admin-api.md'), 'utf8');
const allRejections: AdminRejection[] = Object.values(rejections).flat();
const strings = (v: unknown): string[] =>
  typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : [];
const hasKey = (v: unknown, key: string): boolean =>
  !!v && typeof v === 'object' && (key in v || Object.values(v).some((x) => hasKey(x, key)));

describe('シナリオ: 管理画面の要件の操作が、一覧にすべてある', () => {
  it('すべての操作に、呼び出しの JSON の例と成功の例がある', () => {
    expect(Object.keys(loaderRequests).sort()).toEqual([...LOADER_OPS].sort());
    expect(Object.keys(loaderData).sort()).toEqual([...LOADER_OPS].sort());
    expect(Object.keys(moduleRequests).sort()).toEqual([...MODULE_OPS].sort());
    expect(Object.keys(moduleData).sort()).toEqual([...MODULE_OPS].sort());
  });

  it('呼び出しの JSON の例の op が、鍵の操作の名前と同じ', () => {
    for (const [name, req] of Object.entries({ ...loaderRequests, ...moduleRequests })) {
      expect(req.op).toBe(name);
    }
  });

  it('すべての操作の名前が、仕様の文書に書かれている', () => {
    for (const op of ADMIN_OPS) expect(doc, op).toContain(`\`${op}\``);
  });

  it('操作の名前に重なりがない', () => {
    expect(new Set(ADMIN_OPS).size).toBe(ADMIN_OPS.length);
  });
});

describe('シナリオ: ローダーの処理が、モジュールの操作と分かれている', () => {
  it('ローダーの処理とモジュールの操作は重ならず、和が全体の一覧になる', () => {
    expect(LOADER_OPS.filter((o) => (MODULE_OPS as readonly string[]).includes(o))).toEqual([]);
    expect([...ADMIN_OPS].sort()).toEqual([...LOADER_OPS, ...MODULE_OPS].sort());
  });

  it('ローダーの処理は、今のバージョン、システムを更新の確認と実行の2つ、戻すの4つ', () => {
    expect([...LOADER_OPS]).toEqual([
      'getSystemVersion',
      'checkSystemUpdate',
      'applySystemUpdate',
      'rollbackSystem',
    ]);
  });

  it('システムを更新は、確認の呼び出しと更新の呼び出しに分かれ、更新は確認したバージョンを受け取る', () => {
    expect(LOADER_OPS).toContain('checkSystemUpdate');
    expect(LOADER_OPS).toContain('applySystemUpdate');
    expect(loaderRequests.applySystemUpdate.args.expectedVersion).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

describe('シナリオ: 拒否するときの形が、理由ごとに決まっている', () => {
  it('拒否の理由ごとに、モックが1つ以上ある', () => {
    expect(Object.keys(rejections).sort()).toEqual([...REJECTION_CODES].sort());
    for (const code of REJECTION_CODES) expect(rejections[code].length).toBeGreaterThan(0);
  });

  it('拒否はすべて code と、開発者向けの短い説明 detail を持つ', () => {
    for (const r of allRejections) {
      expect(r.ok).toBe(false);
      expect(typeof r.detail).toBe('string');
      expect(r.detail.length).toBeGreaterThan(0);
    }
    expectTypeOf<AdminRejection['code']>().toEqualTypeOf<RejectionCode>();
    expectTypeOf<(typeof REJECTION_CODES)[number]>().toEqualTypeOf<RejectionCode>();
  });

  it('先に別の保存があったときは、今の更新番号を行ごとに返す（設定は欄名）', () => {
    for (const r of rejections.CONFLICT) {
      expect(Object.keys(r.currentRevisions).length).toBeGreaterThan(0);
      for (const n of Object.values(r.currentRevisions)) expect(Number.isInteger(n)).toBe(true);
    }
    expect(rejections.CONFLICT.some((r) => 'accepting' in r.currentRevisions)).toBe(true);
  });

  it('拒否の例にメールアドレス（@）を含む文字列がない', () => {
    for (const r of allRejections) for (const s of strings(r)) expect(s).not.toContain('@');
  });

  it('入力の誤りは、入力欄へ移れる場所（tab、places、column）を持つ。保存先の行が0行のときは places が空', () => {
    for (const r of rejections.INVALID) {
      expect(r.errors.length).toBeGreaterThan(0);
      for (const e of r.errors) {
        expect(typeof e.tab).toBe('string');
        expect(Array.isArray(e.places)).toBe(true);
        for (const text of [e.message, e.target, e.content]) expect(text).not.toBe('');
      }
    }
    expect(rejections.INVALID.some((r) => r.errors.some((e) => e.places.length === 0))).toBe(true);
  });

  it('画面のバージョンの確認の拒否は、ローダーの処理の拒否に含まれない', () => {
    expectTypeOf<Extract<LoaderRejection, { code: 'OUTDATED' }>>().toEqualTypeOf<never>();
    expectTypeOf<Extract<AdminRejection, { code: 'OUTDATED' }>>().not.toEqualTypeOf<never>();
  });

  it('例外のときの FAILED は、ローダーの処理も返せる。detail は固定の文で、例外の文を入れない', () => {
    expectTypeOf<Extract<LoaderRejection, { code: 'FAILED' }>>().not.toEqualTypeOf<never>();
    for (const r of rejections.FAILED) expect(r.detail).toMatch(/^[a-z ]+: op=\w+$/);
  });

  it('仕様の文書に、すべての code が書かれている', () => {
    for (const code of REJECTION_CODES) expect(doc, code).toContain(`\`${code}\``);
  });
});

describe('シナリオ: 保存の操作が更新番号を受け取る', () => {
  const saveOps = [
    'saveProduct',
    'setProductFlags',
    'deleteProducts',
    'saveSettings',
    'saveCategory',
    'deleteCategory',
    'saveDelivery',
    'saveOrderChoices',
    'saveAddedIcon',
    'deleteAddedIcon',
    'reorderRows',
    'saveItem',
    'deleteItem',
    'renameGroup',
    'saveOptions',
    'saveBand',
    'deleteBand',
    'saveFilter',
    'saveSort',
    'saveText',
  ] as const;

  it('保存の操作の呼び出しの JSON の例は、読んだときの更新番号を持つ', () => {
    for (const op of saveOps) expect(hasKey(moduleRequests[op].args, 'revision'), op).toBe(true);
  });

  it('受付の保存は、目的の状態の3つと、読んだときの更新番号の3つを受け取る', () => {
    const { values, revisions } = moduleRequests.saveReception.args;
    expect(Object.keys(revisions)).toEqual(Object.keys(values));
  });

  it('並び替えの保存は、読んだときの並びの行の ID と更新番号の組をすべて受け取る', () => {
    const { before, after } = moduleRequests.reorderRows.args;
    expect(before.map((b) => b.id)).toEqual([...after].reverse());
    for (const b of before) expect(Number.isInteger(b.revision)).toBe(true);
  });

  it('候補の保存は、名前を変えた候補の元の名前を previousName で送り、新しい候補は null', () => {
    const { options } = moduleRequests.saveOptions.args;
    expect(options.some((o) => o.previousName === null)).toBe(true);
    expect(options.some((o) => o.previousName !== null && o.previousName !== o.name)).toBe(true);
  });

  it('グループの名前の変更は、そのグループに属していた項目の行の ID と更新番号を送る', () => {
    const { items } = moduleRequests.renameGroup.args;
    expect(items.length).toBeGreaterThan(0);
    for (const i of items) expect(Number.isInteger(i.revision)).toBe(true);
  });

  it('注文の状態の変更は受付番号で探し、更新番号を持たない', () => {
    expect(hasKey(moduleRequests.setOrderStatus.args, 'revision')).toBe(false);
    expect(moduleRequests.setOrderStatus.args.orderNo).toMatch(/^\d{6}-\d{2}$/);
  });

  it('入金の確認の記録は受付番号で探し、更新番号を持たない', () => {
    expect(hasKey(moduleRequests.setOrderPayment.args, 'revision')).toBe(false);
    expect(moduleRequests.setOrderPayment.args.orderNo).toMatch(/^\d{6}-\d{2}$/);
  });

  it('新しい豆の保存は、振った豆の ID と新しい更新番号を返す', () => {
    expect(boundaries.createdProduct.data.id).toMatch(/^b[0-9a-z]{8}$/);
    expect(boundaries.createdProduct.data.revision).toBeGreaterThanOrEqual(1);
  });
});

describe('シナリオ: 保存の操作は、ロックを取れなければ拒否する', () => {
  it('ロックが取れない理由 BUSY があり、モジュールの操作もローダーの処理も返せる（実装のテストは T4-8）', () => {
    expect(rejections.BUSY.length).toBeGreaterThan(0);
    expectTypeOf<Extract<LoaderRejection, { code: 'BUSY' }>>().not.toEqualTypeOf<never>();
    expectTypeOf<Extract<AdminRejection, { code: 'BUSY' }>>().not.toEqualTypeOf<never>();
  });
});

describe('シナリオ: 変更点の確認が下書きを表す値を返し、公開がその値を受け取る', () => {
  it('確認が返す draftHash は小文字の16進の64字で、公開の引数に同じ値を渡せる', () => {
    const { draftHash } = moduleData.previewPublish;
    expect(draftHash).toMatch(/^[0-9a-f]{64}$/);
    expect(moduleRequests.publish.args.draftHash).toBe(draftHash);
    expectTypeOf<ModuleOpMap['publish']['args']['draftHash']>().toEqualTypeOf<string>();
    expectTypeOf<ModuleOpMap['previewPublish']['data']['draftHash']>().toEqualTypeOf<string>();
  });

  it('値が今の下書きと違うときの拒否 DRAFT_CHANGED がある', () => {
    expect(rejections.DRAFT_CHANGED.length).toBeGreaterThan(0);
  });
});

describe('シナリオ: 画面のバージョンの確認は、モジュールの操作だけに行う', () => {
  it('モジュールの操作の呼び出しの JSON の例は systemVersion を持ち、ローダーの処理の呼び出しの JSON の例は持たない', () => {
    for (const req of Object.values(moduleRequests))
      expect(req.systemVersion).toMatch(/^\d+\.\d+\.\d+$/);
    for (const req of Object.values(loaderRequests)) expect('systemVersion' in req).toBe(false);
  });

  it('型でも、モジュールの操作は systemVersion が要り、ローダーの処理は持てない', () => {
    const mod = (r: ModuleRequest<'getHome'>) => r;
    const loader = (r: LoaderRequest<'getSystemVersion'>) => r;
    // @ts-expect-error モジュールの操作の呼び出しの JSON に systemVersion がない
    const a = mod({ op: 'getHome', args: {} });
    // @ts-expect-error ローダーの処理の呼び出しの JSON に systemVersion は置けない
    const b = loader({ op: 'getSystemVersion', systemVersion: '1', args: {} });
    expect([a, b]).toHaveLength(2);
  });
});

/** モックの中の、変更内容の確認の変更点を、すべて集める。 */
const allChanges = Object.values({ ...boundaries, preview: { data: moduleData.previewPublish } })
  .flatMap((b) => ('data' in b && 'changes' in b.data ? [b.data.changes] : []))
  .map((c): PublishChanges => c);

describe('シナリオ: 公開の操作が、検証の誤りと変更点を返す', () => {
  it('変更点の例の件数は、画面の行の数（注文できる量、案内文、表示設定の行と、ほかの欄の件数の和）と同じ', () => {
    expect(allChanges.length).toBeGreaterThanOrEqual(5);
    for (const c of allChanges) {
      const single = [c.amounts.length > 0, c.guideChanged, c.display.length > 0, c.otherChanged];
      const lists = [
        c.categories,
        c.items,
        c.deliveries,
        c.orderChoices,
        c.options,
        c.iconImages,
        c.orderChanged,
        c.products,
      ];
      const rows = single.filter(Boolean).length + lists.flat().length;
      expect(c.count).toBe(rows);
    }
  });

  it('変更点の例に、豆とカテゴリと受け取り方法と候補の、すべての状態がある', () => {
    const { changes } = boundaries.manyChanges.data;
    const states = (rows: readonly { state: string }[]) => rows.map((r) => r.state).sort();
    expect(states(changes.products)).toEqual(['changed', 'deleted', 'hidden', 'shown']);
    expect(states(changes.categories)).toEqual(['added', 'changed', 'deleted']);
    expect(states(changes.items)).toEqual(['added', 'changed', 'deleted']);
    expect(states(changes.deliveries)).toEqual(['changed', 'disabled']);
    expect(states(changes.orderChoices[0]!.values)).toEqual(['changed', 'enabled']);
  });

  it('ホームと豆の一覧の件数の例は、変更内容の確認の件数と同じ', () => {
    const { count } = moduleData.previewPublish.changes;
    expect(moduleData.getHome.unpublishedCount).toBe(count);
    expect(moduleData.listProducts.unpublishedCount).toBe(count);
    expect(moduleData.getUnpublishedCount.unpublishedCount).toBe(count);
  });

  it('検証の誤りは INVALID の誤りの一覧（場所つき）で返す', () => {
    expect(rejections.INVALID[0]!.errors[0]).toMatchObject({
      tab: '豆',
      column: '項目の値',
      target: 'ケニア',
      content: '焙煎度が空です',
    });
  });

  it('初めての公開（公開中のメニューがない）と、変更点が何もない確認の例がある', () => {
    expect(boundaries.firstPublish.data.changes.firstPublish).toBe(true);
    expect(boundaries.firstPublish.data.changes.startsAccepting).toBe(true);
    expect(boundaries.noChanges.data.changes.count).toBe(0);
    expect(boundaries.republishOnly.data).toMatchObject({
      changes: { count: 0 },
      needsRepublish: true,
    });
  });
});

describe('シナリオ: 写真のための入口が、操作の名前を form の隠した入力欄で受け取る', () => {
  it('操作の名前は隠した入力欄 op、画面のシステムのバージョンは systemVersion で送る', () => {
    const names = Object.values(UPLOAD_FIELDS);
    expect(names.every((n) => n.length > 0)).toBe(true);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(doc, n).toContain(`\`${n}\``);
  });

  it('今は使う操作がない', () => {
    expect(UPLOAD_OPS).toEqual([]);
    expectTypeOf<UploadOp>().toEqualTypeOf<never>();
  });
});

describe('シナリオ: モックがすべて型に合う', () => {
  it('モックは JSON にして戻しても同じ（Date、undefined、関数を含まない）', () => {
    const all = { loaderRequests, loaderData, moduleRequests, moduleData, rejections, boundaries };
    expect(JSON.parse(JSON.stringify(all))).toEqual(all);
  });

  it('型に合うことは npm run typecheck が確認する（satisfies）。境界の例が揃う', () => {
    expect(boundaries.noProducts.data.products).toEqual([]);
    expect(boundaries.noOrders.data.orders).toEqual([]);
    expect(boundaries.blankFields.args.fields.description).toBe('');
    expect(boundaries.conflict.code).toBe('CONFLICT');
    expect(boundaries.nothingToRollBack.data.result).toBe('nothingToRollBack');
  });
});

describe('ローダーとモジュールの取り決め', () => {
  it('doGet の引数 page が管理画面と復旧用のページを選び、管理画面の HTML の名前が決まっている', () => {
    expect(DO_GET_PAGE).toEqual({ param: 'page', admin: 'admin', recovery: 'recovery' });
    expect(BUNDLE_ADMIN_HTML.length).toBeGreaterThan(0);
    expect(doc).toContain(`\`${BUNDLE_ADMIN_HTML}\``);
    expect(doc).toContain(`\`${DO_GET_PAGE.param}=${DO_GET_PAGE.admin}\``);
  });
});

describe('注文の一覧は、端末に結び付く値を返さない', () => {
  it('モックの注文に、requestId、deviceId、favoriteIds がない', () => {
    const order = moduleData.listOrders.orders[0];
    expect(order).toBeDefined();
    for (const key of ['requestId', 'deviceId', 'favoriteIds'])
      expect(key in (order ?? {}), key).toBe(false);
  });
});

describe('D23 拒否する理由に NOT_SET_UP を足した', () => {
  const section = doc.slice(doc.indexOf('## 4. 拒否する理由'), doc.indexOf('## 5. 操作の一覧'));
  const documented = [...section.matchAll(/^\| `([A-Z_]+)` \|/gm)].map((m) => m[1]);

  it('D23 REJECTION_CODES は10個で NOT_SET_UP を含み、admin-api.md §4 の表の code と同じ', () => {
    expect(REJECTION_CODES).toHaveLength(10);
    expect(REJECTION_CODES).toContain('NOT_SET_UP');
    expect([...REJECTION_CODES].sort()).toEqual([...documented].sort());
  });

  it('D23 LoaderRejection も adminCall の拒否（AdminRejection）も NOT_SET_UP を含む（型）', () => {
    expectTypeOf<Extract<LoaderRejection, { code: 'NOT_SET_UP' }>>().not.toEqualTypeOf<never>();
    expectTypeOf<Extract<AdminRejection, { code: 'NOT_SET_UP' }>>().not.toEqualTypeOf<never>();
  });

  it('D23 getSystemVersion の activeSlot は A か B（null を持たない。型）', () => {
    expectTypeOf<LoaderOpMap['getSystemVersion']['data']['activeSlot']>().toEqualTypeOf<
      'A' | 'B'
    >();
    expect(loaderData.getSystemVersion.activeSlot).toBe('A');
  });

  // #61
  it('D23 getSystemVersion の previousVersion は string か null（型）', () => {
    expectTypeOf<LoaderOpMap['getSystemVersion']['data']['previousVersion']>().toEqualTypeOf<
      string | null
    >();
    expect(loaderData.getSystemVersion.previousVersion).toBeNull();
  });

  // #61
  it('復旧用のページの URL の引数の名前に GAS の予約語 c と sid を使わない', () => {
    expect(['c', 'sid']).not.toContain(DO_GET_PAGE.param);
  });

  it('D23 NOT_SET_UP の拒否の例がある', () => {
    expect(rejections.NOT_SET_UP.length).toBeGreaterThan(0);
  });
});

// T3-5（#110）注文時の選択肢、送料無料になる豆代。変更点の計算（T4-8）と一覧への書き出し（T4-8）、画面（T5-4）はここでは確かめない。
// 型と、モックの例と、仕様の文書が食い違わないことだけを確かめる。
/** モックの中の、注文の明細（AdminOrder の lines の要素）を、すべて集める。 */
const collectOrderLines = (v: unknown): AdminOrder['lines'] =>
  !v || typeof v !== 'object'
    ? []
    : [
        ...('orders' in v && Array.isArray(v.orders)
          ? (v.orders as AdminOrder[]).flatMap((o) => o.lines)
          : []),
        ...Object.values(v).flatMap(collectOrderLines),
      ];

// #110
describe('シナリオ: 通知メールの明細と管理画面の注文の一覧の明細に、選んだ候補と料金が出る', () => {
  it('注文の一覧の明細は、豆の名前、量、100g価格、小計に加えて、choices と choicesFee を持つ', () => {
    type Line = AdminOrder['lines'][number];
    expectTypeOf<Line['choices']>().toEqualTypeOf<Record<string, string>>();
    expectTypeOf<Line['choicesFee']>().toEqualTypeOf<number>();
    expectTypeOf<Line>().toHaveProperty('productName');
    expectTypeOf<Line>().toHaveProperty('lineTotal');
    expect(true).toBe(true);
  });

  it('モックの注文の一覧に、選んだ候補（中挽き）と選択肢の料金（50円）がある明細がある', () => {
    const lines = collectOrderLines({ moduleData, boundaries });
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.some((l) => l.choices['挽き方'] === '中挽き' && l.choicesFee === 50)).toBe(true);
  });

  it('モックの明細は、すべて choices と choicesFee を持ち、選んだ候補がない明細は、空の対応と、料金 0 以上', () => {
    for (const l of collectOrderLines({ moduleData, boundaries })) {
      expect(typeof l.choices).toBe('object');
      expect(Number.isInteger(l.choicesFee) && l.choicesFee >= 0).toBe(true);
    }
  });

  it('小計は、選択肢の料金を含む（豆の代金に、料金を足した額）', () => {
    const l = collectOrderLines({ moduleData, boundaries }).find((x) => x.choicesFee > 0);
    expect(l).toBeDefined();
    if (!l) return;
    expect(l.lineTotal).toBe(Math.round((l.price100g * l.grams) / 100) + l.choicesFee);
  });
});

// T4-13（#164）注文時の選択肢と足したアイコンの操作。実装のテストは T4-13 の実装で書く。
// #164
describe('シナリオ: 注文時の選択肢とアイコンの操作が、操作の一覧にある', () => {
  const section = doc.slice(doc.indexOf('### 5.12'), doc.indexOf('## 6. 例'));

  it('5つの操作が MODULE_OPS と、仕様の §5.12 にある', () => {
    for (const op of [
      'getOrderChoices',
      'saveOrderChoices',
      'listAddedIcons',
      'saveAddedIcon',
      'deleteAddedIcon',
    ] as const) {
      expect(MODULE_OPS).toContain(op);
      expect(section, op).toContain(`\`${op}\``);
    }
  });

  it('足したアイコンの保存の名前は頭のない名前で、読み出しは頭つきの名前を返す', () => {
    expect(moduleRequests.saveAddedIcon.args.fields.name.startsWith('追加_')).toBe(false);
    for (const icon of moduleData.listAddedIcons.icons) expect(icon.name).toMatch(/^追加_./);
  });

  it('足したアイコンの名前を変えた保存は、書き換えた豆とカテゴリを rewrittenTabs で返す', () => {
    expect(boundaries.renamedAddedIcon.data.rewrittenTabs).toEqual(['豆', 'カテゴリ']);
    expect(moduleData.saveOrderChoices.values.map((v) => v.revision)).toEqual([2, 1]);
  });

  it('使われているアイコンの削除は、使っている行ごとの INVALID で返す', () => {
    const [e] = boundaries.addedIconInUse.errors;
    expect(e).toMatchObject({ tab: '豆', column: 'アイコン' });
    expect(e!.places.length).toBe(1);
  });

  it('注文時の選択肢の行を消す操作はない', () => {
    expect((MODULE_OPS as readonly string[]).some((o) => /^delete.*OrderChoice/.test(o))).toBe(
      false,
    );
  });
});

// #282
describe('シナリオ: 表示設定のタブ、サーバー操作、`PublishChanges.display` を残したまま管理画面から使わないと明記する', () => {
  const NAME =
    'シナリオ: 表示設定のタブ、サーバー操作、`PublishChanges.display` を残したまま管理画面から使わないと明記する';
  const UNUSED = [
    'renameGroup',
    'saveBand',
    'deleteBand',
    'saveFilter',
    'saveSort',
    'saveText',
  ] as const;

  it(`${NAME}（6つの操作はモジュールに残り、仕様の §5.8 に画面から呼ばないと書く。公開データの形式は1のまま）`, () => {
    const section = doc.slice(doc.indexOf('### 5.8'), doc.indexOf('### 5.9'));
    for (const op of UNUSED) {
      expect(MODULE_OPS).toContain(op);
      const row = section.split('\n').find((l) => l.startsWith(`| \`${op}\``));
      expect(row, op).toContain('画面から呼ばない');
    }
    expect(SCHEMA_VERSION).toBe(1);
  });
});
