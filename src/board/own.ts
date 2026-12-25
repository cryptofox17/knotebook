import { create } from 'zustand';
import * as ops from '../shared/doc';
import type { BoardDoc } from '../shared/model';
import { fileName, freshDoc, fromFile, toFile } from '../shared/share';
import { DEFAULT_FONT } from '../shared/style';
import * as act from './actions';
import * as host from './host';
import { keep, pictureOf } from './images';
import { loadFont } from './measure';
import { turnTo } from './Notebook';
import { get, notify, set } from './store';

/**
 * Templates of your own: saved from a board, or opened from a file someone sent. They are kept in this browser, so
 * they are there in every Penpot file. The file is what travels, and what lasts.
 */
export interface Own { id: string; name: string; at: number; doc: BoardDoc; pictures: Record<string, Blob> }

/** Newest first. `naming` is the one whose name is being typed, `gone` can still be put back. */
export const useOwn = create<{ list: Own[]; naming: string | null; gone: Own | null }>(() => ({ list: [], naming: null, gone: null }));

const shelf = new Promise<IDBDatabase | null>((resolve) => {
  try {
    const open = indexedDB.open('thoughtboard-templates', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('templates', { keyPath: 'id' });
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => resolve(null);
  } catch {
    resolve(null);
  }
});
async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  const db = await shelf;
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const job = db.transaction('templates', mode);
      const q = work(job.objectStore('templates'));
      job.oncomplete = () => resolve(q.result);
      job.onerror = job.onabort = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}
export async function loadOwn() {
  const found = ((await run('readonly', (s) => s.getAll())) ?? []) as Own[];
  useOwn.setState((s) => ({ list: [...s.list, ...found.filter((t) => !s.list.some((q) => q.id === t.id))].sort((a, b) => b.at - a.at) }));
}
async function store(t: Own) {
  useOwn.setState((s) => ({ list: [t, ...s.list.filter((q) => q.id !== t.id)].sort((a, b) => b.at - a.at), gone: s.gone?.id === t.id ? null : s.gone }));
  const done = await run('readwrite', (s) => s.put(t));
  if (done === undefined) notify('This browser does not let it be kept. Export it, or it is gone when you close the window.');
}

const LAST_PAGE = 99;
/** A whole board, or only some things on it. The notebook opens on the page with your own ones, to give it a name. */
export async function saveTemplate(ids?: Iterable<string>) {
  act.finish();
  const { doc } = get();
  const chosen = [...(ids ?? [])].filter((id) => doc.nodes[id]);
  if (!Object.keys(doc.nodes).length) return notify('There is nothing on this board yet.');
  const part = chosen.length ? ops.paste({ ...doc, nodes: {}, edges: {}, media: undefined }, ops.clip(doc, chosen), 0, 0, null).doc : doc;
  const srcs = [...new Set(Object.values(part.nodes).flatMap((n) => (n.src ? [n.src] : [])))];
  const found = new Map((await Promise.all(srcs.map(async (src) => [src, await pictureOf(src)] as const))).filter((p): p is [string, Blob] => !!p[1]));
  const made = freshDoc(part, new Set(found.keys()));
  if (!made) return notify('There is nothing here to make a template of.');
  const missing = srcs.length - found.size;
  if (missing) notify(missing === 1 ? 'One picture is still loading and was left out.' : `${missing} pictures are still loading and were left out.`);
  const first = (chosen.length === 1 && doc.nodes[chosen[0]].kind === 'section' && doc.nodes[chosen[0]].text) || (doc.name !== 'Board' && doc.name) || Object.values(part.nodes).find((n) => n.text.trim())?.text || 'My template';
  const id = ops.uid();
  const name = first.trim().split('\n')[0].slice(0, 80);
  await store({ id, name, at: Date.now(), doc: { ...made.doc, name }, pictures: Object.fromEntries([...made.src].flatMap(([old, now]) => (found.has(old) ? [[now, found.get(old)!]] : []))) });
  useOwn.setState({ naming: id });
  set({ gallery: { at: null, own: true }, menu: null, pill: false });
}

export function renameOwn(t: Own, name: string) {
  useOwn.setState({ naming: null });
  if (name.trim() && name.trim() !== t.name) void store({ ...t, name: name.trim().slice(0, 80), doc: { ...t.doc, name: name.trim().slice(0, 80) } });
}
export function removeOwn(t: Own) {
  useOwn.setState((s) => ({ list: s.list.filter((q) => q.id !== t.id), gone: t }));
  void run('readwrite', (s) => s.delete(t.id));
}
export const putBackOwn = () => { const { gone } = useOwn.getState(); if (gone) void store(gone); };

/** A copy of its own to work on, with its pictures ready to go into this Penpot file. */
async function copyOf(t: Own) {
  await loadFont(t.doc.font ?? DEFAULT_FONT);
  const made = freshDoc(t.doc, new Set(Object.keys(t.pictures)));
  if (!made) return null;
  for (const [old, now] of made.src) if (t.pictures[old]) await keep(now, t.pictures[old]);
  return made.doc;
}
/** As a new board, or on the open one at a point. */
export async function useTemplate(t: Own, at: { x: number; y: number } | null) {
  const doc = await copyOf(t);
  set({ gallery: null });
  if (!doc) return notify('This template could not be read.');
  if (at) act.insert({ doc }, at.x, at.y);
  else host.createBoard(doc, false);
}

// ---- files ---------------------------------------------------------------

const dataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result as string);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

export async function exportOwn(t: Own) {
  const pictures = Object.fromEntries(await Promise.all(Object.entries(t.pictures).map(async ([src, blob]) => [src, await dataUrl(blob)] as const)));
  const url = URL.createObjectURL(new Blob([toFile({ id: t.id, name: t.name, doc: t.doc, pictures })], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href: url, download: fileName(t.name) }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const BIGGEST = 150_000_000;
/** Opens files. With a point they also go straight onto the open board there. */
export async function importFiles(files: File[], at: { x: number; y: number } | null = null) {
  let failed = 0;
  let last: Own | null = null;
  for (const file of files) {
    const read = file.size < BIGGEST ? fromFile(await file.text().catch(() => '')) : null;
    if (!read) { failed++; continue; }
    const pictures: Record<string, Blob> = {};
    // Taken apart here: a page may not be allowed to fetch a `data:` address.
    for (const [src, data] of Object.entries(read.pictures)) {
      try { pictures[src] = new Blob([Uint8Array.from(atob(data.slice(data.indexOf(',') + 1)), (c) => c.charCodeAt(0))], { type: data.slice(5, data.indexOf(';')) }); } catch { /* that picture is broken */ }
    }
    // The same template sent again takes the place of the older one.
    last = { id: read.id, name: read.name, at: Date.now(), doc: read.doc, pictures };
    await store(last);
  }
  if (failed) notify(failed === 1 ? 'That file is not a template.' : `${failed} files are not templates.`);
  if (!last) return;
  if (at) return void useTemplate(last, at);
  // Where they are now, so it is clear what to click.
  if (get().boardId && !get().gallery) set({ gallery: { at: null, own: true } });
  else turnTo(LAST_PAGE);
}
export function chooseTemplates() {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json', multiple: true });
  input.onchange = () => { if (input.files?.length) void importFiles([...input.files]); };
  input.click();
}
