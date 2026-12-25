/** The addresses in a text that is nothing but addresses. Null for ordinary text. */
export function parseLinks(text: string): string[] | null {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  if (!parts.length || parts.length > 40) return null;
  const urls = parts.map((p) => toUrl(p.replace(/^<|>$/g, '')));
  return urls.every((u) => u !== null) ? [...new Set(urls as string[])] : null;
}

function toUrl(part: string): string | null {
  if (!/^(?:https?:\/\/|www\.)\S+$/i.test(part)) return null;
  try {
    const url = new URL(/^www\./i.test(part) ? `https://${part}` : part);
    return url.hostname.includes('.') && !url.username ? url.href : null;
  } catch {
    return null;
  }
}

export const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^(?:www|m)\./, '');
  } catch {
    return '';
  }
};

/** Which YouTube video an address is, and where it should start. */
export function youtube(address: string | undefined): { id: string; start: number } | null {
  if (!address) return null;
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  const host = hostOf(address);
  const path = url.pathname.split('/').filter(Boolean);
  const id =
    host === 'youtu.be' ? path[0]
    : !['youtube.com', 'music.youtube.com', 'youtube-nocookie.com'].includes(host) ? undefined
    : path[0] === 'watch' ? url.searchParams.get('v')
    : ['shorts', 'embed', 'live', 'v'].includes(path[0]) ? path[1] : undefined;
  if (!id || !/^[\w-]{11}$/.test(id)) return null;
  const t = url.searchParams.get('t') ?? url.searchParams.get('start') ?? '';
  const [, h, m, s] = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(t) ?? [];
  return { id, start: Number(h ?? 0) * 3600 + Number(m ?? 0) * 60 + Number(s ?? 0) };
}

export const youtubePicture = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
export const youtubePlayer = ({ id, start }: { id: string; start: number }) =>
  `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&rel=0&controls=0&fs=0&disablekb=1&iv_load_policy=3&enablejsapi=1${start ? `&start=${start}` : ''}`;

/** A readable name made from the address alone, for sites that will not say what they are called. */
export function guessTitle(address: string): string {
  const url = new URL(address);
  const words = (p: string) => {
    let t = p;
    try {
      t = decodeURIComponent(p);
    } catch { /* leave it */ }
    return t.replace(/\.(?:html?|php|aspx?|pdf)$/i, '').replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim();
  };
  // The last part that reads like words, not like a number or a code.
  const last = url.pathname.split('/').filter(Boolean).map(words).findLast((p) => /\p{L}{3}/u.test(p) && !/^[\da-f]{8,}$/i.test(p) && !/^\w*\d\w*$/.test(p.replace(/ /g, '-')));
  const host = hostOf(address);
  const name = last ?? host.split('.').slice(0, -1).pop() ?? host;
  return (name[0].toUpperCase() + name.slice(1)).slice(0, 120);
}
