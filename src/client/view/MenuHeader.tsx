// 見出し、タグライン、お知らせ、案内文（app-screens.md §2.1）。
import { useState } from 'preact/hooks';
import { MESSAGES } from './messages';

export function PageHeader({ title, tagline = '' }: { title: string; tagline?: string }) {
  return (
    <header class="ouca-app__header">
      <h1 class="ouca-app__title">{title}</h1>
      {tagline !== '' ? <p class="ouca-app__tagline">{tagline}</p> : null}
    </header>
  );
}

/** お知らせ。oneLine なら1行で切り、押すと全文を出す。 */
export function ShopNotice({ text, oneLine = false }: { text: string; oneLine?: boolean }) {
  const [open, setOpen] = useState(false);
  if (text.trim() === '') return null;
  return (
    <section class="ouca-app__notice" aria-label={MESSAGES.notice}>
      {oneLine ? (
        <button
          type="button"
          class={`ouca-app__notice-button${open ? '' : ' ouca-app__notice-button--closed'}`}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {text.trim()}
        </button>
      ) : (
        <p class="ouca-app__text">{text.trim()}</p>
      )}
    </section>
  );
}

export function Guide({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  if (text.trim() === '') return null;
  return (
    <div class="ouca-app__guide">
      <button
        type="button"
        class="ouca-app__button ouca-app__button--sub"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {MESSAGES.guide}
      </button>
      {open ? <p class="ouca-app__text">{text}</p> : null}
    </div>
  );
}
