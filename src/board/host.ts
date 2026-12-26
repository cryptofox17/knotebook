import { drop, fingerprint, migrate, relayout, removeNodes, setLabel, titleFrom, toScene, update } from '../shared/doc';
import type { BoardDoc, Mat, PagePatch, Prefs, RemovedBoard, ToBoard, ToPlugin } from '../shared/model';
import { DEFAULT_FONT, groundOf, type MatColor, matIsDark, matOf, NEW_FONT, USUAL_MAT } from '../shared/style';
import { fitBoard, reveal } from './camera';
import { fetchPixels, received, refused, stored, waiting } from './images';
import { loadFont } from './measure';
import { commit, get, notify, select, set, useBoard, type ThemeChoice } from './store';

/** Opened on its own in a browser tab, the board still works and keeps to local storage. */
const POPPED = 'thoughtboard-window';
const poppedOut = window.name === POPPED && !!window.opener;
const embedded = window.parent !== window || poppedOut;
/** In its own window the board talks to the plugin through the small one it came from. */
const upstream: Window | null = poppedOut ? window.opener : embedded ? window.parent : null;
export const post = (message: ToPlugin) => upstream?.postMessage(message, '*');

let popup: Window | null = null;
let popupSeq = 0;

const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* private window or full: the copy in the Penpot file remains */ }
};

const draftKey = (boardId: string) => `thoughtboard:${boardId}`;
/** The versions of the open board we loaded or sent. A draft goes with one of these, and only then may it replace what is
    in the file. Otherwise somebody else was there in between. */
let known: string[] = [];
const knownKey = (boardId: string) => `thoughtboard-known:${boardId}`;
function writeDraft(boardId: string, json: string | null) {
  write(draftKey(boardId), json);
  write(knownKey(boardId), json && known.join(' '));
}
const SAVE_AFTER = 400;
const SAVE_AT_LEAST_EVERY = 2000;
/** How large the board was when it was last written down, in thousands of characters. Everything is sent each time, so a
    big board waits a little longer between saves. The copy in this browser keeps what was typed in the meantime. */
let heavy = 0;

let seq = 0;
let ack = 0;
let saveTimer = 0;
let draftTimer = 0;
let dirtySince = 0;

function parse(json: string | null): BoardDoc | null {
  try {
    const doc = JSON.parse(json || 'null') as BoardDoc | null;
    return doc && [1, 2, 3].includes(doc.v) && doc.nodes && doc.edges ? doc : null;
  } catch {
    return null;
  }
}

const matNow = (s: ReturnType<typeof get>) => matOf(s.doc, s.prefs, themeOf(s));
/** What goes on the Penpot page, on the background the board has here. */
const sceneOf = (doc: BoardDoc) => toScene(doc, groundOf(matNow({ ...get(), doc })));

function saveNow() {
  clearTimeout(saveTimer);
  const { doc, boardId } = get();
  if (!boardId || !dirtySince) return;
  dirtySince = 0;
  const json = JSON.stringify(doc);
  heavy = json.length / 1000;
  if (embedded && get().save !== 'changed') known = [...known.slice(-30), fingerprint(json)];
  writeDraft(boardId, json);
  if (!embedded) return set({ save: 'saved' });
  // Not over what somebody else did. It stays here until it is clear what should happen with it.
  if (get().save === 'changed') return;
  post({ type: 'save', boardId, doc: json, scene: sceneOf(doc), name: doc.name, seq: ++seq, ack });
}

function changed() {
  const { boardId, doc } = get();
  if (!boardId) return;
  if (get().save === 'saved') set({ save: 'saving' });
  dirtySince ||= Date.now();
  // A local draft first, so closing the window mid-thought loses nothing.
  clearTimeout(draftTimer);
  draftTimer = window.setTimeout(() => writeDraft(boardId, JSON.stringify(doc)), 100 + Math.min(400, heavy / 2));
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(saveNow, Math.max(0, Math.min(SAVE_AFTER + Math.min(1600, heavy * 2), dirtySince + SAVE_AT_LEAST_EVERY + Math.min(6000, heavy * 6) - Date.now())));
}

const LAST = 'thoughtboard-last';
/** The board that was open before this one, since the window was opened. */
let cameFrom: string | null = null;

async function load(boardId: string, stored: string) {
  const saved = parse(stored);
  const draft = parse(read(draftKey(boardId)));
  const from = read(knownKey(boardId));
  const found = draft && (!saved || draft.rev > saved.rev) ? draft : saved;
  // Drafts from before this was kept have nothing to compare.
  const apart = embedded && found === draft && !!saved && !!from && !from.split(' ').includes(fingerprint(stored));
  if (!found) return notify('This board could not be read.');
  saveNow();
  known = apart ? from!.split(' ') : [fingerprint(stored)];
  await loadFont(found.font ?? DEFAULT_FONT);
  const doc = migrate(found);
  ack = 0;
  dirtySince = 0;
  const same = get().boardId === boardId;
  if (embedded) write(LAST, cameFrom = boardId);
  set({ boardId, doc, past: [], future: [], selection: new Set(), edge: null, editing: null, deleted: [], save: apart ? 'changed' : 'saved', ready: true });
  if (!same) fitBoard();
  fetchPixels();
  if (apart) return;
  // Draws anything the page is still missing, for example after a draft was recovered.
  dirtySince = Date.now();
  saveNow();
}

function applyPatches(patches: PagePatch[]) {
  let doc = get().doc;
  for (const p of patches) {
    if (p.id.startsWith('l.')) {
      if (p.text !== undefined) doc = setLabel(doc, p.id.slice(2), p.text.trim());
      continue;
    }
    if (!doc.nodes[p.id]) continue;
    if (p.text !== undefined) doc = update(doc, p.id, { text: titleFrom(doc.nodes[p.id], p.text).trim() });
    if (p.dx !== undefined) doc = moveFromPage(doc, p.id, p.dx, p.dy ?? 0);
    if (p.w !== undefined && !['topic', 'text'].includes(doc.nodes[p.id].kind)) {
      const n = doc.nodes[p.id];
      doc = update(doc, p.id, { bw: p.w, bh: p.h, ...(n.kind === 'section' && { bx: n.x, by: n.y }) });
    }
  }
  commit(doc);
  // Even when nothing changed, the page must hear back so it can tidy the shape.
  dirtySince ||= Date.now();
  saveNow();
}

/** On the page only the one note moved; its branches follow here just as if it was dragged on the board. */
const moveFromPage = (doc: BoardDoc, id: string, dx: number, dy: number) => drop(doc, [id], dx, dy, null);

/** One at a time and in order: opening a board waits for its font, and page edits may follow at once. */
let queue: Promise<unknown> = Promise.resolve();
const receive = (message: ToBoard) => { queue = queue.then(() => handle(message)).catch((e) => console.error(e)); };

function handle(message: ToBoard): unknown {
  if (popup) {
    // The other window is in charge. Keep only what is needed to take over again.
    if (message.type === 'saved' && message.seq === popupSeq) write(draftKey(get().boardId!), null);
    if (message.type === 'loaded') {
      message = { ...message, doc: newest(message.boardId, message.doc) };
      set({ boardId: message.boardId });
    }
    if (message.type === 'removed') message = { ...message, boards: forget(message.boards) };
    if (message.type === 'theme') set({ theme: message.theme });
    if (message.type === 'boards') set({ boards: message.boards });
    return popup.postMessage(message, '*');
  }
  switch (message.type) {
    case 'init':
      if (message.prefs) storePrefs(message.prefs);
      set({ theme: message.theme, boards: message.boards, ready: !message.open });
      break;
    case 'boards':
      set({ boards: message.boards });
      break;
    case 'removed': {
      const boards = forget(message.boards);
      const { boardId, trash } = get();
      const open = boards.find((b) => b.id === boardId)?.id ?? null;
      set({ leaving: new Set(), boards: get().boards.filter((q) => !boards.some((b) => b.id === q.id)), ...(boards.length && { trash: [...trash, { boards, open, kept: message.kept }] }), ...(open && CLOSED) });
      break;
    }
    case 'broughtBack':
      set((s) => ({ leaving: new Set(), trash: s.trash.map((t) => ({ ...t, boards: t.boards.filter((b) => !message.ids.includes(b.id)) })).filter((t) => t.boards.length) }));
      break;
    case 'loaded':
      return load(message.boardId, message.doc);
    case 'saved':
      // Already on the first page: what was typed last belongs in the list.
      if (!get().boardId) { post({ type: 'list' }); break; }
      // A picture on its way is not saved yet either. The next save follows once it is.
      if (message.seq !== seq || dirtySince || waiting.size) break;
      set({ save: 'saved' });
      clearTimeout(draftTimer);
      writeDraft(get().boardId!, null);
      break;
    case 'paused':
      set({ save: message.reason });
      break;
    case 'failed':
      set({ save: 'failed' });
      break;
    case 'patches':
      if (message.boardId !== get().boardId) break;
      ack = message.seq;
      applyPatches(message.patches);
      break;
    case 'deleted':
      if (message.boardId === get().boardId) {
        set((s) => ({ deleted: [...new Set([...s.deleted, ...message.ids])].filter((id) => s.doc.nodes[id]) }));
        if (get().mode === 'compact') break;
      }
      break;
    case 'selected':
      if (message.boardId !== get().boardId) break;
      if (message.nodeId && get().doc.nodes[message.nodeId]) select([message.nodeId]);
      else expand();
      break;
    case 'theme':
      set({ theme: message.theme });
      break;
    case 'uploaded':
      stored(message.src, message.media);
      break;
    case 'uploadFailed':
      refused(message.src);
      break;
    case 'pixels':
      received(message.src, message.mime, message.bytes);
      break;
    case 'notice':
      notify(message.message);
      break;
  }
}

export function start() {
  useBoard.subscribe((s, before) => {
    if (s.doc !== before.doc && s.boardId === before.boardId) {
      changed();
      // Undo or a paste from another board can bring one back.
      if (s.doc.nodes !== before.doc.nodes) fetchPixels();
    }
    // A board without a colour of its own follows your usual one, and so does the page.
    else if (!popup && s.boardId && s.boardId === before.boardId && (s.prefs !== before.prefs || themeOf(s) !== themeOf(before)) && matNow(s) !== matNow(before)) changed();
    document.documentElement.dataset.theme = themeOf(s);
  });
  window.addEventListener('message', (e: MessageEvent<ToBoard>) => {
    if (e.source === upstream && e.data?.type) receive(e.data);
    else if (popup && e.source === popup) fromPopup(e.data as unknown as ToPlugin);
  });
  set({ themeChoice: (read('thoughtboard-theme') as ThemeChoice | null) ?? 'auto', focus: read('thoughtboard-focus') === 'on' });
  try {
    const prefs = JSON.parse(read('thoughtboard-prefs') || '{}') as Prefs;
    set({ prefs });
    // New boards measure their text right away, so the font has to be there.
    if (prefs.font) void loadFont(prefs.font);
  } catch { /* keep the usual ones */ }
  window.addEventListener('focus', () => !popup && post({ type: 'focus', focused: true }));
  window.addEventListener('blur', () => { if (popup) return; saveNow(); post({ type: 'focus', focused: false }); });
  window.addEventListener('pagehide', saveNow);

  if (embedded) {
    window.focus();
    post({ type: 'ready', screenWidth: window.outerWidth || screen.availWidth });
    if (poppedOut) document.title = 'Knotebook';
    // Lets the plugin ask for more if Penpot allows it, for example when the browser is zoomed out.
    else setTimeout(() => post({ type: 'size', width: innerWidth }), 400);
    if (read('thoughtboard-open-on-select') === 'off') setOpenOnSelect(false);
    return;
  }
  const theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  receive({ type: 'init', theme, boards: [], open: null });
  const saved = read(draftKey('local'));
  if (parse(saved)) void load('local', saved!);
}

export function createBoard(made: BoardDoc, mine = true) {
  const { font, hand, align } = get().prefs;
  const doc = mine ? relayout({ ...made, font: font ?? NEW_FONT, hand, align }) : made;
  if (!embedded) {
    return void load('local', JSON.stringify({ ...doc, rev: get().doc.rev + 1 })).then(changed);
  }
  saveNow();
  post({ type: 'create', doc: JSON.stringify(doc), scene: sceneOf(doc), name: doc.name });
}

/** Nothing of the last board may stay on screen when there is none. */
const CLOSED = {
  boardId: null, settings: false, selection: new Set<string>(), edge: null, editing: null, menu: null, find: null, playing: null, theater: false,
  stamp: null, linking: null, dropped: null, deleted: [], gallery: null, help: false, pill: false, tool: 'select' as const, save: 'saved' as const,
};

/** Lets go of what this browser kept for deleted boards, after taking anything Penpot did not have yet. */
function forget(boards: RemovedBoard[]): RemovedBoard[] {
  return boards.map((b) => {
    const doc = newest(b.id, b.doc);
    if (b.id === get().boardId) {
      clearTimeout(saveTimer);
      clearTimeout(draftTimer);
      dirtySince = 0;
      if (popup) set({ boardId: null });
    }
    write(draftKey(b.id), null);
    return { ...b, doc };
  });
}

export function removeBoards(ids: string[]) {
  if (!ids.length || get().leaving.size) return;
  saveNow();
  set({ leaving: new Set(ids) });
  post({ type: 'removeBoards', ids });
}

export function renameBoard(boardId: string, name: string) {
  const { boards, doc } = get();
  set({ boards: boards.map((b) => (b.id === boardId ? { ...b, name } : b)) });
  if (boardId === get().boardId) commit({ ...doc, name });
  else post({ type: 'rename', boardId, name });
}

/** The last batch that was deleted. */
export function putBack() {
  const { trash, leaving } = get();
  const last = trash.at(-1);
  if (!last || leaving.size) return;
  saveNow();
  set({ leaving: new Set(last.boards.map((b) => b.id)) });
  const boards = last.boards.flatMap((b) => {
    const doc = parse(b.doc);
    return doc ? [{ ...b, scene: sceneOf(migrate(doc)) }] : [];
  });
  post({ type: 'putBack', boards, open: get().boardId ? null : last.open });
}

/** The first page, with every board. The one you came from stays at hand. */
export function goHome() {
  if (!embedded || !get().boardId) return;
  saveNow();
  set(CLOSED);
  post({ type: 'list' });
}
/** Which board was open last, also the time before. */
export const lastBoard = () => read(LAST);
export const wasOpen = () => !!cameFrom;
/** From the first page to where you were. */
export function goBack() {
  const id = cameFrom;
  if (id && get().boards.some((b) => b.id === id)) openBoard(id);
}

export function openBoard(boardId: string) {
  saveNow();
  post({ type: 'open', boardId });
}

export function shrink() {
  if (poppedOut) return window.close();
  saveNow();
  set({ mode: 'compact', editing: null });
  post({ type: 'window', mode: 'compact' });
  post({ type: 'focus', focused: false });
}

export function expand() {
  if (get().mode === 'full') return;
  set({ mode: 'full' });
  post({ type: 'window', mode: 'full' });
  post({ type: 'focus', focused: true });
  window.focus();
  requestAnimationFrame(() => setTimeout(() => {
    const [id] = get().selection;
    if (id) reveal(id);
    else fitBoard();
  }, 60));
}

export function answerDeleted(remove: boolean) {
  const ids = get().deleted;
  set({ deleted: [] });
  if (remove) return commit(removeNodes(get().doc, ids));
  post({ type: 'restore', ids });
  dirtySince ||= Date.now();
  saveNow();
}

export const detachCopy = () => { saveNow(); post({ type: 'detachCopy' }); };
export const goToBoard = () => post({ type: 'goToBoard' });
export const opensOnSelect = () => read('thoughtboard-open-on-select') !== 'off';
export function setOpenOnSelect(on: boolean) {
  write('thoughtboard-open-on-select', on ? null : 'off');
  post({ type: 'openOnSelect', on });
}

/** The drawing was deleted on the page: make a new one from the board, which still has everything. */
export function redraw() {
  const { doc } = get();
  set({ boardId: null });
  createBoard(doc, false);
}
/** Someone else changed the board as well. Theirs stays in the file either way; the question is where yours goes. */
function letGo() {
  clearTimeout(saveTimer);
  clearTimeout(draftTimer);
  dirtySince = 0;
  writeDraft(get().boardId!, null);
}
export function takeTheirs() {
  const { boardId } = get();
  if (!boardId) return;
  letGo();
  post({ type: 'open', boardId });
}
export function keepMineAside() {
  const { boardId, doc } = get();
  if (!boardId) return;
  letGo();
  set({ boardId: null });
  createBoard({ ...doc, name: `${doc.name} (my copy)` }, false);
}
/** Changes what new boards start with. Both windows keep a copy, because a browser may keep their storage apart. */
export function setPrefs(change: Prefs) {
  const prefs = { ...get().prefs, ...change };
  storePrefs(prefs);
  if (prefs.font) void loadFont(prefs.font);
  if (poppedOut) post({ type: 'prefs', prefs });
}
/** The background new boards start with, for light or dark mode, whichever is on now. */
export const usualMat = (mat: Mat): Prefs => (themeOf(get()) === 'dark' ? { matDark: mat } : { matLight: mat });
/** Light or dark, for everything at once: the panels, and what a board lies on. An open board only changes when its
    colour is from the other set. */
export function lightOrDark(to: 'light' | 'dark') {
  const { theme, prefs, boardId, doc } = get();
  chooseTheme(to === theme ? 'auto' : to);
  const fits = (m: MatColor | null) => (m ? matIsDark(m) === (to === 'dark') : to === 'dark');
  // Someone may have put a pale colour in dark mode. Asking for dark means dark.
  let usual = matOf({}, prefs, to);
  if (!fits(usual)) setPrefs({ [to === 'dark' ? 'matDark' : 'matLight']: (usual = USUAL_MAT[to]) });
  if (boardId && !fits(matOf(doc, get().prefs, to))) commit({ ...doc, mat: usual ?? 'night' });
}
function storePrefs(prefs: Prefs) {
  write('thoughtboard-prefs', JSON.stringify(prefs));
  set({ prefs });
}

/** Focus: only the board, no buttons. */
export function setFocusMode(on: boolean) {
  write('thoughtboard-focus', on ? 'on' : null);
  set({ focus: on, pill: false, help: false, ...(!on && { notice: null }) });
  if (on) notify('Buttons hidden. Press F, or the corner button, to bring them back.');
}

/** They hang from their button, so the buttons have to be there. */
export function openSettings() {
  if (get().focus) setFocusMode(false);
  set({ settings: true, find: null, help: false, pill: false });
}

export const isEmbedded = embedded;
export const isPopped = poppedOut;

/** The colour behind everything, for the moment before the next start is ready. */
export const remember = (canvas: string) => write('thoughtboard-ground', canvas);
export const themeOf = (s: { theme: 'light' | 'dark'; themeChoice: ThemeChoice }) => (s.themeChoice === 'auto' ? s.theme : s.themeChoice);
export function chooseTheme(themeChoice: ThemeChoice) {
  write('thoughtboard-theme', themeChoice === 'auto' ? null : themeChoice);
  set({ themeChoice });
}

// ---- its own window ------------------------------------------------------

function newest(boardId: string, stored: string): string {
  const draft = read(draftKey(boardId));
  return (parse(draft)?.rev ?? -1) > (parse(stored)?.rev ?? -1) ? draft! : stored;
}

/** Penpot limits plugin windows to 90% of the screen. A browser window has no such limit. */
export function popOut() {
  saveNow();
  const opened = window.open(location.href, POPPED, `popup,width=${screen.availWidth},height=${screen.availHeight},left=0,top=0`);
  if (!opened) return notify('The browser blocked the new window. Allow pop-ups for Penpot and try again.');
  popup = opened;
  set({ mode: 'popped', editing: null, selection: new Set() });
  post({ type: 'window', mode: 'compact' });
  const timer = window.setInterval(() => {
    if (!opened.closed) return;
    clearInterval(timer);
    // Its last save may still be on the way.
    setTimeout(() => {
      popup = null;
      set({ mode: 'full' });
      post({ type: 'window', mode: 'full' });
      if (get().boardId) post({ type: 'open', boardId: get().boardId! });
    }, 150);
  }, 300);
}
export const focusPopup = () => popup?.focus();
export const closePopup = () => popup?.close();

function fromPopup(message: ToPlugin) {
  if (message.type === 'window' || message.type === 'size') return;
  if (message.type === 'prefs') return storePrefs(message.prefs);
  if (message.type === 'ready') {
    const s = get();
    popup?.postMessage({ type: 'init', theme: s.theme, boards: s.boards, open: s.boardId, prefs: s.prefs } satisfies ToBoard, '*');
    return s.boardId ? post({ type: 'open', boardId: s.boardId }) : undefined;
  }
  if (message.type === 'save') {
    popupSeq = message.seq;
    set({ boardId: message.boardId });
    write(draftKey(message.boardId), message.doc);
  }
  if (message.type === 'open') set({ boardId: message.boardId });
  post(message);
}
