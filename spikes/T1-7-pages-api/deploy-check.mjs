// デプロイの後の検証の純粋関数。設計への影響の文は DESIGN.md §2 の表と同じ。

const IMPACTS = {
  'P5/両方開ける': '設計書 §3.4、§4.4 のまま',
  'P5/開けない': 'メインのセッションが、ワークフローの出力を見て理由を調べ、決める',
  'P5-snap/前の中身は残らない':
    '設計書 §4.4 の「リリースのたびに、すべてのバージョンの画面をまとめて出す」のまま',
  'P5-snap/前の中身が残る':
    'まとめて出す決まりは変えない（前回のデプロイの中身に頼らない）。結果だけを記録する',
  'P5-missing/404 が返る':
    '入口のページは、JS の読み込みの失敗で、バージョンが見つからないと判断する（設計書 §1 の案内。T5-1）',
  'P5-missing/入口のページが返る':
    '入口のページは、JS の読み込みの失敗で判断する。ないパスに入口のページが返ることを、T5-1 の仕様に書く',
  'P5-missing/ほかの応答': 'メインのセッションが、T5-1 の前に判断する',
};

// 取得した1つのパスの結果を判定する。expect は { type: 'html' | 'js', version }
export function judgePath({ status, contentType, body }, expect) {
  const type = String(contentType ?? '').toLowerCase();
  if (status === 404) return 'missing-404';
  if (status !== 200) return 'other';
  const isHtml = type.startsWith('text/html');
  const isJs = type.startsWith('text/javascript') || type.startsWith('application/javascript');
  if (expect.type === 'js' && isHtml) return 'fallback-html';
  const typeOk = expect.type === 'html' ? isHtml : isJs;
  if (typeOk && String(body ?? '').includes(expect.version)) return 'present';
  return 'other';
}

const result = (scenario, verdict, basis) => ({
  scenario,
  verdict,
  basis,
  impact: IMPACTS[`${scenario}/${verdict}`],
});

// results は { A, B, C }。それぞれ { パス: { judge, status, contentType } }
// A は v1 だけ、B は v2 だけ、C は v1 と v2 を入れたデプロイ
export function judgeDeployments(results) {
  const out = [];
  const c = results.C ?? {};
  const bothPaths = ['/v1/', '/v1/probe.js', '/v2/', '/v2/probe.js'];
  const bad = bothPaths.filter((p) => c[p]?.judge !== 'present');
  out.push(
    result(
      'P5',
      bad.length === 0 ? '両方開ける' : '開けない',
      bad.length === 0 ? bothPaths.join(' ') : `present でない: ${bad.join(' ')}`,
    ),
  );

  const snap = results.B?.['/v1/probe.js'];
  const snapPresent = snap?.judge === 'present';
  out.push(
    result(
      'P5-snap',
      snapPresent ? '前の中身が残る' : '前の中身は残らない',
      `B の /v1/probe.js: ${snap?.judge ?? '取得なし'}`,
    ),
  );

  const miss = c['/v9/probe.js'];
  const detail = `status ${miss?.status ?? '-'}、Content-Type ${miss?.contentType ?? '-'}`;
  let verdict = 'ほかの応答';
  if (miss?.judge === 'missing-404') verdict = '404 が返る';
  else if (miss?.judge === 'fallback-html') verdict = '入口のページが返る';
  out.push(result('P5-missing', verdict, detail));
  return out;
}
