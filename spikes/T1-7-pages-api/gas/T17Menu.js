// T1-7 検証: メニュー。onOpen はここにだけ置く（T1-6 とまとめて送るため。DESIGN.md §6）。
// T1-6 の onOpen からは、t17AddMenuItems_(menu) を呼べばよい。

function onOpen() {
  t17AddMenuItems_(SpreadsheetApp.getUi().createMenu('T1-7 検証')).addToUi();
}

function t17AddMenuItems_(menu) {
  return menu.addItem('準備', 't17Setup_');
}
