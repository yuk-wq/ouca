// DESIGN.md §5.5 ワークフローと画面のファイルのテスト。
// deploy-check.mjs の判定は DESIGN.md §2 の表と同じ文を返す。build-pages.mjs はダミーの URL で動かす。
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
// @ts-expect-error .mjs には型がない
import { checkApiUrl } from '../build-pages.mjs';
// @ts-expect-error .mjs には型がない
import { judgeDeployments, judgePath } from '../deploy-check.mjs';
import { designImpact, DEPLOY_SCENARIOS, designVerdicts } from './design-table';

/* eslint-disable @typescript-eslint/no-explicit-any */
const ROOT = resolve(import.meta.dirname, '..');
const REPO = resolve(ROOT, '../..');
const DUMMY_URL = 'https://script.google.com/macros/s/AKfyDUMMY0123456789_-abc/exec';

describe('checkApiUrl', () => {
  it('https://script.google.com/macros/s/<ID>/exec を受け付ける', () => {
    expect(checkApiUrl(DUMMY_URL)).toBe(true);
  });
  it('http:、ほかのホスト、/dev、引数つき、空、余計なパスを拒否する', () => {
    for (const u of [
      'http://script.google.com/macros/s/AKfyDUMMY/exec',
      'https://example.com/macros/s/AKfyDUMMY/exec',
      'https://script.google.com/macros/s/AKfyDUMMY/dev',
      'https://script.google.com/macros/s/AKfyDUMMY/exec?x=1',
      'https://script.google.com/macros/s/AKfyDUMMY/exec/extra',
      'https://script.google.com/macros/s/AKfyDUMMY/exec#a',
      'https://script.google.com/macros/s//exec',
      'https://script.google.com.evil.example/macros/s/AKfyDUMMY/exec',
      '',
    ]) {
      expect(checkApiUrl(u), u).toBe(false);
    }
    expect(checkApiUrl(undefined)).toBe(false);
  });
});

describe('judgePath', () => {
  const js = { type: 'js', version: 'v1' };
  const html = { type: 'html', version: 'v1' };
  it('status 200、決めた Content-Type、そのバージョンの文字がある JS は present', () => {
    for (const contentType of ['text/javascript; charset=utf-8', 'application/javascript']) {
      expect(
        judgePath({ status: 200, contentType, body: 'const V = "v1";' }, js),
        contentType,
      ).toBe('present');
    }
  });
  it('status 200、text/html、そのバージョンの文字がある HTML は present', () => {
    expect(
      judgePath({ status: 200, contentType: 'text/html; charset=utf-8', body: '<p>v1</p>' }, html),
    ).toBe('present');
  });
  it('status 404 は missing-404', () => {
    expect(judgePath({ status: 404, contentType: 'text/html', body: 'Not found' }, js)).toBe(
      'missing-404',
    );
  });
  it('JS のパスに status 200 の text/html が返れば fallback-html', () => {
    expect(
      judgePath(
        { status: 200, contentType: 'text/html; charset=utf-8', body: '<html>v1</html>' },
        js,
      ),
    ).toBe('fallback-html');
  });
  it('Content-Type が違う、バージョンの文字がない、そのほかの status は other', () => {
    expect(judgePath({ status: 200, contentType: 'text/plain', body: 'v1' }, js)).toBe('other');
    expect(
      judgePath({ status: 200, contentType: 'text/javascript', body: 'const V = "v2";' }, js),
    ).toBe('other');
    expect(judgePath({ status: 500, contentType: 'text/javascript', body: 'v1' }, js)).toBe(
      'other',
    );
    expect(judgePath({ status: 200, contentType: '', body: 'v1' }, js)).toBe('other');
  });
});

describe('judgeDeployments', () => {
  const r = (judge: string, status = 200, contentType = 'text/javascript') => ({
    judge,
    status,
    contentType,
  });
  const present = r('present');
  // A は v1 だけ、B は v2 だけ、C は v1 と v2。B の /v1/probe.js は、ないものとする
  const deployments = (over: { B?: any; c9?: any; c2?: any } = {}) => ({
    A: { '/': present, '/entry.js': present, '/v1/': present, '/v1/probe.js': present },
    B: { '/v1/probe.js': over.B ?? r('missing-404', 404, 'text/html') },
    C: {
      '/': present,
      '/entry.js': present,
      '/v1/': present,
      '/v1/probe.js': present,
      '/v2/': present,
      '/v2/probe.js': over.c2 ?? present,
      '/v9/probe.js': over.c9 ?? r('missing-404', 404, 'text/html'),
    },
  });
  const verdictOf = (res: any[], scenario: string) => res.find((x) => x.scenario === scenario);
  const expectVerdict = (res: any[], scenario: string, verdict: string) => {
    const x = verdictOf(res, scenario);
    expect(x, scenario).toBeDefined();
    expect(x.verdict).toBe(verdict);
    expect(x.impact).toBe(designImpact(scenario, verdict));
  };

  it('P5: 両方を入れたデプロイで、/v1/ と /v2/ の index.html と probe.js がすべて present なら「両方開ける」', () => {
    expectVerdict(judgeDeployments(deployments()), 'P5', '両方開ける');
  });
  it('P5: どれかが present でなければ「開けない」', () => {
    expectVerdict(judgeDeployments(deployments({ c2: r('other', 500) })), 'P5', '開けない');
  });
  it('P5-snap: v2 だけのデプロイで /v1/probe.js が present でなければ「前の中身は残らない」', () => {
    expectVerdict(judgeDeployments(deployments()), 'P5-snap', '前の中身は残らない');
  });
  it('P5-snap: present なら「前の中身が残る」', () => {
    expectVerdict(judgeDeployments(deployments({ B: present })), 'P5-snap', '前の中身が残る');
  });
  it('P5-missing: /v9/probe.js が 404 なら「404 が返る」', () => {
    expectVerdict(judgeDeployments(deployments()), 'P5-missing', '404 が返る');
  });
  it('P5-missing: 入口のページが返れば「入口のページが返る」', () => {
    const res = judgeDeployments(deployments({ c9: r('fallback-html', 200, 'text/html') }));
    expectVerdict(res, 'P5-missing', '入口のページが返る');
  });
  it('P5-missing: ほかの応答なら「ほかの応答」で、status と Content-Type を basis に記録する', () => {
    const res = judgeDeployments(deployments({ c9: r('other', 403, 'application/xml') }));
    expectVerdict(res, 'P5-missing', 'ほかの応答');
    expect(verdictOf(res, 'P5-missing').basis).toContain('403');
    expect(verdictOf(res, 'P5-missing').basis).toContain('application/xml');
  });
  it('判定を出すシナリオが、DESIGN.md の表の P5、P5-snap、P5-missing と同じ', () => {
    const res = judgeDeployments(deployments());
    expect(res.map((x: any) => x.scenario).sort()).toEqual([...DEPLOY_SCENARIOS].sort());
    for (const sc of DEPLOY_SCENARIOS) {
      expect(
        designVerdicts().some((v) => v.scenario === sc),
        sc,
      ).toBe(true);
    }
  });
});

describe('build-pages.mjs', () => {
  const tmp: string[] = [];
  afterAll(() => {
    for (const d of tmp) rmSync(d, { recursive: true, force: true });
  });
  const dir = () => {
    const d = mkdtempSync(resolve(tmpdir(), 't17-build-'));
    tmp.push(d);
    return d;
  };
  const run = (out: string, env: Record<string, string>) =>
    spawnSync(
      process.execPath,
      [resolve(ROOT, 'build-pages.mjs'), '--out', out, '--versions', 'v1,v2'],
      { env: { ...process.env, T17_BUILD: 'abc1234', ...env }, encoding: 'utf8' },
    );

  it('ダミーの URL で、入口のページとバージョンごとのファイルがそろう', () => {
    const out = dir();
    execFileSync(
      process.execPath,
      [resolve(ROOT, 'build-pages.mjs'), '--out', out, '--versions', 'v1,v2'],
      {
        env: { ...process.env, T17_API_URL: DUMMY_URL, T17_BUILD: 'abc1234' },
        stdio: 'pipe',
      },
    );
    for (const f of [
      'index.html',
      'entry.js',
      'v1/index.html',
      'v1/probe.js',
      'v2/index.html',
      'v2/probe.js',
    ]) {
      expect(existsSync(resolve(out, f)), f).toBe(true);
    }
    expect(readFileSync(resolve(out, 'index.html'), 'utf8')).toContain('entry.js');
    const v1 = readFileSync(resolve(out, 'v1/index.html'), 'utf8');
    expect(v1).toContain('./probe.js');
    const probe = readFileSync(resolve(out, 'v1/probe.js'), 'utf8');
    expect(probe).toContain('v1');
    expect(probe).toContain(DUMMY_URL);
    expect(probe).toContain('abc1234');
    expect(readFileSync(resolve(out, 'v2/probe.js'), 'utf8')).toContain('v2');
  }, 120_000);
  it('T17_API_URL が形に合わないと止まり、URL をログに出さない', () => {
    const bad = 'https://example.com/secret-dummy-path/exec';
    const r = run(dir(), { T17_API_URL: bad });
    expect(r.status).not.toBe(0);
    expect(r.stdout + r.stderr).not.toContain('secret-dummy-path');
  }, 120_000);
  it('T17_API_URL がないときも止まる', () => {
    const env: Record<string, string> = { T17_API_URL: '' };
    expect(run(dir(), env).status).not.toBe(0);
  }, 120_000);
});

describe('ワークフロー（.github/workflows/spike-t17-pages.yml）', () => {
  const yml = () => readFileSync(resolve(REPO, '.github/workflows/spike-t17-pages.yml'), 'utf8');
  // 手順（- name:、- uses:、- run: で始まる塊）に分ける
  const steps = () =>
    yml()
      .split(/^\s*-\s+(?=(?:name|uses|run|id):)/m)
      .slice(1);

  it('secrets. が、wrangler-action の with の中にだけ出る', () => {
    const text = yml();
    expect(text).toContain('secrets.CLOUDFLARE_API_TOKEN');
    expect(text).toContain('secrets.CLOUDFLARE_ACCOUNT_ID');
    const total = (text.match(/secrets\./g) ?? []).length;
    let inside = 0;
    for (const s of steps()) {
      const n = (s.match(/secrets\./g) ?? []).length;
      if (n === 0) continue;
      expect(s, 'secrets. を使う手順').toContain('cloudflare/wrangler-action@');
      const withAt = s.search(/^\s*with:/m);
      expect(withAt).toBeGreaterThanOrEqual(0);
      expect(s.slice(0, withAt)).not.toContain('secrets.');
      inside += n;
    }
    expect(inside).toBe(total);
  });
  it('permissions が contents: read だけ', () => {
    const lines = yml().split('\n');
    const found: string[] = [];
    lines.forEach((line, i) => {
      const m = line.match(/^(\s*)permissions:\s*(.*)$/);
      if (!m) return;
      expect(m[2], 'permissions は1行で書かない').toBe('');
      const indent = m[1]!.length;
      for (const l of lines.slice(i + 1)) {
        if (l.trim() === '') continue;
        if (l.length - l.trimStart().length <= indent) break;
        found.push(l.trim());
      }
    });
    expect(found).toEqual(['contents: read']);
  });
  it('uses: がすべてコミットの ID（40桁）で固定されている', () => {
    const uses = [...yml().matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)].map((m) => m[1]!);
    expect(uses.length).toBeGreaterThanOrEqual(3);
    for (const u of uses) expect(u, u).toMatch(/@[0-9a-f]{40}$/);
  });
  it('concurrency を置き、T17_API_URL が空のときはジョブを動かさない', () => {
    const text = yml();
    expect(text).toMatch(/^concurrency:/m);
    expect(text).toMatch(/if:.*vars\.T17_API_URL/);
  });
  it('対象のブランチと、spikes/T1-7-pages-api/ の変更だけで動く。手動の実行もできる', () => {
    const text = yml();
    expect(text).toContain('spike/88-T1-7-pages-api');
    expect(text).toContain('spikes/T1-7-pages-api/**');
    expect(text).toContain('workflow_dispatch');
  });
  it('デプロイは --branch=spike-t17 で行い、本番のブランチ（main）には出さない', () => {
    const text = yml();
    expect(text).toContain('--branch=spike-t17');
    expect(text).not.toMatch(/--branch=main/);
  });
});
