// メニュー 1「まとめて確認」。
import { doneNumbers, writeResult } from './results';
import { runSteps, type Step } from './runner';
import { toast } from './gas';
import { stepA10, stepA8 } from './steps-history';
import { stepA11 } from './steps-finder';
import { stepA9 } from './steps-order';
import { stepA6, stepA7 } from './steps-publish';
import { stepA1, stepA2, stepA3, stepA4, stepA5 } from './steps-setup';
import { TOASTS } from './texts';

const STEPS: Step[] = [
  { id: 'A1', title: '初期設定でできたタブと保護', run: stepA1 },
  { id: 'A2', title: '_コード の保存場所 A と指定', run: stepA2 },
  { id: 'A3', title: 'ダッシュボードのグラフの題名', run: stepA3 },
  { id: 'A4', title: '表示の列の読み方', run: stepA4 },
  { id: 'A5', title: '定義に合わせる処理', run: stepA5 },
  { id: 'A6', title: '公開と誤りのメモ', run: stepA6 },
  { id: 'A7', title: '長いメニューと足したアイコン', run: stepA7 },
  { id: 'A8', title: '履歴と記録の古い行', run: stepA8 },
  { id: 'A9', title: '注文の記録と通知の失敗', run: stepA9 },
  { id: 'A10', title: '=NOW() のある豆の公開', run: stepA10 },
  { id: 'A11', title: 'TextFinder の動き', run: stepA11 },
];

export function checkAll(): void {
  const result = runSteps({
    steps: STEPS,
    done: doneNumbers(),
    now: () => Date.now(),
    record: (step, judgement) => writeResult(step.id, step.title, judgement),
  });
  toast(result === 'finished' ? TOASTS.checkFinished : TOASTS.pressAgain);
}
