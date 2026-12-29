// スプレッドシートのテストダブル（test/fakes/book.ts、gas.ts）の自己点検。テストダブルが、決めた本物の振る舞いのとおりに動くことだけを確かめる。
// 本物との違いは book.ts の先頭に書いた。ここは、テストダブルの誤りでほかのテストが通ったり落ちたりしないための確認。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installGas } from './gas';

afterEach(() => {
  vi.unstubAllGlobals();
});

const setup = () => {
  const gas = installGas();
  gas.addTab('シート1');
  const ss = SpreadsheetApp.getActive()!;
  return { gas, ss };
};

describe('テストダブル タブ', () => {
  it('insertSheet は一番後ろに足し、同じ名前は例外、deleteSheet は最後の1枚だと例外', () => {
    const { gas, ss } = setup();
    ss.insertSheet('豆', ss.getSheets().length);
    expect(gas.tabNames()).toEqual(['シート1', '豆']);
    expect(() => ss.insertSheet('豆', 0)).toThrow();
    expect(() => ss.insertSheet('位置なし')).toThrow();
    ss.insertSheet('先頭', 0);
    expect(gas.tabNames()[0]).toBe('先頭');
    ss.deleteSheet(ss.getSheetByName('先頭')!);
    ss.deleteSheet(ss.getSheetByName('シート1')!);
    expect(() => ss.deleteSheet(ss.getSheetByName('豆')!)).toThrow();
    // 例外になった呼び出しも、呼んだ記録として残る
    expect(gas.sheetWrites.filter((w) => w.startsWith('deleteSheet'))).toEqual([
      'deleteSheet:先頭',
      'deleteSheet:シート1',
      'deleteSheet:豆',
    ]);
  });

  it('新しいタブは 1000 行 26 列で、範囲がそれを超えると例外', () => {
    const { ss } = setup();
    const sheet = ss.getSheets()[0]!;
    expect(sheet.getMaxRows()).toBe(1000);
    expect(() => sheet.getRange(1, 27)).toThrow();
    expect(() => sheet.getRange(1001, 1)).toThrow();
    expect(sheet.getRange('C:C').getNumRows()).toBe(1000);
  });
});

describe('テストダブル 値', () => {
  it("先頭が = か + の文字は数式になり、先頭の ' の文字は ' を除いた文字として残る", () => {
    const { gas, ss } = setup();
    const sheet = ss.getSheets()[0]!;
    sheet.getRange(1, 1, 3, 1).setValues([['=1+1'], ["'=1+1"], ['+SUM(1)']]);
    expect(gas.tab('シート1')!.formula(1, 1)).toBe('=1+1');
    expect(gas.tab('シート1')!.formula(2, 1)).toBe('');
    expect(gas.tab('シート1')!.display(2, 1)).toBe('=1+1');
    expect(gas.tab('シート1')!.formula(3, 1)).toBe('+SUM(1)');
    expect(gas.writtenValues[0]!.values).toEqual([['=1+1'], ["'=1+1"], ['+SUM(1)']]);
  });

  it('getDisplayValues は真偽を TRUE、FALSE の文字にし、getValues は値のまま返す', () => {
    const { ss } = setup();
    const range = ss.getSheets()[0]!.getRange(1, 1, 1, 3);
    range.setValues([[true, 5, '']]);
    expect(range.getValues()).toEqual([[true, 5, '']]);
    expect(range.getDisplayValues()).toEqual([['TRUE', '5', '']]);
  });

  it('チェックボックスの入力規則があって値のないセルは false（表示は FALSE）', () => {
    const { ss } = setup();
    const sheet = ss.getSheets()[0]!;
    const rule = SpreadsheetApp.newDataValidation()
      .requireCheckbox()
      .setAllowInvalid(false)
      .build();
    sheet.getRange(2, 1).setDataValidation(rule);
    expect(sheet.getRange(2, 1).getValue()).toBe(false);
    expect(sheet.getRange(2, 1).getDisplayValue()).toBe('FALSE');
  });

  it('getLastRow は、チェックボックスの入力規則を置いた空の行を数え、ほかの入力規則だけの空の行は数えない', () => {
    const { ss } = setup();
    const sheet = ss.getSheets()[0]!;
    sheet.getRange(1, 1).setValue('見出し');
    expect(sheet.getLastRow()).toBe(1);
    const listRule = SpreadsheetApp.newDataValidation().requireValueInList(['A', 'B']).build();
    sheet.getRange(2, 1, 999, 1).setDataValidation(listRule);
    expect(sheet.getLastRow()).toBe(1);
    const checkboxRule = SpreadsheetApp.newDataValidation().requireCheckbox().build();
    sheet.getRange(2, 2, 999, 1).setDataValidation(checkboxRule);
    expect(sheet.getLastRow()).toBe(1000);
    sheet.getRange(2, 2, 999, 1).clearDataValidations();
    expect(sheet.getLastRow()).toBe(1);
  });

  it('入力規則の許可しない入力の既定は true で、setAllowInvalid(false) で拒否になる', () => {
    const { gas, ss } = setup();
    const sheet = ss.getSheets()[0]!;
    sheet
      .getRange(1, 1)
      .setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['a']).build());
    sheet
      .getRange(1, 2)
      .setDataValidation(
        SpreadsheetApp.newDataValidation().requireValueInList(['a']).setAllowInvalid(false).build(),
      );
    expect(gas.tab('シート1')!.validation(1, 1)!.allowInvalid).toBe(true);
    expect(gas.tab('シート1')!.validation(1, 2)!.allowInvalid).toBe(false);
  });

  it('deleteRow と deleteColumn は、後ろを詰める', () => {
    const { gas, ss } = setup();
    const sheet = ss.getSheets()[0]!;
    sheet.getRange(1, 1, 3, 2).setValues([
      ['a', 'x'],
      ['b', 'y'],
      ['c', 'z'],
    ]);
    sheet.deleteRow(2);
    sheet.deleteColumn(1);
    expect(gas.tab('シート1')!.displayColumn(1, 3)).toEqual(['x', 'z', '']);
  });
});

describe('テストダブル 保護、条件付き書式、グラフ', () => {
  it('保護は警告つきでない状態で作られ、setWarningOnly(true) で警告つきになる。範囲の保護は範囲の中だけを覆う', () => {
    const { gas, ss } = setup();
    const sheet = ss.getSheets()[0]!;
    sheet.getRange(1, 1, 1, 3).protect();
    expect(gas.tab('シート1')!.isProtected(1, 1)).toBe(false);
    sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE)[0]!.setWarningOnly(true);
    expect(gas.tab('シート1')!.isProtected(1, 3)).toBe(true);
    expect(gas.tab('シート1')!.isProtected(2, 1)).toBe(false);
  });

  it('条件付き書式は、setConditionalFormatRules でタブの規則を丸ごと置き換える', () => {
    const { gas, ss } = setup();
    const sheet = ss.getSheets()[0]!;
    const make = (color: string) =>
      SpreadsheetApp.newConditionalFormatRule()
        .whenCellEmpty()
        .setBackground(color)
        .setRanges([sheet.getRange('A2:A1000')])
        .build();
    sheet.setConditionalFormatRules([make('#111111'), make('#222222')]);
    sheet.setConditionalFormatRules([make('#333333')]);
    expect(gas.tab('シート1')!.rules.map((r) => r.background)).toEqual(['#333333']);
  });

  it('グラフは題名を getOptions().get("title") で読め、removeChart で消える。ID は挿入のたびに増える', () => {
    const { gas, ss } = setup();
    const sheet = ss.getSheets()[0]!;
    for (const title of ['a', 'b']) {
      sheet.insertChart(
        sheet
          .newChart()
          .setChartType(Charts.ChartType.BAR)
          .addRange(sheet.getRange('A:A'))
          .setPosition(1, 5, 0, 0)
          .setOption('title', title)
          .build(),
      );
    }
    const charts = sheet.getCharts();
    expect(charts.map((c) => c.getOptions().get('title'))).toEqual(['a', 'b']);
    sheet.removeChart(charts[0]!);
    expect(gas.tab('シート1')!.charts.map((c) => [c.id, c.title, c.type])).toEqual([
      [2, 'b', 'BAR'],
    ]);
    expect(gas.tab('シート1')!.charts[0]!.areas[0]).toMatchObject({ row: 1, numRows: 1000 });
  });
});

describe('テストダブル snapshot', () => {
  it('同じ操作を2回しても、値が同じなら snapshot は同じ。書く順にも左右されない', () => {
    const { gas, ss } = setup();
    const sheet = ss.getSheets()[0]!;
    sheet.getRange(1, 1).setValue('a');
    sheet.getRange(2, 1).setValue('b');
    const first = gas.snapshot();
    sheet.getRange(2, 1).setValue('b');
    sheet.getRange(1, 1).setValue('a');
    expect(gas.snapshot()).toEqual(first);
    sheet.getRange(1, 1).setValue('c');
    expect(gas.snapshot()).not.toEqual(first);
  });
});

describe('テストダブル UrlFetchApp、ui、Utilities、ScriptApp', () => {
  it('fetch は設定した応答を返して呼び出しを残し、throw の設定は例外', () => {
    const gas = installGas();
    gas.config.fetchResponse = { code: 404, body: 'x' };
    const res = UrlFetchApp.fetch('https://example.com/a', { muteHttpExceptions: true });
    expect([res.getResponseCode(), res.getContentText()]).toEqual([404, 'x']);
    expect(gas.fetchCalls).toEqual([
      { url: 'https://example.com/a', params: { muteHttpExceptions: true } },
    ]);
    gas.config.fetchResponse = 'throw';
    expect(() => UrlFetchApp.fetch('https://example.com/a')).toThrow();
  });

  it('prompt は設定の応答を返し、showModalDialog は出力の中身を残す', () => {
    const gas = installGas();
    gas.config.promptResult = { button: 'OK', text: ' t ' };
    const ui = SpreadsheetApp.getUi();
    const r = ui.prompt('題', '文', ui.ButtonSet.OK_CANCEL);
    expect([r.getSelectedButton(), r.getResponseText()]).toEqual([ui.Button.OK, ' t ']);
    ui.showModalDialog(HtmlService.createHtmlOutput('<p>x</p>'), '題2');
    expect(gas.dialogs).toEqual([{ title: '題2', html: '<p>x</p>' }]);
    expect(gas.prompts).toEqual([{ title: '題', text: '文', buttons: 'OK_CANCEL' }]);
  });

  it('getUuid は呼ぶたびに違う値を返し、newTrigger と getUrl の呼び出しを数える', () => {
    const gas = installGas();
    expect(Utilities.getUuid()).not.toBe(Utilities.getUuid());
    expect(gas.uuids).toHaveLength(2);
    ScriptApp.newTrigger('f');
    ScriptApp.getService().getUrl();
    expect(gas.newTriggerCalls).toEqual(['f']);
    expect(gas.getUrlCalls).toBe(1);
  });
});

describe('テストダブル Utilities.computeDigest（T4-12）', () => {
  const hex = (bytes: number[]) =>
    bytes.map((b) => (b & 0xff).toString(16).padStart(2, '0')).join('');

  it('SHA-256 を、符号つきのバイトの32個の配列で返す（abc の既知の値と、負の値を含む）', () => {
    installGas();
    const bytes = Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      'abc',
      Utilities.Charset.UTF_8,
    );
    expect(bytes).toHaveLength(32);
    expect(hex(bytes)).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(Math.min(...bytes)).toBeLessThan(0);
    expect(bytes.every((b) => b >= -128 && b <= 127)).toBe(true);
  });

  it('日本語は UTF-8 のバイトで数える', () => {
    installGas();
    const bytes = Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      'あ',
      Utilities.Charset.UTF_8,
    );
    expect(hex(bytes)).toBe('dc5a4d3d82f7e15792959dc661538ae0e541ce66494516f5c9cfd9cd3308494d');
  });
});

describe('テストダブル メモ、行の削除、flush、toast（T4-2）', () => {
  it('setNotes で置いたメモを getNotes が同じ大きさの配列で返し、メモのないセルは空の文字', () => {
    const { ss } = setup();
    const sheet = ss.getSheetByName('シート1')!;
    sheet.getRange(1, 1, 2, 2).setNotes([
      ['a', ''],
      ['', 'd'],
    ]);
    expect(sheet.getRange(1, 1, 2, 2).getNotes()).toEqual([
      ['a', ''],
      ['', 'd'],
    ]);
    expect(() => sheet.getRange(1, 1, 2, 2).setNotes([['x']])).toThrow();
  });

  it('setNotes に空の文字を渡すと、そのセルのメモが消える', () => {
    const { gas, ss } = setup();
    const sheet = ss.getSheetByName('シート1')!;
    sheet.getRange(1, 1).setNotes([['a']]);
    sheet.getRange(1, 1).setNotes([['']]);
    expect(gas.tab('シート1')!.note(1, 1)).toBe('');
  });

  it('deleteRows は、その行から数だけを消して、下の行（値とメモ）を上に詰める', () => {
    const { gas, ss } = setup();
    const sheet = ss.getSheetByName('シート1')!;
    sheet.getRange(1, 1, 5, 1).setValues([['r1'], ['r2'], ['r3'], ['r4'], ['r5']]);
    sheet.getRange(4, 1).setNotes([['メモ4']]);
    sheet.deleteRows(2, 2);
    expect(gas.tab('シート1')!.displayColumn(1, 3)).toEqual(['r1', 'r4', 'r5']);
    expect(gas.tab('シート1')!.note(2, 1)).toBe('メモ4');
    expect(gas.events).toContain('sheet:シート1:deleteRows:2:2');
    expect(() => sheet.deleteRows(0, 1)).toThrow();
  });

  it('値とメモを読む呼び出しは events に read:<タブ> を残し、flush、toast、ロック、キャッシュも時系列に残る', () => {
    const { gas, ss } = setup();
    const sheet = ss.getSheetByName('シート1')!;
    sheet.getRange(1, 1).getDisplayValues();
    sheet.getRange(1, 1).getNotes();
    SpreadsheetApp.flush();
    (ss as unknown as { toast(m: string): void }).toast('完了');
    const lock = LockService.getScriptLock();
    lock.tryLock(100);
    lock.releaseLock();
    const cache = CacheService.getScriptCache()!;
    cache.put('k', 'v');
    cache.remove('k');
    expect(gas.events).toEqual([
      'read:シート1',
      'read:シート1',
      'flush',
      'toast',
      'lock:tryLock',
      'lock:releaseLock',
      'cache:put:k',
      'cache:remove:k',
    ]);
    expect(gas.toasts).toEqual(['完了']);
  });
});

describe('テストダブル 行数、setNotes の null（T4-2 の2回目）', () => {
  it('getMaxRows は行数を返し、deleteRows で減り、insertRowsAfter で増える。行数を超える範囲は例外', () => {
    const { gas, ss } = setup();
    const sheet = ss.getSheetByName('シート1')!;
    const first = sheet.getMaxRows();
    sheet.deleteRows(2, 10);
    expect(sheet.getMaxRows()).toBe(first - 10);
    expect(() => sheet.getRange(first - 9, 1)).toThrow();
    sheet.deleteRow(2);
    expect(sheet.getMaxRows()).toBe(first - 11);
    sheet.insertRowsAfter(sheet.getMaxRows(), 5);
    expect(sheet.getMaxRows()).toBe(first - 6);
    expect(() => sheet.getRange(first - 6, 1)).not.toThrow();
    expect(gas.events).toContain(`sheet:シート1:insertRowsAfter:${first - 11}:5`);
  });

  it('insertRowsAfter は、その行の後ろに行を足し、下の行（値とメモ）を下へ動かす', () => {
    const { gas, ss } = setup();
    const sheet = ss.getSheetByName('シート1')!;
    sheet.getRange(1, 1, 3, 1).setValues([['r1'], ['r2'], ['r3']]);
    sheet.getRange(3, 1).setNotes([['メモ3']]);
    sheet.insertRowsAfter(1, 2);
    expect(gas.tab('シート1')!.displayColumn(1, 5)).toEqual(['r1', '', '', 'r2', 'r3']);
    expect(gas.tab('シート1')!.note(5, 1)).toBe('メモ3');
    expect(() => sheet.insertRowsAfter(1, 0)).toThrow();
  });

  it('setNotes の null の値は、そのセルのメモを消す', () => {
    const { gas, ss } = setup();
    const sheet = ss.getSheetByName('シート1')!;
    sheet.getRange(1, 1, 1, 2).setNotes([['a', 'b']]);
    sheet.getRange(1, 1, 1, 2).setNotes([[null as unknown as string, 'b']]);
    expect(gas.tab('シート1')!.note(1, 1)).toBe('');
    expect(gas.tab('シート1')!.note(1, 2)).toBe('b');
  });
});

describe('テストダブル TextFinder', () => {
  const seeded = () => {
    const { gas, ss } = setup();
    const sheet = ss.getSheetByName('シート1')!;
    sheet.getRange(1, 1, 4, 3).setValues([
      ['見出し', 'ID', 'ほか'],
      ['a1', 'Abc-1', 'x'],
      ['a2', 'abc-2', 'abc-1'],
      ['a3', 'zzz', '=1+1'],
    ]);
    return { gas, ss, sheet };
  };

  it('範囲の中の、表示の文字が合うセルを探す。既定は、大文字小文字を区別せず、一部が合えば合う', () => {
    const { sheet } = seeded();
    const hit = sheet.getRange(1, 2, 4, 1).createTextFinder('ABC').findNext()!;
    expect(hit.getRow()).toBe(2);
    expect(hit.getValue()).toBe('Abc-1');
    expect(sheet.getRange(1, 2, 4, 1).createTextFinder('abc').findAll()).toHaveLength(2);
  });

  it('matchEntireCell(true) は全体が合うセルだけ、matchCase(true) は大文字小文字を区別する', () => {
    const { sheet } = seeded();
    const range = sheet.getRange(1, 2, 4, 1);
    expect(range.createTextFinder('abc').matchEntireCell(true).findNext()).toBeNull();
    expect(range.createTextFinder('abc-2').matchEntireCell(true).findNext()!.getRow()).toBe(3);
    expect(range.createTextFinder('abc-1').matchCase(true).findNext()).toBeNull();
    expect(range.createTextFinder('Abc-1').matchCase(true).findNext()!.getRow()).toBe(2);
  });

  it('見つからなければ findNext() は null、findAll() は空の配列', () => {
    const { sheet } = seeded();
    const finder = sheet.getRange(1, 1, 4, 3).createTextFinder('ない文字');
    expect(finder.findNext()).toBeNull();
    expect(finder.findAll()).toEqual([]);
  });

  it('範囲の外のセルは探さない。タブから作ると、タブ全体を探す', () => {
    const { sheet } = seeded();
    expect(
      sheet.getRange(1, 1, 4, 2).createTextFinder('abc-1').matchEntireCell(true).findAll(),
    ).toHaveLength(1);
    expect(
      sheet
        .getRange(1, 3, 4, 1)
        .createTextFinder('abc-1')
        .matchEntireCell(true)
        .findNext()!
        .getRow(),
    ).toBe(3);
    expect(sheet.createTextFinder('abc-1').matchEntireCell(true).findAll()).toHaveLength(2);
  });

  it('複数が合うとき findNext() は、上から下、左から右の最初の1つで、1つのセルの範囲を返す', () => {
    const { sheet } = seeded();
    const hit = sheet.createTextFinder('abc-1').findNext()!;
    expect([hit.getRow(), hit.getColumn(), hit.getNumRows(), hit.getNumColumns()]).toEqual([
      2, 2, 1, 1,
    ]);
  });

  it('数式のセルは探さず、非表示の列は探す（テストダブルの決め。どちらも本物は未確認）', () => {
    const { gas, sheet } = seeded();
    expect(sheet.createTextFinder('=1+1').findNext()).toBeNull();
    sheet.hideColumns(2);
    expect(sheet.createTextFinder('zzz').findNext()!.getRow()).toBe(4);
    expect(gas.tab('シート1')!.hiddenColumns).toEqual([2]);
  });

  it('探した呼び出しは events に textfinder:<タブ>:<範囲> で残る', () => {
    const { gas, sheet } = seeded();
    gas.resetRecords();
    sheet.getRange(1, 2, 4, 1).createTextFinder('abc').findNext();
    expect(gas.events).toContain('textfinder:シート1:B1:B4');
  });
});

describe('テストダブル MailApp', () => {
  it('sendEmail(宛先、件名、本文) を mails に記録し、events に mail:send が残る。resetRecords で空になる', () => {
    const gas = installGas();
    MailApp.sendEmail('a@example.com', '件名', '本文');
    expect(gas.mails).toEqual([
      { to: 'a@example.com', subject: '件名', body: '本文', options: undefined },
    ]);
    expect(gas.events).toEqual(['mail:send']);
    gas.resetRecords();
    expect(gas.mails).toEqual([]);
  });

  it('config.mailThrows の文字を例外の文にして例外になる。例外のとき mails には入らず、events には残る', () => {
    const gas = installGas();
    gas.config.mailThrows = 'Service invoked too many times for one day: email.';
    expect(() => MailApp.sendEmail('a@example.com', '件名', '本文')).toThrow(
      'Service invoked too many times for one day: email.',
    );
    expect(gas.mails).toEqual([]);
    expect(gas.events).toEqual(['mail:send']);
    gas.config.mailThrows = null;
    MailApp.sendEmail('a@example.com', '件名', '本文');
    expect(gas.mails).toHaveLength(1);
  });

  // #233
  it('getRemainingDailyQuota は config.mailQuota を返し、events に mail:quota が残る。既定は 100、throw は例外', () => {
    const gas = installGas();
    expect(MailApp.getRemainingDailyQuota()).toBe(100);
    gas.config.mailQuota = 0;
    expect(MailApp.getRemainingDailyQuota()).toBe(0);
    gas.config.mailQuota = 'throw';
    expect(() => MailApp.getRemainingDailyQuota()).toThrow();
    expect(gas.events).toEqual(['mail:quota', 'mail:quota', 'mail:quota']);
  });

  it('4つ目の引数（オプション）は、そのまま記録する', () => {
    const gas = installGas();
    MailApp.sendEmail('a@example.com', '件名', '本文', { htmlBody: '<b>x</b>' });
    expect(gas.mails[0]!.options).toEqual({ htmlBody: '<b>x</b>' });
  });
});

describe('テストダブル LockService の lockQueue', () => {
  it('tryLock の結果を、呼ぶ順に先頭から使い、空になったら lockAcquired を使う', () => {
    const gas = installGas();
    gas.config.lockQueue = [true, false];
    const lock = LockService.getScriptLock();
    expect([lock.tryLock(0), lock.tryLock(0), lock.tryLock(0)]).toEqual([true, false, true]);
  });
});

describe('テストダブルの R1C1 の数式、背景色、数の書式の表示（T4-8。#60）', () => {
  it('setFormulaR1C1 は、そのセルから見た相対参照を A1 形式で持ち、getFormulasR1C1 で同じ R1C1 に戻る', () => {
    const sheet = setup().ss.getSheetByName('シート1')!;
    sheet.getRange(3, 2).setFormulaR1C1('=RC[1]+R[-1]C+R1C1');
    expect(sheet.getRange(3, 2).getFormula()).toBe('=C3+B2+$A$1');
    expect(sheet.getRange(3, 2).getFormulasR1C1()).toEqual([['=RC[1]+R[-1]C+R1C1']]);
    expect(sheet.getRange(1, 1).getFormulasR1C1()).toEqual([['']]);
  });

  it('setFormulasR1C1 は、範囲のセルごとに、そのセルから見た相対参照で書く。空の文字のセルには書かない', () => {
    const sheet = setup().ss.getSheetByName('シート1')!;
    sheet.getRange(1, 1, 3, 1).setFormulasR1C1([['=RC[1]'], [''], ['=R[-1]C']]);
    expect(sheet.getRange(1, 1, 3, 1).getFormulas()).toEqual([['=B1'], [''], ['=A2']]);
  });

  it('setBackgrounds と getBackgrounds は、範囲と同じ大きさで往復し、背景色のないセルは #ffffff', () => {
    const sheet = setup().ss.getSheetByName('シート1')!;
    sheet.getRange(1, 1, 1, 2).setBackgrounds([['#010000', null]]);
    expect(sheet.getRange(1, 1, 1, 2).getBackgrounds()).toEqual([['#010000', '#ffffff']]);
    expect(() => sheet.getRange(1, 1, 1, 2).setBackgrounds([['#010000']])).toThrow();
  });

  it('getDisplayValues は、書式 #,##0 の数だけ3桁区切りにする', () => {
    const sheet = setup().ss.getSheetByName('シート1')!;
    sheet.getRange(1, 1).setValue(1200).setNumberFormat('#,##0');
    sheet.getRange(1, 2).setValue(1200);
    expect(sheet.getRange(1, 1, 1, 2).getDisplayValues()).toEqual([['1,200', '1200']]);
  });
});

describe('テストダブル SpreadsheetApp.create、Sheet.copyTo、Sheet.setName（T4-6。#31）', () => {
  const made = () => {
    const { gas, ss } = setup();
    gas.addTab('豆', [
      ['名前', '値'],
      ['ケニア', 5],
    ]);
    const copy = SpreadsheetApp.create('調査用');
    return { gas, ss, copy };
  };

  it('create は、最初のタブ「シート1」が1枚ある新しいスプレッドシートを作り、URL と名前を返す。作ったものは created() から読める', () => {
    const { gas, copy } = made();
    expect(copy.getSheets().map((s) => s.getName())).toEqual(['シート1']);
    expect(copy.getUrl()).toMatch(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/.+\/edit$/);
    expect(gas.created().map((c) => [c.name, c.url])).toEqual([['調査用', copy.getUrl()]]);
    expect(copy.getUrl()).not.toBe(SpreadsheetApp.getActive()!.getUrl());
  });

  it('copyTo は、写す先に「Copy of 元の名前」のタブを足して値を写し、元は変えない。写した後の書き込みは元に届かない', () => {
    const { gas, ss, copy } = made();
    const copied = ss.getSheetByName('豆')!.copyTo(copy);
    expect(copied.getName()).toBe('Copy of 豆');
    expect(gas.created()[0]!.tabNames()).toEqual(['シート1', 'Copy of 豆']);
    expect(gas.created()[0]!.tab('Copy of 豆')!.displayRow(2, 2)).toEqual(['ケニア', '5']);
    copied.getRange(2, 1).setValue('書き換えた');
    expect(gas.tab('豆')!.display(2, 1)).toBe('ケニア');
  });

  it('copyTo と、作ったものへの書き込みは、元のスプレッドシートの sheetWrites に入らない', () => {
    const { gas, ss, copy } = made();
    gas.resetRecords();
    const copied = ss.getSheetByName('豆')!.copyTo(copy);
    copied.setName('豆');
    copy.deleteSheet(copy.getSheetByName('シート1')!);
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.created()[0]!.writes.length).toBeGreaterThan(0);
  });

  it('setName は名前を変え、同じ名前のタブが先にあると例外', () => {
    const { gas, ss, copy } = made();
    const copied = ss.getSheetByName('豆')!.copyTo(copy);
    expect(() => copied.setName('シート1')).toThrow();
    copy.deleteSheet(copy.getSheetByName('シート1')!);
    copied.setName('シート1');
    expect(gas.created()[0]!.tabNames()).toEqual(['シート1']);
  });

  it('同じ名前の「Copy of」が先にあると、copyTo は例外。同じスプレッドシートへは写せない（テストダブルの決め）', () => {
    const { ss, copy } = made();
    ss.getSheetByName('豆')!.copyTo(copy);
    expect(() => ss.getSheetByName('豆')!.copyTo(copy)).toThrow();
    expect(() => ss.getSheetByName('豆')!.copyTo(ss)).toThrow();
  });

  it('createThrows と copyToThrowsOn の設定で、create と、そのタブの copyTo が例外になる', () => {
    const { gas, ss, copy } = made();
    gas.config.copyToThrowsOn = '豆';
    expect(() => ss.getSheetByName('豆')!.copyTo(copy)).toThrow();
    gas.config.createThrows = true;
    expect(() => SpreadsheetApp.create('もう1つ')).toThrow();
  });

  it('rename は名前を変え、履歴を names に残し、書き込みに spreadsheet.rename を残す。URL は変わらない', () => {
    const { gas, copy } = made();
    const url = copy.getUrl();
    (copy as unknown as { rename(n: string): unknown }).rename('調査用 2026');
    expect(gas.created()[0]!.names).toEqual(['調査用', '調査用 2026']);
    expect(gas.created()[0]!.name).toBe('調査用 2026');
    expect(copy.getUrl()).toBe(url);
    expect(gas.created()[0]!.writes).toContain('spreadsheet.rename');
  });
});

describe('テストダブル deleteColumns（T4-7。#32）', () => {
  it('その列から数だけの列を消して右を左へ詰め、列数を減らし、最後の列より右の範囲は例外', () => {
    const { ss } = setup();
    const sheet = ss.getSheets()[0]!;
    sheet.getRange(1, 1, 1, 3).setValues([['A', 'B', 'C']]);
    sheet.deleteColumns(2, 24);
    expect(sheet.getMaxColumns()).toBe(2);
    expect(sheet.getRange(1, 1, 1, 2).getValues()).toEqual([['A', '']]);
    expect(() => sheet.getRange(1, 3)).toThrow();
  });

  it('すべての列を消す、範囲の外の列を消す、数が0以下のときは例外', () => {
    const { ss } = setup();
    const sheet = ss.getSheets()[0]!;
    expect(() => sheet.deleteColumns(1, 26)).toThrow();
    expect(() => sheet.deleteColumns(26, 2)).toThrow();
    expect(() => sheet.deleteColumns(1, 0)).toThrow();
    expect(sheet.getMaxColumns()).toBe(26);
  });
});

describe('テストダブル 書式 @ と数式', () => {
  // #232
  it("書式 @ を付けたセルでも、= で始まる値を setValues で書くと数式になる（getValues が #FORMULA、getFormulas が元の文字）。先頭に ' を付けると文字のまま残る", () => {
    const { ss } = setup();
    const sheet = ss.getSheets()[0]!;
    const range = sheet.getRange(1, 1, 2, 1);
    range.setNumberFormat('@');
    range.setValues([['=1+1'], ["'=1+1"]]);
    expect(range.getValues()).toEqual([['#FORMULA'], ['=1+1']]);
    expect(range.getFormulas()).toEqual([['=1+1'], ['']]);
  });
});
