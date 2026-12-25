import * as ops from '../shared/doc';
import { guessTitle, hostOf, youtube, youtubePicture } from '../shared/links';
import { show } from './camera';
import { storePicture } from './images';
import { landing, park } from './landing';
import { pauseOrGo } from './Player';
import { commit, get, select, set } from './store';

/** Puts link cards on the board at once, and fills in names and pictures as the sites answer. */
export function addLinks(urls: string[], at?: { x: number; y: number }) {
  const spot = at ? { ...at, exact: true } : landing('web');
  const cards = urls.map((url) => {
    const video = youtube(url);
    return { url, title: video ? 'YouTube video' : guessTitle(url), src: video ? ops.uid() : undefined };
  });
  const made = ops.addLinks(get().doc, cards, spot.x - 140, spot.y - (cards[0].src ? 110 : 32));
  commit(made.doc);
  select(made.ids);
  set({ pill: true });
  park();
  if (!spot.exact || made.ids.length > 1) show(made.ids);
  made.ids.forEach((id, i) => void describe(id, cards[i].title));
}

interface About { title?: string; picture?: string }

async function describe(id: string, guess: string) {
  const { url, src: early } = get().doc.nodes[id];
  const video = youtube(url);
  // The picture of a video is known without asking.
  if (video && early) void storePicture(early, youtubePicture(video.id));
  const about = await lookUp(url!).catch((): About => ({}));
  const n = get().doc.nodes[id];
  if (!n) return;
  const whole = about.title?.replace(/\s+/g, ' ').trim();
  const title = whole && whole.length > 90 ? `${whole.slice(0, 88).trimEnd()}…` : whole;
  let { doc } = get();
  // Not if it was given another name in the meantime.
  if (title && n.text === guess) doc = ops.update(doc, id, { text: title });
  const picture = !n.src && about.picture?.startsWith('https://') ? about.picture : undefined;
  const src = picture && ops.uid();
  if (src) doc = ops.update(doc, id, { src });
  commit(doc, true);
  if (src) void storePicture(src, picture);
}

const ask = async (url: string) => {
  const answer = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(7000) });
  if (!answer.ok) throw new Error(String(answer.status));
  return answer;
};

/** Many sites do not let another page read them. The ones below have a door for it. */
async function lookUp(url: string): Promise<About> {
  const { pathname, hostname } = new URL(url);
  const host = hostOf(url);
  const path = pathname.split('/').filter(Boolean);
  if (youtube(url)) {
    const v = await (await ask(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${youtube(url)!.id}`)}`)).json();
    return { title: v.title };
  }
  if (host === 'vimeo.com' && /^\d+$/.test(path[0] ?? '')) {
    const v = await (await ask(`https://vimeo.com/api/oembed.json?width=640&url=${encodeURIComponent(url)}`)).json();
    return { title: v.title, picture: v.thumbnail_url };
  }
  if (host.endsWith('wikipedia.org') && path[0] === 'wiki' && path[1]) {
    const w = await (await ask(`https://${hostname.replace('.m.', '.')}/api/rest_v1/page/summary/${path[1]}`)).json();
    return { title: w.title, picture: w.thumbnail?.source };
  }
  if (host === 'github.com' && path.length === 2) {
    const g = await (await ask(`https://api.github.com/repos/${path[0]}/${path[1]}`)).json();
    return { title: g.description ? `${g.full_name}: ${g.description}` : g.full_name, picture: `https://opengraph.githubassets.com/1/${path[0]}/${path[1]}` };
  }
  const answer = await ask(url);
  if (!answer.headers.get('content-type')?.includes('html')) return {};
  const page = new DOMParser().parseFromString(await answer.text(), 'text/html');
  const meta = (name: string) => page.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.getAttribute('content') || undefined;
  const picture = meta('og:image') ?? meta('twitter:image');
  return { title: meta('og:title') ?? page.title, picture: picture && new URL(picture, url).href };
}

export function openLink(id: string) {
  const { url } = get().doc.nodes[id] ?? {};
  if (url) window.open(url, '_blank', 'noopener');
}

export const isVideo = (id: string) => !!youtube(get().doc.nodes[id]?.url);

/** Space on a link card: plays or pauses a video, opens anything else. */
export function useLink(id: string) {
  if (!isVideo(id)) return openLink(id);
  if (get().playing === id) return pauseOrGo();
  set({ playing: id, paused: false, pill: true });
}

/** Enter or a double click on a video: watch it large, going on from where it is. */
export function expandVideo(id: string) {
  if (isVideo(id)) set((s) => ({ playing: id, theater: true, paused: s.playing === id && s.paused, pill: true }));
}
