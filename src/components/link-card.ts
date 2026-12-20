import { css, html, nothing } from 'lit';
import { icon } from '../ui/icon';
import { hostname, type Bookmark } from '../veille/veille';
import { youtubeId } from '../veille/meta';

/** Shared by the reading list page and its home card: a link's picture, or its site's initial. */

const VIDEO_HOSTS = /(^|\.)(youtube\.com|youtu\.be|vimeo\.com|dailymotion\.com|twitch\.tv|peertube\.)/;
export const isVideo = (url: string) => !!youtubeId(url) || VIDEO_HOSTS.test(hostname(url));

/** A soft hue per site, so picture-less links still tell sites apart. */
function hue(host: string): number {
  let h = 0;
  for (const c of host) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

const hideBroken = (e: Event) => ((e.target as HTMLImageElement).hidden = true);

export function thumb(b: Bookmark, loading = false) {
  const host = hostname(b.url);
  return html`<span class="thumb ${loading ? 'loading' : ''}" style="--h: ${hue(host)}" aria-hidden="true">
    <span class="initial">${host.charAt(0).toUpperCase()}</span>
    ${b.image ? html`<img src=${b.image} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" @error=${hideBroken} />` : nothing}
    ${isVideo(b.url) ? html`<span class="play">${icon('play')}</span>` : nothing}
  </span>`;
}

export const linkTitle = (b: Bookmark) => b.title ?? `${hostname(b.url)}${pathHint(b.url)}`;

function pathHint(url: string) {
  try {
    const p = decodeURIComponent(new URL(url).pathname).replace(/\/$/, '');
    return p
      ? ` · ${p
          .split('/')
          .pop()!
          .replace(/[-_]+/g, ' ')
          .replace(/\.\w+$/, '')}`
      : '';
  } catch {
    return '';
  }
}

export const thumbStyles = css`
  .thumb {
    position: relative;
    display: grid;
    place-items: center;
    overflow: hidden;
    aspect-ratio: 1.91 / 1;
    border-radius: var(--radius);
    background: light-dark(hsl(var(--h) 30% 88%), hsl(var(--h) 18% 22%));
  }
  .thumb img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .initial {
    font-size: 2rem;
    font-weight: 700;
    letter-spacing: -0.03em;
    color: light-dark(hsl(var(--h) 30% 40%), hsl(var(--h) 30% 70%));
  }
  .play {
    position: absolute;
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border-radius: 50%;
    background: rgb(0 0 0 / 0.55);
    color: white;
    backdrop-filter: blur(4px);
  }
  .play .icon {
    width: 15px;
    height: 15px;
    margin-left: 2px;
    fill: currentColor;
  }
  .thumb.loading::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(100deg, transparent 30%, rgb(255 255 255 / 0.28) 50%, transparent 70%);
    background-size: 250% 100%;
    animation: shimmer 1.2s linear infinite;
  }
  @keyframes shimmer {
    from {
      background-position: 120% 0;
    }
    to {
      background-position: -120% 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .thumb.loading::after {
      animation: none;
      opacity: 0.5;
    }
  }
`;

/** The paste field: a pasted link is saved at once, no need to press Enter. */
export function pasteField(onAdd: (text: string) => boolean, placeholder = 'Colle un lien : article, vidéo, podcast…') {
  const submit = (e: Event) => {
    e.preventDefault();
    const input = (e.target as HTMLFormElement).elements.namedItem('url') as HTMLInputElement;
    if (onAdd(input.value)) input.value = '';
  };
  const paste = (e: ClipboardEvent) => {
    const input = e.target as HTMLInputElement;
    if (input.value.trim()) return; // pasting into a half-typed address: let the user finish
    const text = e.clipboardData?.getData('text') ?? '';
    if (onAdd(text)) {
      e.preventDefault();
      input.value = '';
    }
  };
  return html`<form class="paste" @submit=${submit}>
    ${icon('link')}
    <input
      name="url"
      type="url"
      inputmode="url"
      autocomplete="off"
      placeholder=${placeholder}
      aria-label="Lien à mettre de côté"
      @paste=${paste}
    />
    <button class="btn">Ajouter</button>
  </form>`;
}

export const pasteStyles = css`
  .paste {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 40px;
    padding: 0 4px 0 12px;
    border-radius: var(--radius);
    background: var(--bg-sunken);
    box-shadow: inset 0 0 0 1px var(--line-strong);
    color: var(--muted);
    transition: box-shadow var(--fast) var(--ease);
  }
  .paste:focus-within {
    box-shadow:
      inset 0 0 0 1px var(--accent),
      0 0 0 3px var(--accent-soft);
  }
  .paste input {
    flex: 1;
    min-width: 0;
    align-self: stretch;
    border: 0;
    background: none;
    outline: 2px solid transparent;
    color: var(--text);
  }
  .paste input::placeholder {
    color: var(--muted);
  }
  .paste .btn {
    min-height: 30px;
  }
`;

/** When a link was saved, from its day: « aujourd’hui », « hier », « il y a 3 j », then the date. */
export function savedLabel(day: string, today: string): string {
  const days = Math.round((Date.parse(`${today}T12:00:00`) - Date.parse(`${day}T12:00:00`)) / 864e5);
  if (days <= 0) return 'aujourd’hui';
  if (days === 1) return 'hier';
  if (days < 7) return `il y a ${days} j`;
  const d = new Date(`${day}T12:00:00`);
  return d.toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'short',
    ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }),
  });
}
