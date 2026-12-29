// 通知メールの件名と本文、送信の失敗の理由の文（T4-4。#29。docs/to-be/spec/validation.md §6.1、§6.2）。純粋関数。
import { describe, expect, it } from 'vitest';
import { A, B, UUID } from '../../../test/helpers/order-fixtures';
import type { OrderLineRow, OrderRow } from '../../shared/types';
import { buildNotifyMail, classifyMailFailure, isMailAddressValid } from './notify';

const orderOf = (overrides: Partial<OrderRow> = {}): OrderRow => ({
  status: '新規',
  orderNo: '261121-03',
  receivedAt: '2026-11-21T09:30:00+09:00',
  name: '岡本',
  delivery: '郵送',
  subtotal: 1930,
  shipping: 300,
  total: 2230,
  grams: 300,
  summary: 'ケニア 100g（中挽き・袋あり）、エチオピア 200g',
  favoriteNames: ['お気に入りの豆X'],
  favoriteIds: ['fav-secret-id'],
  note: '来週の水曜日に受け取りたいです。',
  requestId: UUID,
  deviceId: 'device-secret-id',
  ...overrides,
});

const lineOf = (overrides: Partial<OrderLineRow> = {}): OrderLineRow => ({
  orderNo: '261121-03',
  receivedAt: '2026-11-21T09:30:00+09:00',
  name: '岡本',
  productId: A,
  productName: 'ケニア',
  grams: 100,
  price100g: 500,
  lineTotal: 580,
  values: {},
  category: 'STANDARD',
  choices: { 挽き方: '中挽き', 袋: '袋あり' },
  choicesFee: 80,
  ...overrides,
});

const LINES = [
  lineOf(),
  lineOf({ productId: B, productName: 'エチオピア', grams: 200, choices: {}, choicesFee: 0 }),
];

/** 末尾の改行は見ない */
const bodyOf = (order: OrderRow, lines: readonly OrderLineRow[] = LINES) =>
  buildNotifyMail(order, lines).body.replace(/\n+$/, '');

const EXAMPLE = [
  '新しい注文が入りました。',
  '',
  '受付番号: 261121-03',
  '受け付けた日時: 2026/11/21 09:30',
  '名前: 岡本',
  '受け取り方法: 郵送',
  '',
  '明細',
  '・ケニア 100g（中挽き・袋あり） 選択肢の料金 80円',
  '・エチオピア 200g',
  '',
  '合計の量: 300g',
  '豆代: 1,930円',
  '送料: 300円',
  '合計: 2,230円',
  '',
  '備考',
  '来週の水曜日に受け取りたいです。',
].join('\n');

describe('シナリオ: 通知先メールがあれば、ロックを外した後に注文の通知を送る（本文と件名）', () => {
  it('件名は「新しい注文 受付番号 名前」', () => {
    expect(buildNotifyMail(orderOf(), LINES).subject).toBe('新しい注文 261121-03 岡本');
  });

  it('本文は文字だけで、仕様の例（validation.md §6.1）のとおり。受付番号と合計が含まれる', () => {
    const body = bodyOf(orderOf());
    expect(body).toBe(EXAMPLE);
    expect(body).toContain('261121-03');
    expect(body).toContain('合計: 2,230円');
  });

  it('日時は日本時間で yyyy/MM/dd HH:mm、金額は3桁ごとにカンマと「円」、量は「g」', () => {
    const body = bodyOf(
      orderOf({ receivedAt: '2027-01-05T03:07:00+09:00', subtotal: 12345, total: 12645 }),
    );
    expect(body).toContain('受け付けた日時: 2027/01/05 03:07');
    expect(body).toContain('豆代: 12,345円');
    expect(body).toContain('合計の量: 300g');
  });

  it('本文は HTML でなく文字だけ（名前、備考、候補の `<b>` を、そのまま文字として入れる）', () => {
    const mail = buildNotifyMail(orderOf({ name: '<b>太郎</b>', note: '<i>備考</i>' }), [
      lineOf({ choices: { 挽き方: '<b>中挽き</b>' } }),
    ]);
    expect(mail.subject).toContain('<b>太郎</b>');
    expect(mail.body).toContain('名前: <b>太郎</b>');
    expect(mail.body).toContain('<i>備考</i>');
    expect(mail.body).toContain('（<b>中挽き</b>）');
  });

  it('端末ID、お気に入りの豆の ID、お気に入りの名前を含まない', () => {
    const mail = buildNotifyMail(orderOf(), LINES);
    for (const text of [mail.subject, mail.body]) {
      expect(text).not.toContain('device-secret-id');
      expect(text).not.toContain('fav-secret-id');
      expect(text).not.toContain('お気に入りの豆X');
    }
  });
});

describe('シナリオ: 通知メールの本文の明細に、選んだ候補が入る', () => {
  it('挽き方 中挽き を選んだ明細は「・ケニア 100g（中挽き） 選択肢の料金 50円」（選択肢の名前は入れない）', () => {
    const body = bodyOf(orderOf(), [lineOf({ choices: { 挽き方: '中挽き' }, choicesFee: 50 })]);
    expect(body).toContain('・ケニア 100g（中挽き） 選択肢の料金 50円');
    expect(body).not.toContain('挽き方');
  });

  it('選択肢が空で料金 0 の明細は、括弧も料金も付けない', () => {
    const body = bodyOf(orderOf(), [
      lineOf({ productName: 'エチオピア', grams: 200, choices: {}, choicesFee: 0 }),
    ]);
    expect(body).toContain('・エチオピア 200g');
    expect(body).not.toContain('・エチオピア 200g（');
    expect(body).not.toContain('選択肢の料金');
  });

  it('選択肢が空で、初期値の候補に料金 20 があるときは、括弧は付けず料金だけを付ける', () => {
    const body = bodyOf(orderOf(), [
      lineOf({ productName: 'エチオピア', grams: 200, choices: {}, choicesFee: 20 }),
    ]);
    expect(body).toContain('・エチオピア 200g 選択肢の料金 20円');
    expect(body).not.toContain('200g（');
  });

  it('括弧の中は choices のキーの並びで、「・」で区切る', () => {
    const body = bodyOf(orderOf(), [lineOf({ choices: { 挽き方: '中挽き', 袋: '袋あり' } })]);
    expect(body).toContain('（中挽き・袋あり）');
  });
});

describe('シナリオ: 豆代が送料無料になる豆代以上なら送料は 0円になる（本文）', () => {
  it('送料無料になったときは「送料: 0円」と書き、豆代は選択肢の料金を含む額', () => {
    const body = bodyOf(orderOf({ subtotal: 3000, shipping: 0, total: 3000 }));
    expect(body).toContain('豆代: 3,000円');
    expect(body).toContain('送料: 0円');
    expect(body).toContain('合計: 3,000円');
  });
});

describe('シナリオ: 通知先メールがあれば、ロックを外した後に注文の通知を送る（備考）', () => {
  it('備考が空のときは、「備考」の行ごと省く', () => {
    const body = bodyOf(orderOf({ note: '' }));
    expect(body).not.toContain('備考');
    expect(body.endsWith('合計: 2,230円')).toBe(true);
  });

  it('備考の改行は、そのまま本文に入れる', () => {
    const body = bodyOf(orderOf({ note: '一行目\n二行目' }));
    expect(body.endsWith('備考\n一行目\n二行目')).toBe(true);
  });
});

describe('シナリオ: メールの送信に失敗しても注文は成功として扱い、失敗が `_記録` タブに記録される（理由の文）', () => {
  const VALID = 'owner@example.com';

  it('宛先の形式が正しく、残りの送信数が 1 以上なら「そのほかの原因で送信できなかった」', () => {
    expect(classifyMailFailure(VALID, () => 5)).toBe('そのほかの原因で送信できなかった');
  });

  it('残りの送信数が読めない（例外になる）ときは「そのほかの原因で送信できなかった」', () => {
    expect(
      classifyMailFailure(VALID, () => {
        throw new Error('指定された権限では呼び出すことができません');
      }),
    ).toBe('そのほかの原因で送信できなかった');
  });

  it('理由の文は3つの固定文言のどれかで、宛先を含まない', () => {
    const reasons = [
      classifyMailFailure('a@', () => 5),
      classifyMailFailure(VALID, () => 0),
      classifyMailFailure(VALID, () => 5),
    ];
    for (const reason of reasons) expect(reason).not.toContain('@');
  });
});

// #233
describe('シナリオ: 宛先の形式の誤りを、例外の文の言語に関わらず記録する（宛先の形式の見分け）', () => {
  it.each([
    'a@',
    '@example.com',
    'a.example.com',
    'a@example',
    'a b@example.com',
    'a@@example.com',
    'a@example.com,',
    '',
  ])(
    '宛先「%s」は形式が正しくない。理由は「宛先の形式が正しくない」で、残りの送信数を読まない',
    (to) => {
      expect(isMailAddressValid(to)).toBe(false);
      let read = 0;
      expect(
        classifyMailFailure(to, () => {
          read += 1;
          return 0;
        }),
      ).toBe('宛先の形式が正しくない');
      expect(read).toBe(0);
    },
  );

  it.each([
    'a@example.com',
    'owner.name+tag@mail.example.co.jp',
    'a@example.com,b@example.com',
    'a@example.com, b@example.com',
  ])('宛先「%s」は形式が正しい（カンマで区切った複数の宛先も、それぞれを確認する）', (to) => {
    expect(isMailAddressValid(to)).toBe(true);
  });
});

// #233
describe('シナリオ: 1日の送信数の上限を、例外の文の言語に関わらず記録する（残りの送信数の見分け）', () => {
  it('宛先の形式が正しく、残りの送信数が 0 なら「1日の送信数の上限に達した」', () => {
    expect(classifyMailFailure('owner@example.com', () => 0)).toBe('1日の送信数の上限に達した');
  });

  it('宛先が2つで残りの送信数が 1 なら、上限に達した（上限は相手の数で数える）。2 なら上限ではない', () => {
    const to = 'a@example.com, b@example.com';
    expect(classifyMailFailure(to, () => 1)).toBe('1日の送信数の上限に達した');
    expect(classifyMailFailure(to, () => 2)).toBe('そのほかの原因で送信できなかった');
  });

  it('残りの送信数が 1 なら上限ではない（境界）', () => {
    expect(classifyMailFailure('owner@example.com', () => 1)).toBe(
      'そのほかの原因で送信できなかった',
    );
  });
});
