// メールアドレスの形式の確認（docs/to-be/spec/validation.md §6.2）。通知先メールの保存前の検証と、送信に失敗したときの理由の見分けが使う。純粋関数。

/** 宛先1つの形。@ の前は、空白、かっこ、二重引用符、区切りの記号を除く半角の文字。@ の後ろは、半角の英数字とハイフンを点で区切ったドメイン */
const ADDRESS = /^[\w.!#$%&'*+/=?^`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

/** 通知先メールの形式が正しいか。`sendEmail` はカンマで区切った複数の宛先を受け取るので、それぞれを確認する */
export function isMailAddressValid(to: string): boolean {
  return to.split(',').every((part) => ADDRESS.test(part.trim()));
}
