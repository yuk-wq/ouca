// 調査用の書き出しの、オーナーに見せる文（設計書 §2.14）。

const jstParts = (now: Date): { date: string; time: string } => {
  const iso = new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
};

export const EXPORT_TEXTS = {
  /** 置き換えた名前と端末ID の頭の文字（「お客さん1」「端末1」）。名前の頭の文字は、お客さんタブの名前と同じ文字だが、タブを指さない */
  aliasPrefix: { name: 'お客さん', device: '端末' },
  /** 作っている間の名前。途中で失敗すると、この名前のまま残る */
  working: 'OUCA 調査用（作成中。共有しないでください）',
  /** 全部のタブを伏せ終えたときの名前 */
  done: (now: Date): string => {
    const { date, time } = jstParts(now);
    return `OUCA 調査用 ${date} ${time}`;
  },
  dialogTitle: '調査用に書き出しました',
  intro: '名前、備考、端末ID、通知先メールを伏せたコピーを作りました。',
  link: '書き出したコピーを開く',
  next: '中身を確認してから、共有の画面で、開発者を『閲覧者』にして共有してください。',
  notMasked: 'メニューの設定のタブのメモは伏せていません。自分で足したタブは入れていません。',
  missingHeader: (tab: string, header: string): string =>
    `${tab} タブの見出し『${header}』が見つからないので、書き出しませんでした。見出しを元に戻してから、もう一度押してください。`,
};
