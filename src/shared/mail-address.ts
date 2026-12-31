// メールアドレスの形式の確認（docs/to-be/spec/validation.md §6.2）。通知先メールの保存前の検証と、送信に失敗したときの理由の見分けが使う。純粋関数。

/** 宛先1つの形。空白と2つ目の @ を含まず、@ の後ろに点で区切ったドメインがある */
const ADDRESS = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

/** 通知先メールの形式が正しいか。`sendEmail` はカンマで区切った複数の宛先を受け取るので、それぞれを確認する */
export function isMailAddressValid(to: string): boolean {
  return to.split(',').every((part) => ADDRESS.test(part.trim()));
}
