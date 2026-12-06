// DESIGN.md §5.4 送る仕組みのテスト。送るファイルの一覧を作る純粋関数（scripts/spike-push-plan.mjs）を確かめる。
import { describe, expect, it } from 'vitest';
// @ts-expect-error .mjs には型がない
import { planSpikePush } from '../scripts/spike-push-plan.mjs';

/* eslint-disable @typescript-eslint/no-explicit-any */
// 入力の形（テストの段階で決めた。報告の「自分で決めたこと」）
//   planSpikePush({ name, pushJson, listDir })
//   name: spikes 以下のフォルダ名。pushJson: push.json を読んだ値（なければ null）
//   listDir(dir): リポジトリのルートからの相対パス dir にあるファイル名の配列。フォルダがなければ null
// 出力
//   { ok: true, mode: 'direct', rootDir }
//   { ok: true, mode: 'collect', files: [{ from, to }] }（from はルートからの相対パス、to は一時フォルダの中の名前）
//   { ok: false, error }（error は理由の文字列。問題のあるファイル名かパスを含む）
const NAME = 'T1-6-admin-drive';
const OWN = `spikes/${NAME}/gas`;
const T17 = 'spikes/T1-7-pages-api/gas';
const dirs: Record<string, string[]> = {
  [OWN]: ['T16Logic.js', 'T16Main.js', 'T16Page.html', 'appsscript.json'],
  [T17]: ['T17Api.js', 'T17Logic.js', 'T17Menu.js', 'appsscript.json'],
  'spikes/T1-1-self-update/gas': ['Code.js', 'appsscript.json'],
};
const listDir = (d: string) => dirs[d] ?? null;
const plan = (pushJson: unknown, name = NAME, ld = listDir): any =>
  planSpikePush({ name, pushJson, listDir: ld });
const include = (files: string[], from = T17) => ({ include: [{ from, files }] });

describe('planSpikePush（push.json がない）', () => {
  it('gas/ をそのまま送る（今までのフォルダの送り方は変わらない）', () => {
    const r = plan(null, 'T1-1-self-update');
    expect(r).toEqual({ ok: true, mode: 'direct', rootDir: 'spikes/T1-1-self-update/gas' });
  });
  it('gas/ に appsscript.json がなければ止める', () => {
    const r = plan(null, 'T1-1-self-update', () => ['Code.js']);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('appsscript.json');
  });
  it('gas/ のフォルダがなければ止める', () => {
    expect(plan(null, 'T9-none', () => null).ok).toBe(false);
  });
});

describe('planSpikePush（push.json がある）', () => {
  it('gas/ のファイルと、足すファイルを並べる', () => {
    const r = plan(include(['T17Api.js', 'T17Logic.js']));
    expect(r.ok).toBe(true);
    expect(r.mode).toBe('collect');
    expect(r.files.map((x: any) => x.to).sort()).toEqual(
      [...dirs[OWN]!, 'T17Api.js', 'T17Logic.js'].sort(),
    );
    for (const x of r.files) expect(x.from.endsWith('/' + x.to), x.to).toBe(true);
    const t17 = r.files.filter((x: any) => x.to.startsWith('T17'));
    for (const x of t17) expect(x.from).toBe(`${T17}/${x.to}`);
    const own = r.files.filter((x: any) => !x.to.startsWith('T17'));
    for (const x of own) expect(x.from).toBe(`${OWN}/${x.to}`);
  });
  it('マニフェストは、自分の gas/ の appsscript.json だけを送る', () => {
    const r = plan(include(['T17Api.js']));
    const manifests = r.files.filter((x: any) => x.to === 'appsscript.json');
    expect(manifests).toEqual([{ from: `${OWN}/appsscript.json`, to: 'appsscript.json' }]);
  });
  it('include が空なら、gas/ のファイルだけを並べる', () => {
    const r = plan({ include: [] });
    expect(r.ok).toBe(true);
    expect(r.files.map((x: any) => x.to).sort()).toEqual([...dirs[OWN]!].sort());
  });
  it('足せるのは .js と .html だけ。appsscript.json は理由を出して止める', () => {
    const r = plan(include(['appsscript.json']));
    expect(r.ok).toBe(false);
    expect(r.error).toContain('appsscript.json');
    expect(plan(include(['notes.md'])).ok).toBe(false);
    expect(plan(include(['T17Api.ts'])).ok).toBe(false);
  });
  it('.. を含むパスを止める（ファイル名と from の両方）', () => {
    const a = plan(include(['../../T1-6-admin-drive/gas/T16Main.js']));
    expect(a.ok).toBe(false);
    expect(a.error).toContain('..');
    const b = plan(include(['T17Api.js'], 'spikes/T1-7-pages-api/../../secrets'));
    expect(b.ok).toBe(false);
    expect(b.error).toContain('..');
  });
  it('ファイル名にフォルダの区切りを含むものを止める', () => {
    expect(plan(include(['sub/T17Api.js'])).ok).toBe(false);
    expect(plan(include(['/etc/passwd.js'])).ok).toBe(false);
  });
  it('spikes/<フォルダ>/gas の外を指す from を止める', () => {
    for (const from of [
      'src/server',
      '/etc',
      'spikes/T1-7-pages-api',
      'spikes/T1-7-pages-api/page',
      'scripts',
      '',
    ]) {
      const r = plan(include(['T17Api.js'], from), NAME, (d) =>
        d === OWN ? dirs[OWN]! : ['T17Api.js'],
      );
      expect(r.ok, from).toBe(false);
      expect(r.error, from).not.toBe('');
    }
  });
  it('ないファイルとないフォルダを、ファイル名を出して止める', () => {
    const missing = plan(include(['T17Missing.js']));
    expect(missing.ok).toBe(false);
    expect(missing.error).toContain('T17Missing.js');
    expect(plan(include(['T17Api.js'], 'spikes/T9-none/gas')).ok).toBe(false);
  });
  it('gas/ のファイルと名前が重なるものを、ファイル名を出して止める', () => {
    const ld = (d: string) => (d === T17 ? ['T16Main.js', 'T17Api.js'] : dirs[OWN]!);
    const r = plan(include(['T16Main.js']), NAME, ld);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('T16Main.js');
  });
  it('足すファイルどうしの名前の重なりも止める', () => {
    const r = plan(include(['T17Api.js', 'T17Api.js']));
    expect(r.ok).toBe(false);
    expect(r.error).toContain('T17Api.js');
  });
  it('push.json の形が違うもの（include が配列でない、files が配列でない、文字列でない）を止める', () => {
    for (const bad of [
      {},
      { include: 'x' },
      { include: [{ from: T17 }] },
      { include: [{ from: T17, files: 'T17Api.js' }] },
      { include: [{ from: T17, files: [1] }] },
      { include: [null] },
      [],
      'text',
    ]) {
      expect(plan(bad).ok, JSON.stringify(bad)).toBe(false);
    }
  });
  it('フォルダ名が決まりに合わないものを止める', () => {
    expect(plan(null, '../x').ok).toBe(false);
    expect(plan(null, '').ok).toBe(false);
  });
});
