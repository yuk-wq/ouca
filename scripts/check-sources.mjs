// sources.md の各行の URL を取り、ページの本文に原文があるかを確かめる（npm run check:sources）。
// ネットワークを使う。CI には入れない。
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSources, SOURCES_PATH } from './check-docs-refs.mjs';

const NAMED = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
};

// HTML から文字を取り出す（タグを除き、文字参照を戻し、空白を詰める）
export function extractText(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (all, dec, hex, name) => {
      if (dec) return String.fromCodePoint(+dec);
      if (hex) return String.fromCodePoint(parseInt(hex, 16));
      return NAMED[name.toLowerCase()] ?? all;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

// 空白をすべて除き、引用符とダッシュをそろえる
function squash(s) {
  return s.replace(/[‘’′]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/\s+/g, '');
}

export function containsQuote(pageText, quote) {
  const q = squash(quote);
  return q !== '' && squash(pageText).includes(q);
}

// ページの本文に原文があれば ok、なければ missing
export function judgeQuote(pageText, quote) {
  return { status: containsQuote(pageText, quote) ? 'ok' : 'missing' };
}

export function formatResult(id, result) {
  if (result.status === 'ok') return `${id} OK`;
  if (result.status === 'missing') return `${id} 原文が見つからない`;
  return `${id} 取得できない（${result.reason}）`;
}

function fetchPage(url) {
  return new Promise((done) => {
    execFile(
      'curl',
      ['-sSL', '--max-time', '30', '--fail', url],
      { maxBuffer: 64 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) done({ error: (stderr || err.message).trim().split('\n')[0] });
        else done({ html: stdout });
      },
    );
  });
}

async function main() {
  const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
  const file = join(root, SOURCES_PATH);
  if (!existsSync(file)) {
    console.error(`${SOURCES_PATH} がない`);
    process.exit(1);
  }
  const { rows, error } = parseSources(readFileSync(file, 'utf8'));
  if (error) {
    console.error(`${SOURCES_PATH}: ${error}`);
    process.exit(1);
  }
  const pages = new Map(); // URL（# 以降を除く）-> Promise
  const pageOf = (url) => {
    const key = url.split('#')[0];
    if (!pages.has(key)) {
      pages.set(
        key,
        fetchPage(key).then((r) => (r.error ? r : { text: extractText(r.html) })),
      );
    }
    return pages.get(key);
  };
  let failed = false;
  for (const r of rows) {
    const page = await pageOf(r.url);
    const result = page.error
      ? { status: 'error', reason: page.error }
      : judgeQuote(page.text, r.quote);
    if (result.status !== 'ok') failed = true;
    console.log(formatResult(r.id, result));
  }
  if (failed) process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
