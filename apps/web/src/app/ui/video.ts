import { Component, computed, inject, input } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { TranslocoPipe } from '@jsverse/transloco';
import { Icon } from './icon';

/**
 * Video je samo link (P18). Za poznate servise pravi embed URL; sve ostalo ostaje običan link.
 * Samo ovde generisani URL-ovi (poznati domeni, validiran ID) idu u iframe.
 */
export function embedUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.replace(/^(www\.|m\.)/, '');
  const id = (v: string | null | undefined) => (v && /^[\w-]{4,64}$/.test(v) ? v : null);
  const seg = u.pathname.split('/').filter(Boolean);

  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const v =
      id(u.searchParams.get('v')) ?? (['shorts', 'embed', 'live'].includes(seg[0] ?? '') ? id(seg[1]) : null);
    return v ? `https://www.youtube-nocookie.com/embed/${v}?rel=0&playsinline=1` : null;
  }
  if (host === 'youtu.be') {
    const v = id(seg[0]);
    return v ? `https://www.youtube-nocookie.com/embed/${v}?rel=0&playsinline=1` : null;
  }
  if (host === 'vimeo.com') {
    const v = seg.find((s) => /^\d+$/.test(s));
    return v ? `https://player.vimeo.com/video/${v}` : null;
  }
  if (host === 'loom.com' && seg[0] === 'share') {
    const v = id(seg[1]);
    return v ? `https://www.loom.com/embed/${v}` : null;
  }
  if (host === 'dailymotion.com' && seg[0] === 'video') {
    const v = id(seg[1]?.split('_')[0]);
    return v ? `https://www.dailymotion.com/embed/video/${v}` : null;
  }
  if (host === 'dai.ly') {
    const v = id(seg[0]);
    return v ? `https://www.dailymotion.com/embed/video/${v}` : null;
  }
  return null;
}

export const youtubeSearchUrl = (name: string) =>
  `https://www.youtube.com/results?search_query=${encodeURIComponent(`${name} exercise`)}`;

@Component({
  selector: 'pf-video',
  imports: [Icon, TranslocoPipe],
  template: `
    @if (embed(); as src) {
      <div class="frame">
        <iframe
          [src]="src"
          [title]="title()"
          loading="lazy"
          allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowfullscreen
          referrerpolicy="strict-origin-when-cross-origin"
        ></iframe>
      </div>
    } @else if (url()) {
      <a class="pf-btn pf-btn--secondary" [href]="url()" target="_blank" rel="noopener noreferrer">
        <pf-icon name="play" [size]="18" /> {{ 'exercise.openVideo' | transloco }}
        <pf-icon name="external" [size]="16" />
      </a>
    }
  `,
  styles: `
    .frame {
      position: relative;
      aspect-ratio: 16 / 9;
      border-radius: var(--pf-radius);
      overflow: hidden;
      background: #000;
    }
    iframe {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      border: 0;
    }
  `,
})
export class Video {
  readonly url = input<string | null>(null);
  readonly title = input('Video');
  private readonly sanitizer = inject(DomSanitizer);
  protected readonly embed = computed(() => {
    const src = embedUrl(this.url());
    return src ? this.sanitizer.bypassSecurityTrustResourceUrl(src) : null;
  });
}
