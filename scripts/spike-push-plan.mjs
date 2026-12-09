// 技術検証のフォルダ（spikes/<名前>）をテスト用スクリプトに送るときの、送るファイルの一覧を作る純粋関数。
// ファイルシステムは触らない。フォルダの中身は listDir で受け取る。
//   planSpikePush({ name, pushJson, listDir })
//   name: spikes 以下のフォルダ名。pushJson: push.json を読んだ値（なければ null）
//   listDir(dir): リポジトリの根からの相対パス dir にあるファイル名の配列。フォルダがなければ null
// 戻り値
//   { ok: true, mode: 'direct', rootDir }: push.json がない。gas/ をそのまま送る
//   { ok: true, mode: 'collect', files: [{ from, to }] }: from は根からの相対パス、to は一時フォルダの中の名前
//   { ok: false, error }

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const FROM_RE = /^spikes\/[A-Za-z0-9][A-Za-z0-9._-]*\/gas$/;
const MANIFEST = 'appsscript.json';

const fail = (error) => ({ ok: false, error });
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function planSpikePush({ name, pushJson, listDir }) {
  if (typeof name !== 'string' || !NAME_RE.test(name) || name.includes('..')) {
    return fail(`フォルダ名が決まりに合いません: ${String(name)}`);
  }
  const rootDir = `spikes/${name}/gas`;
  const own = listDir(rootDir);
  if (!Array.isArray(own)) return fail(`${rootDir} がありません`);
  if (!own.includes(MANIFEST)) return fail(`${rootDir}/${MANIFEST} がありません`);
  if (pushJson === null || pushJson === undefined) return { ok: true, mode: 'direct', rootDir };

  if (!isObject(pushJson) || !Array.isArray(pushJson.include)) {
    return fail('push.json は { "include": [...] } の形で書いてください');
  }
  const files = own.map((n) => ({ from: `${rootDir}/${n}`, to: n }));
  const taken = new Set(own);
  for (const item of pushJson.include) {
    if (!isObject(item) || typeof item.from !== 'string' || !Array.isArray(item.files)) {
      return fail(
        'push.json の include の項目は { "from": "...", "files": [...] } の形で書いてください',
      );
    }
    const from = item.from;
    if (from.includes('..')) return fail(`from に .. は使えません: ${from}`);
    if (!FROM_RE.test(from)) return fail(`from は spikes/<フォルダ>/gas の形だけです: ${from}`);
    const there = listDir(from);
    if (!Array.isArray(there)) return fail(`${from} がありません`);
    for (const file of item.files) {
      if (typeof file !== 'string' || file === '')
        return fail(`files に文字列でないものがあります: ${String(file)}`);
      if (file.includes('..')) return fail(`ファイル名に .. は使えません: ${file}`);
      if (file.includes('/') || file.includes('\\'))
        return fail(`ファイル名にフォルダの区切りは使えません: ${file}`);
      if (file === MANIFEST)
        return fail(`${MANIFEST} は足せません（マニフェストは自分の gas/ のものだけを送ります）`);
      if (!/\.(js|html)$/.test(file)) return fail(`足せるのは .js と .html だけです: ${file}`);
      if (!there.includes(file)) return fail(`${from}/${file} がありません`);
      if (taken.has(file)) return fail(`名前が重なっています: ${file}`);
      taken.add(file);
      files.push({ from: `${from}/${file}`, to: file });
    }
  }
  return { ok: true, mode: 'collect', files };
}
