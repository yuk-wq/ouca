// A11（createTextFinder の動き。記録だけ）。
import { book, flush, type Sheet } from './gas';
import type { Judgement } from './judgement';

const WORK_TAB = 'U-2 作業';

function probe(sheet: Sheet): string {
  sheet.getRange('A1').setValue('Abc');
  sheet.getRange('B1').setFormula('="u2formula"');
  sheet.getRange('C1').setValue('u2hidden');
  sheet.hideColumns(3);
  sheet.getRange('D1').setNumberFormat('#,##0');
  sheet.getRange('D1').setValue(1200);
  sheet.getRange('E2').setValue('u2dup');
  sheet.getRange('A3').setValue('u2dup');
  flush();
  const find = (text: string) =>
    sheet.getRange(1, 1, 5, 5).createTextFinder(text).matchEntireCell(true);
  const found = (text: string) => (find(text).findNext() ? '見つかる' : '見つからない');
  const places = find('u2dup')
    .findAll()
    .map((r) => r.getA1Notation());
  return [
    `見つからないときの返り値 ${String(find('u2none').findNext())}`,
    `小文字で Abc を探す: 指定なし ${found('abc')}、matchCase ${find('abc').matchCase(true).findNext() ? '見つかる' : '見つからない'}`,
    `数式のセルの結果 ${found('u2formula')}`,
    `非表示の列 ${found('u2hidden')}`,
    `2つあるとき（E2 と A3） 最初 ${find('u2dup').findNext()?.getA1Notation()}、順 ${places.join(' ')}`,
    `書式 #,##0 の 1200: 「1200」${found('1200')}、「1,200」${found('1,200')}`,
  ].join('。');
}

export function stepA11(): Judgement {
  const remove = () => {
    const sheet = book().getSheetByName(WORK_TAB);
    if (sheet) book().deleteSheet(sheet);
  };
  remove();
  try {
    const sheet = book().insertSheet(WORK_TAB, book().getSheets().length);
    return { verdict: '記録', actual: probe(sheet) };
  } finally {
    remove();
  }
}
