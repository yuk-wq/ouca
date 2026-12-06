// spikes/<名前>/gas をテスト用スクリプトに丸ごと送る（技術検証用）。本番には送らない。
// spikes/<名前>/push.json があれば、gas/ と push.json に書いたファイルを一時フォルダ（.spike-push/<名前>/）に集めて送る。
// 使い方: npm run push:spike -- T1-1-self-update
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTestScriptId } from './test-script-id.mjs';
import { planSpikePush } from './spike-push-plan.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const name = process.argv[2];

if (!name || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) {
  console.error('使い方: npm run push:spike -- <spikes 以下のフォルダ名>（例 T1-1-self-update）');
  process.exit(1);
}

const listDir = (dir) => {
  const path = resolve(root, dir);
  if (!existsSync(path) || !statSync(path).isDirectory()) return null;
  return readdirSync(path).filter((n) => statSync(resolve(path, n)).isFile());
};
const pushJsonPath = resolve(root, `spikes/${name}/push.json`);
let pushJson = null;
if (existsSync(pushJsonPath)) {
  try {
    pushJson = JSON.parse(readFileSync(pushJsonPath, 'utf8'));
  } catch {
    console.error(`spikes/${name}/push.json を JSON として読めません。`);
    process.exit(1);
  }
}

const plan = planSpikePush({ name, pushJson, listDir });
if (!plan.ok) {
  console.error(`送れません: ${plan.error}`);
  process.exit(1);
}

const scriptId = readTestScriptId(root);

// 集める場合は、一時フォルダにファイルを置いて、そこを送る（写す途中で失敗しても、成否にかかわらず消す）
const tmpDir = resolve(root, `.spike-push/${name}`);
const tmpConfig = resolve(root, '.clasp.spike-tmp.json');
try {
  let rootDir = plan.rootDir;
  if (plan.mode === 'collect') {
    rmSync(tmpDir, { recursive: true, force: true });
    mkdirSync(tmpDir, { recursive: true });
    for (const f of plan.files) cpSync(resolve(root, f.from), resolve(tmpDir, f.to));
    rootDir = `.spike-push/${name}`;
    console.log(`送るファイル: ${plan.files.map((f) => f.to).join('、')}`);
  }
  // .clasp*.json は .gitignore 済み。rootDir は設定ファイルのあるフォルダからの相対
  writeFileSync(tmpConfig, JSON.stringify({ scriptId, rootDir }));
  // --force: マニフェストの上書きを確かめる問いを出さない（spikes 側のマニフェストを正とする）
  const push = spawnSync('npx', ['clasp', '-P', tmpConfig, 'push', '--force'], {
    cwd: root,
    stdio: 'inherit',
  });
  process.exitCode = push.status ?? 1;
} finally {
  rmSync(tmpConfig, { force: true });
  if (plan.mode === 'collect')
    rmSync(resolve(root, '.spike-push'), { recursive: true, force: true });
}
