import { describe, expect, it } from 'vitest';
import {
  containsQuote,
  extractText,
  formatResult,
  judgeQuote,
  // @ts-expect-error .mjs には型がない
} from '../scripts/check-sources.mjs';

describe('HTML から文字を取り出す', () => {
  it('タグを除き、空白を詰める', () => {
    expect(extractText('<p>The  maximum\n size</p>\n<b>is</b>   100KB.')).toBe(
      'The maximum size is 100KB.',
    );
  });
  it('script、style、コメントの中身は除く', () => {
    expect(extractText('a<script>var x = 1;</script><style>p{}</style><!-- c -->b')).toBe('a b');
  });
  it('文字参照を戻す', () => {
    expect(extractText('a &amp; b &lt;c&gt; &quot;d&quot; &#39;e&#39; &#x41;&nbsp;f')).toBe(
      'a & b <c> "d" \'e\' A f',
    );
  });
  it('文字参照で書かれた < はタグとして除かない', () => {
    expect(extractText('&lt;div&gt; is')).toBe('<div> is');
  });
});

describe('原文があるかの判定', () => {
  const page = 'The maximum size of a value is 100KB. Other text.';
  it('あれば true、なければ false', () => {
    expect(containsQuote(page, 'maximum size of a value is 100KB')).toBe(true);
    expect(containsQuote(page, 'maximum size of a value is 1MB')).toBe(false);
  });
  it('空白の違いを無視する', () => {
    expect(containsQuote(page, 'maximum  size\nof a value')).toBe(true);
    expect(containsQuote(extractText('size of<code>x</code>value'), 'size of x value')).toBe(true);
  });
  it('引用符の違いを無視する', () => {
    expect(containsQuote('it’s “quoted” text', 'it\'s "quoted" text')).toBe(true);
    expect(containsQuote('it\'s "quoted" text', 'it’s “quoted” text')).toBe(true);
  });
  it('空の原文は見つかったことにしない', () => {
    expect(containsQuote(page, '  ')).toBe(false);
  });
});

describe('出力の行', () => {
  it('OK、原文が見つからない、取得できない（理由）の形', () => {
    expect(formatResult('a', { status: 'ok' })).toBe('a OK');
    expect(formatResult('a', { status: 'missing' })).toBe('a 原文が見つからない');
    expect(formatResult('a', { status: 'error', reason: 'timeout' })).toBe(
      'a 取得できない（timeout）',
    );
  });
});

describe('シナリオ: 原文に当たる文が見つからない主張は、資料にあるとして書かない', () => {
  const page = 'The maximum size of a value is 100KB.';
  it('原文がページの本文にあれば OK', () => {
    expect(judgeQuote(page, 'maximum size of a value')).toEqual({ status: 'ok' });
  });
  it('原文がページの本文になければ、その行を OK にしない', () => {
    expect(judgeQuote(page, 'maximum size of a value is 1MB')).toEqual({ status: 'missing' });
  });
  it('原文が空なら OK にしない', () => {
    expect(judgeQuote(page, '')).toEqual({ status: 'missing' });
  });
});
