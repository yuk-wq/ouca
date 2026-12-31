// #272
// メールアドレスの形式の確認（docs/to-be/spec/validation.md §6.2）の純粋関数のテスト。
import { describe, expect, it } from 'vitest';
import { isMailAddressValid } from './mail-address';

describe('通知先メールの形式（保存前の検証と、送信の失敗の理由の見分けが使う）', () => {
  it.each([
    'a@',
    '@example.com',
    'a.example.com',
    'a@example',
    'a@example.',
    'a b@example.com',
    'a@@example.com',
    'a@example.com,',
    'a@example.com, b@',
    'a@example.com、b@example.com',
    'a@example.com、',
    'a@example.com;',
    'a@example.com。',
    'ａ@example.com',
    'a@ｅxample.com',
    'a＠example.com',
    '',
  ])('「%s」は形式が正しくない', (to) => {
    expect(isMailAddressValid(to)).toBe(false);
  });

  it.each([
    'a@example.com',
    'owner.name+tag@mail.example.co.jp',
    'owner_name@my-shop.example.com',
    'a@example.com,b@example.com',
    ' a@example.com , b@example.com ',
  ])('「%s」は形式が正しい（カンマで区切った宛先を、前後の空白を除いて1つずつ確認する）', (to) => {
    expect(isMailAddressValid(to)).toBe(true);
  });
});
