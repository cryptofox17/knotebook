import { palette } from '../shared/color';
import * as ops from '../shared/doc';
import { youtube, youtubePicture } from '../shared/links';
import type { BoardDoc, Media } from '../shared/model';
import { show } from './camera';
import { isEmbedded, post } from './host';
import { landing, park } from './landing';
import { commit, get, notify, select, set } from './store';

/**
 * Pictures live in the Penpot file. The board shows them from memory: the ones just added right away, the
 * others after asking the plugin for them once. A copy in the browser makes reopening quick, and holds on to
 * new ones until Penpot has them.
 */
const LONGEST = 2000;
const KEEP_AS_IS = 3_000_000;
const SHOWN = 320;
const KEPT = 150;

const asked = new Set<string>();
/** Added, but not stored by Penpot yet. */
export const waiting = new Set<string>();

const shelf = new Promise<IDBDatabase | null>((resolve) => {
  try {
    const open = indexedDB.open('thoughtboard', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('pictures').createIndex('at', 'at');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => resolve(null);
  } catch {
    resolve(null);
  }
});
const run = async <T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> => {
  const db = await shelf;
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const q = work(db.transaction('pictures', mode).objectStore('pictures'));
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
};
/** The picture itself, if it is in reach. */
export async function pictureOf(src: string): Promise<Blob | null> {
  const kept = (await run('readonly', (s) => s.get(src))) as { blob: Blob } | undefined;
  if (kept) return kept.blob;
  const url = get().pixels[src];
  try { return url?.startsWith('blob:') ? await (await fetch(url)).blob() : null; } catch { return null; }
}
export async function keep(src: string, blob: Blob) {
  await run('readwrite', (s) => s.put({ blob, at: Date.now() }, src));
  const count = (await run('readonly', (s) => s.count())) ?? 0;
  if (count <= KEPT) return;
  // Only ones Penpot has as well.
  const { media = {} } = get().doc;
  const keys = ((await run('readonly', (s) => s.index('at').getAllKeys(undefined, count - KEPT))) ?? []) as string[];
  for (const key of keys) if (media[key] || !waiting.has(key)) await run('readwrite', (s) => s.delete(key) as IDBRequest<undefined>);
}

function reveal(src: string, blob: Blob) {
  set((s) => ({ pixels: { ...s.pixels, [src]: URL.createObjectURL(blob) } }));
}

/** Makes something Penpot takes: big ones smaller, unusual formats into a usual one. */
async function prepare(file: Blob): Promise<{ blob: Blob; w: number; h: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // A vector picture without a size of its own gets a comfortable one.
    const [w, h] = [img.naturalWidth || 800, img.naturalHeight || 600];
    const usual = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type);
    // Shrinking a moving picture would stop it.
    if (usual && (file.type === 'image/gif' || (Math.max(w, h) <= LONGEST && file.size <= KEEP_AS_IS))) return { blob: file, w, h };
    const by = file.type === 'image/svg+xml' ? Math.min(2, LONGEST / Math.max(w, h)) : Math.min(1, LONGEST / Math.max(w, h));
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w * by)), height: Math.max(1, Math.round(h * by)) });
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9));
    if (!blob) throw new Error('empty');
    return { blob, w: canvas.width, h: canvas.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const fitted = (w: number, h: number) => {
  const by = Math.min(1, SHOWN / Math.max(w, h));
  return { bw: Math.max(40, Math.round(w * by)), bh: Math.max(40, Math.round(h * by)) };
};

/** Puts pictures on the board, side by side from the given point, or where new things go. */
export async function addImages(files: Blob[], at?: { x: number; y: number }) {
  const ready = (await Promise.allSettled(files.map(prepare))).flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  if (ready.length < files.length) notify(files.length === 1 ? 'That picture could not be read.' : 'Some pictures could not be read.');
  if (!ready.length) return;
  const spot = at ? { ...at, exact: true } : landing('image');
  let { doc } = get();
  const ids: string[] = [];
  let x = 0;
  for (const [i, { blob, w, h }] of ready.entries()) {
    const src = ops.uid();
    const size = fitted(w, h);
    if (!i) x = spot.x - size.bw / 2;
    const made = ops.addNode(doc, 'image', x, spot.y - size.bh / 2, { src, ...size });
    doc = made.doc;
    ids.push(made.id);
    x += size.bw + 24;
    waiting.add(src);
    reveal(src, blob);
    void keep(src, blob).then(() => send(src, blob, (files[i] as File).name || 'Image'));
  }
  commit(ops.settle(doc, ids));
  select(ids);
  set({ pill: true });
  park();
  if (!spot.exact || ids.length > 1) show(ids);
}

async function send(src: string, blob: Blob, name: string) {
  if (!isEmbedded) return void waiting.delete(src);
  waiting.add(src);
  post({ type: 'upload', src, name: name.replace(/\.\w+$/, '').slice(0, 80), mime: blob.type, bytes: new Uint8Array(await blob.arrayBuffer()) });
}

/** A picture by its address. Many sites do not let a page read their pictures, but Penpot's server can fetch them. */
export async function addImageUrl(url: string, at?: { x: number; y: number }) {
  try {
    const answer = await fetch(url);
    const blob = await answer.blob();
    if (answer.ok && blob.type.startsWith('image/')) return addImages([blob], at);
  } catch { /* not allowed from here */ }
  if (!isEmbedded) return notify('That site does not let its picture be used here. Save it first, then drop it in.');
  const src = ops.uid();
  const spot = at ?? landing('image');
  const made = ops.addNodeAt(get().doc, 'image', spot.x, spot.y, { src });
  commit(made.doc);
  select([made.id]);
  waiting.add(src);
  post({ type: 'uploadUrl', src, url });
}

/** Penpot has it. Not an undo step: undoing something else must not forget where the picture is. */
export function stored(src: string, media: Media) {
  waiting.delete(src);
  let doc: BoardDoc = { ...get().doc, media: { ...get().doc.media, [src]: media } };
  // Fetched by its address, so its size is only known now.
  if (!get().pixels[src]) {
    for (const n of Object.values(doc.nodes)) if (n.src === src && n.kind === 'image') doc = ops.update(doc, n.id, fitted(media.width, media.height));
  }
  commit(doc, true);
  fetchPixels();
}

/** Pictures nobody asked for by name, such as the ones on link cards. If they fail, the card does without. */
const extras = new Set<string>();

/** Fetches a picture for a link card, and shows it straight from its address in the meantime. */
export async function storePicture(src: string, url: string) {
  extras.add(src);
  asked.add(src);
  waiting.add(src);
  set((s) => ({ pixels: { ...s.pixels, [src]: s.pixels[src] && s.pixels[src] !== 'missing' ? s.pixels[src] : url } }));
  try {
    const answer = await fetch(url, { credentials: 'omit' });
    const blob = await answer.blob();
    if (!answer.ok || !blob.type.startsWith('image/')) throw new Error('no picture');
    const small = await prepare(blob);
    reveal(src, small.blob);
    await keep(src, small.blob);
    return void send(src, small.blob, 'Link');
  } catch { /* that site does not allow it, but Penpot's server can still get it */ }
  if (isEmbedded) post({ type: 'uploadUrl', src, url });
  else waiting.delete(src);
}

const tries = new Map<string, number>();
export function refused(src: string) {
  if (extras.has(src)) {
    waiting.delete(src);
    // Saving was held up for it.
    return commit({ ...get().doc }, true);
  }
  const count = (tries.get(src) ?? 0) + 1;
  tries.set(src, count);
  if (count > 3 || !get().pixels[src]) {
    waiting.delete(src);
    set((s) => ({ pixels: { ...s.pixels, [src]: s.pixels[src] ?? 'missing' } }));
    return notify('Penpot could not store a picture. Try dropping it in again.');
  }
  setTimeout(async () => {
    const kept = (await run('readonly', (s) => s.get(src))) as { blob: Blob } | undefined;
    if (kept) void send(src, kept.blob, 'Image');
  }, 3000 * count);
}

/** Gets every picture on the board that is not in memory yet, and sends off any that never reached Penpot. */
export function fetchPixels() {
  const { doc, pixels } = get();
  for (const n of Object.values(doc.nodes)) {
    const { src } = n;
    if (!src || asked.has(src) || pixels[src]) continue;
    asked.add(src);
    void (async () => {
      const kept = (await run('readonly', (s) => s.get(src))) as { blob: Blob } | undefined;
      const media = get().doc.media?.[src];
      if (kept) {
        reveal(src, kept.blob);
        if (!media && !waiting.has(src)) void send(src, kept.blob, 'Image');
      } else if (media) post({ type: 'pixels', src, media });
      else asked.delete(src);
      const video = youtube(n.url);
      if (!kept && !media && !waiting.has(src) && video) return storePicture(src, youtubePicture(video.id));
      if (!kept && !media && !waiting.has(src)) set((s) => ({ pixels: { ...s.pixels, [src]: 'missing' } }));
    })();
  }
}

export function received(src: string, mime: string, bytes: Uint8Array | null) {
  if (!bytes) return set((s) => ({ pixels: { ...s.pixels, [src]: 'missing' } }));
  const blob = new Blob([bytes as BlobPart], { type: mime });
  reveal(src, blob);
  void keep(src, blob);
}

export function chooseImages() {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple: true });
  input.onchange = () => { if (input.files?.length) void addImages([...input.files]); };
  input.click();
}

/** The main colours of a picture, as swatches next to it. */
export async function coloursOf(id: string) {
  const n = get().doc.nodes[id];
  const url = n?.src && get().pixels[n.src];
  if (!url || url === 'missing') return notify('The picture is still loading.');
  const img = new Image();
  img.src = url;
  await img.decode();
  const by = Math.min(1, 96 / Math.max(img.naturalWidth || 96, img.naturalHeight || 96));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round((img.naturalWidth || 96) * by)), height: Math.max(1, Math.round((img.naturalHeight || 96) * by)) });
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const colors = palette(ctx.getImageData(0, 0, canvas.width, canvas.height).data).map((hex) => ({ hex }));
  if (!colors.length) return notify('No colours found in that picture.');
  const { doc } = get();
  const at = ops.clearBelow(doc, id, colors.length);
  const made = ops.addSwatches(doc, colors, at.x, at.y);
  commit(made.doc);
  select(made.section ? [made.section] : made.ids);
  show([id, ...made.ids]);
}
