import type { Board, ImageData, Page, Shape } from '@penpot/plugin-types';
import type { BoardDoc, BoardInfo, Media, RemovedBoard, ToBoard, ToPlugin } from '../shared/model';
import { isWidget, type Mini } from '../shared/model';
import { isHidden, lookOf } from '../shared/doc';
import { tokenNames } from '../shared/color';
import { recall, store } from './data';
import { isBoard, isKnotebook, keepForeign, Mirror, moveOldBoard } from './mirror';

const NAME = 'Knotebook';
/** The smallest window Penpot allows. */
const COMPACT = { width: 200, height: 200 };
const POLL_MS = 500;

// Without it `appendChild` puts children at the bottom.
penpot.flags.naturalChildOrdering = true;
// Failed writes must be noticed, not just logged.
penpot.flags.throwValidationErrors = true;

// Penpot places large new windows partly off screen, so it opens small and grows once loaded.
penpot.ui.open(NAME, '', COMPACT);

let mirror: Mirror | null = null;
let mirrorPage = '';
let mode: 'full' | 'compact' = 'full';
let boardFocused = false;
let openOnSelect = true;
let screenWidth = 1440;
let asked = 0;
let last: Extract<ToPlugin, { type: 'save' }> | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;

const send = (message: ToBoard) => penpot.ui.sendMessage(message);
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

function boardsOn(page: Page): Board[] {
  try {
    return page.findShapes({ type: 'board' }).filter(isKnotebook);
  } catch {
    return [];
  }
}

const allBoards = () => (penpot.currentFile?.pages ?? []).flatMap((page) => boardsOn(page).map((board) => ({ board, page })));

/** Enough of a board to recognise it by. */
function glimpse(doc: BoardDoc): Mini {
  const all = Object.values(doc.nodes);
  const seen = [...all.filter((n) => n.kind === 'section'), ...all.filter((n) => n.kind !== 'section')].slice(0, 90);
  return {
    mat: doc.mat,
    paper: doc.paper,
    parts: seen.flatMap((n): Mini['parts'] => {
      if (isHidden(doc, n.id) || n.kind === 'sketch' || n.kind === 'sticker' || isWidget(n.kind)) return [];
      const l = lookOf(doc, n.id);
      return [[n.x, n.y, n.w, n.h, l.fill ?? '#9AA0A8', l.shape === 'ellipse' ? 1 : l.shape === 'diamond' ? 2 : l.section ? 3 : 0]];
    }),
  };
}

/** What was made of a board the last time, as long as nothing on it changed. */
const described = new Map<string, { doc: string; made: ReturnType<typeof describe> }>();
function describe(doc: string): Pick<BoardInfo, 'count' | 'words' | 'mini'> {
  try {
    const read = JSON.parse(doc) as BoardDoc;
    const nodes = Object.values(read.nodes);
    const words = nodes.map((n) => (n.text ?? '').trim().split('\n')[0].slice(0, 60)).filter(Boolean);
    return { count: nodes.length, words: words.slice(0, 4), mini: glimpse(read) };
  } catch {
    return { count: 0, words: [] };
  }
}

const listBoards = (): BoardInfo[] =>
  allBoards().map(({ board, page }) => {
    const doc = recall(board, 'doc');
    const known = described.get(board.id);
    const made = known?.doc === doc ? known.made : describe(doc);
    described.set(board.id, { doc, made });
    return { id: board.id, name: board.name, pageId: page.id, pageName: page.name, ...made };
  });

/** The Knotebook board a shape belongs to, and the note inside it. */
function locate(shape: Shape | undefined): { board: Board; nodeId: string | null } | null {
  let nodeId: string | null = null;
  for (let s: Shape | null | undefined = shape; s; s = s.parent) {
    if (isKnotebook(s)) return { board: s, nodeId };
    // The innermost note, not the section around it.
    nodeId ??= recall(s, 'id') || null;
  }
  return null;
}

function attach(board: Board) {
  mirror?.stop();
  mirrorPage = penpot.currentPage!.id;
  last = null;
  drawn = null;
  const id = board.id;
  mirror = new Mirror(
    board,
    (seq, patches) => send({ type: 'patches', seq, boardId: id, patches }),
    (ids) => send({ type: 'deleted', boardId: id, ids }),
    fail,
  );
}

/** Pictures added since the plugin was opened. The others are found on the page. */
const pictures = new Map<string, ImageData>();

async function upload(src: string, make: () => Promise<ImageData>) {
  try {
    const image = await make();
    const media = { id: image.id, name: image.name ?? 'Image', width: image.width, height: image.height, mtype: image.mtype ?? 'image/png' };
    pictures.set(media.id, image);
    send({ type: 'uploaded', src, media });
  } catch (error) {
    console.error(`[${NAME}]`, error);
    send({ type: 'uploadFailed', src, message: messageOf(error) });
  }
}

async function pixels(src: string, media: Media) {
  try {
    const image = pictures.get(media.id) ?? mirror?.pictureOf(media.id);
    send({ type: 'pixels', src, mime: media.mtype, bytes: image ? await image.data() : null });
  } catch (error) {
    console.error(`[${NAME}]`, error);
    send({ type: 'pixels', src, mime: media.mtype, bytes: null });
  }
}

/** Colours as design tokens, in a set of their own that is switched on. Ones sent before are updated. */
function toTokens(group: string, colors: { name: string; hex: string }[]) {
  const catalog = penpot.library.local.tokens;
  if (catalog.isEditableTokens === false) {
    return send({ type: 'notice', message: 'The tokens of this file come from another library, so they can only be changed there.' });
  }
  // A slash would make a group of sets.
  const name = group.replace(/\s*\/\s*/g, '-').trim().slice(0, 60) || NAME;
  const old = catalog.sets.find((s) => s.name === name);
  const set = old ?? catalog.addSet({ name, active: true });
  const there = old ? old.tokens : [];
  let done = 0;
  for (const t of tokenNames(colors, there.map((q) => ({ name: q.name, value: String(q.value) })))) {
    try {
      const known = there.find((q) => q.name === t.name);
      if (known?.type === 'color') known.value = t.hex.toLowerCase();
      else set.addToken({ type: 'color', name: t.name, value: t.hex.toLowerCase() });
      done++;
    } catch (error) {
      console.error(`[${NAME}]`, error);
    }
  }
  const missed = colors.length - done;
  if (!done) throw new Error('no token was accepted');
  send({ type: 'notice', message: `${done === 1 ? 'The colour is' : `${done} colours are`} in Penpot’s tokens, in the set “${name}”.${missed ? ` ${missed} could not be added.` : ''}` });
}

/** Colours in Penpot's own library, updated in place when they were sent before. */
function toLibrary(group: string, colors: { name: string; hex: string }[]) {
  const clean = (t: string) => t.replace(/\s*\/\s*/g, '-').trim().slice(0, 60);
  const path = clean(group) || NAME;
  const { local } = penpot.library;
  const known = local.colors.filter((c) => c.path === path);
  for (const { name, hex } of colors) {
    const label = clean(name) || hex;
    const old = known.find((c) => c.name === label);
    const color = old ?? local.createColor();
    if (!old) {
      color.path = path;
      color.name = label;
    }
    color.color = hex.toLowerCase();
    color.opacity = 1;
  }
  send({ type: 'notice', message: `${colors.length === 1 ? 'The colour is' : `${colors.length} colours are`} in Penpot’s library, under “${path}”.` });
}

/** Every board on the open page, so none is left behind in the old storage. */
function moveOldBoards() {
  if (penpot.currentPage) boardsOn(penpot.currentPage).forEach((b) => moveOldBoard(b, (e) => console.error(`[${NAME}]`, e)));
}

let drawn: Extract<ToPlugin, { type: 'save' }> | null = null;
let checking = false;
const CHECK_AFTER = 800;

/**
 * "Saved" is only said once Penpot's server has it. Asking makes Penpot save right away, so it is done at most
 * about once a second, however fast things change.
 */
function confirm() {
  if (checking || !drawn) return;
  checking = true;
  setTimeout(async () => {
    const message = drawn;
    // Another board was opened in the meantime.
    if (!message) {
      checking = false;
      return;
    }
    try {
      // Older versions of Penpot cannot tell.
      if (typeof penpot.waitForSave === 'function') await penpot.waitForSave();
      if (drawn === message) drawn = null;
      send({ type: 'saved', seq: message.seq });
    } catch (error) {
      if (mirror?.board.id === message.boardId) await undelivered(error, message);
      else drawn = null;
    } finally {
      checking = false;
      confirm();
    }
  }, CHECK_AFTER);
}

async function undelivered(error: unknown, message: Extract<ToPlugin, { type: 'save' }>) {
  console.error(`[${NAME}]`, error);
  send({ type: 'failed', message: messageOf(error) });
  await new Promise((resolve) => setTimeout(resolve, 4000));
  if ((error as { code?: string }).code !== 'rolled-back' || drawn !== message) return;
  // Penpot took the changes back, so look at the page afresh and draw them again.
  drawn = null;
  const board = penpot.currentPage?.id === mirrorPage ? penpot.currentPage.getShapeById(message.boardId) : null;
  if (isBoard(board)) attach(board);
  save(message);
}

function fail(error: unknown) {
  console.error(`[${NAME}]`, error);
  send({ type: 'failed', message: messageOf(error) });
  // The workspace may be read-only for a moment. Nothing is lost: the board keeps its own copy.
  if (retry) clearTimeout(retry);
  retry = setTimeout(() => last && save(last), 5000);
}

/** Only the open page can be changed. */
async function goTo(pageId: string) {
  if (penpot.currentPage?.id !== pageId) await penpot.openPage(pageId);
}

/** Deletes boards, on whichever page they are, and comes back to the page that was open. */
async function removeBoards(ids: string[]) {
  const home = penpot.currentPage?.id;
  const wanted = allBoards().filter(({ board }) => ids.includes(board.id)).map(({ board, page }) => ({ id: board.id, pageId: page.id }));
  // The open page first, so the others need as few page changes as possible.
  wanted.sort((a, b) => Number(b.pageId === home) - Number(a.pageId === home));
  const removed: RemovedBoard[] = [];
  let kept = 0;
  try {
    for (const { id, pageId } of wanted) {
      await goTo(pageId);
      const board = penpot.currentPage?.getShapeById(id);
      if (!isBoard(board)) continue;
      const copy = { id, pageId, name: board.name, x: board.x, y: board.y, doc: recall(board, 'doc') };
      const block = penpot.history.undoBlockBegin();
      try {
        kept += keepForeign(board);
        board.remove();
      } finally {
        penpot.history.undoBlockFinish(block);
      }
      if (penpot.currentPage?.getShapeById(id)) throw new Error('Penpot kept the board');
      removed.push(copy);
      if (mirror?.board.id !== id) continue;
      mirror.stop();
      mirror = last = drawn = null;
    }
  } catch (error) {
    console.error(`[${NAME}]`, error);
    send({ type: 'notice', message: `Penpot did not allow deleting ${removed.length ? 'all of them' : 'that'}. Is the file read-only?` });
  }
  // First of all, so the board window has the copies whatever happens next.
  send({ type: 'removed', boards: removed, kept });
  if (home) await goTo(home);
  send({ type: 'boards', boards: listBoards() });
}

/** The name of a board that is not open. The open one changes its own. */
async function rename(boardId: string, name: string) {
  const home = penpot.currentPage?.id;
  const found = allBoards().find((b) => b.board.id === boardId);
  if (!found) return;
  await goTo(found.page.id);
  const board = penpot.currentPage?.getShapeById(boardId);
  if (isBoard(board)) {
    const doc = JSON.parse(recall(board, 'doc')) as BoardDoc;
    store(board, 'doc', JSON.stringify({ ...doc, name, rev: doc.rev + 1 }));
    board.name = name;
  }
  if (home) await goTo(home);
  send({ type: 'boards', boards: listBoards() });
}

/** Makes deleted boards again where they were. They get a new id; everything on them is the same. */
async function putBack({ boards, open: reopen }: Extract<ToPlugin, { type: 'putBack' }>) {
  const home = penpot.currentPage?.id;
  const ids: string[] = [];
  let next: string | null = null;
  try {
    for (const b of boards) {
      if (penpot.currentFile?.pages.some((p) => p.id === b.pageId)) await goTo(b.pageId);
      const board = Mirror.create(b.name, b.scene.ground);
      board.x = b.x;
      board.y = b.y;
      store(board, 'doc', b.doc);
      ids.push(b.id);
      if (b.id === reopen) next = board.id;
      // Should drawing stop halfway, opening the board finishes it.
      await new Promise<void>((resolve, reject) => {
        setTimeout(resolve, 15000);
        new Mirror(board, () => {}, () => {}, reject).push(b.doc, b.scene, b.name, 0, resolve);
      });
    }
  } catch (error) {
    console.error(`[${NAME}]`, error);
    send({ type: 'notice', message: 'Penpot did not allow putting everything back. Try again in a moment.' });
  }
  send({ type: 'broughtBack', ids });
  if (home) await goTo(home);
  send({ type: 'boards', boards: listBoards() });
  if (next) await open(next);
}

/** Work that may visit other pages. Nothing else may open a page or make a board until it is done. */
let busy: Promise<void> | null = null;
function alone(job: () => Promise<void>) {
  const mine: Promise<void> = job().finally(() => { if (busy === mine) busy = null; });
  return (busy = mine);
}

async function open(boardId: string) {
  const found = allBoards().find((b) => b.board.id === boardId);
  if (!found) return send({ type: 'notice', message: 'That board is no longer in this file.' });
  await goTo(found.page.id);
  const board = penpot.currentPage?.getShapeById(boardId);
  if (!isBoard(board)) return send({ type: 'notice', message: 'That board could not be opened.' });
  attach(board);
  send({ type: 'loaded', boardId, doc: recall(board, 'doc') });
  mirror!.pull();
}

function save(message: Extract<ToPlugin, { type: 'save' }>) {
  if (!mirror || mirror.board.id !== message.boardId) return;
  last = message;
  if (penpot.currentPage?.id !== mirrorPage) return send({ type: 'paused', reason: 'other-page' });
  if (!mirror.alive) return send({ type: 'paused', reason: 'gone' });
  // Saving would throw away what the other one did. The board asks what to do.
  if (mirror.foreign) return send({ type: 'paused', reason: 'changed' });
  try {
    mirror.push(message.doc, message.scene, message.name, message.ack, () => {
      if (last === message) last = null;
      drawn = message;
      confirm();
    });
  } catch (error) {
    fail(error);
  }
}

function resize() {
  if (mode === 'compact') return penpot.ui.resize(COMPACT.width, COMPACT.height);
  // Penpot caps windows at 90% of the screen; asking for more height than fits means "all of it".
  asked = Math.round(screenWidth * 0.95);
  penpot.ui.resize(asked, 4000);
}

penpot.ui.onMessage<ToPlugin>(async (message) => {
  try {
    if (['create', 'open', 'removeBoards', 'putBack', 'rename'].includes(message.type)) while (busy) await busy;
    switch (message.type) {
      case 'ready': {
        screenWidth = message.screenWidth || screenWidth;
        // The first page, unless a board is selected in Penpot: then that one is meant.
        const start = locate(penpot.selection[0])?.board ?? null;
        resize();
        moveOldBoards();
        send({ type: 'init', theme: penpot.theme, boards: listBoards(), open: start?.id ?? null });
        if (start) await open(start.id);
        break;
      }
      case 'create': {
        const board = Mirror.create(message.name, message.scene.ground);
        store(board, 'doc', message.doc);
        attach(board);
        send({ type: 'loaded', boardId: board.id, doc: message.doc });
        send({ type: 'boards', boards: listBoards() });
        break;
      }
      case 'open':
        await open(message.boardId);
        break;
      case 'list':
        send({ type: 'boards', boards: listBoards() });
        break;
      case 'removeBoards':
        await alone(() => removeBoards(message.ids));
        break;
      case 'rename':
        await alone(() => rename(message.boardId, message.name));
        break;
      case 'putBack':
        await alone(() => putBack(message));
        break;
      case 'save':
        save(message);
        break;
      case 'window':
        mode = message.mode;
        resize();
        if (mode === 'compact' && mirror?.alive) penpot.viewport.zoomIntoView([mirror.board]);
        break;
      case 'size':
        // Got everything it asked for, so there may be room for more.
        if (mode === 'full' && message.width > asked - 60) {
          screenWidth = 10000;
          resize();
        }
        break;
      case 'focus':
        boardFocused = message.focused;
        break;
      case 'restore':
        mirror?.restore(message.ids);
        break;
      case 'openOnSelect':
        openOnSelect = message.on;
        break;
      case 'detachCopy':
        if (mirror?.alive) {
          mirror.detachCopy();
          send({ type: 'notice', message: 'Made a plain copy next to the board. It will not change with it.' });
        }
        break;
      case 'upload':
        await upload(message.src, () => penpot.uploadMediaData(message.name, message.bytes, message.mime));
        break;
      case 'uploadUrl':
        await upload(message.src, () => penpot.uploadMediaUrl('Image', message.url));
        break;
      case 'pixels':
        await pixels(message.src, message.media);
        break;
      case 'library':
        try {
          (message.to === 'tokens' ? toTokens : toLibrary)(message.group, message.colors);
        } catch (error) {
          console.error(`[${NAME}]`, error);
          send({ type: 'notice', message: 'Penpot did not allow that. Close Knotebook, open it again and accept the new permission.' });
        }
        break;
      case 'goToBoard':
        if (!mirror) break;
        if (penpot.currentPage?.id !== mirrorPage) await penpot.openPage(mirrorPage);
        if (last) save(last);
        break;
    }
  } catch (error) {
    fail(error);
  }
});

// While you work on the page itself, watch for edits to the drawing.
let ticks = 0;
let told: Mirror | null = null;
setInterval(() => {
  // Better to hear it before you start than when you save.
  if (++ticks % 4 === 0 && mirror && mirror !== told && penpot.currentPage?.id === mirrorPage && mirror.alive && mirror.foreign) {
    told = mirror;
    send({ type: 'paused', reason: 'changed' });
  }
  if (boardFocused || !mirror || penpot.currentPage?.id !== mirrorPage) return;
  try {
    mirror.sweep();
  } catch (error) {
    console.error(`[${NAME}]`, error);
  }
}, POLL_MS);

penpot.on('selectionchange', () => {
  if (boardFocused || mode === 'full' || penpot.selection.length !== 1) return;
  const found = locate(penpot.selection[0]);
  if (!found) return;
  const whole = found.board.id === penpot.selection[0].id;
  if (found.board.id !== mirror?.board.id) {
    if (whole && openOnSelect) void open(found.board.id).then(() => send({ type: 'selected', boardId: found.board.id, nodeId: null }));
    return;
  }
  if (whole && !openOnSelect) return;
  send({ type: 'selected', boardId: found.board.id, nodeId: found.nodeId });
});

penpot.on('pagechange', () => {
  mirror?.stop();
  moveOldBoards();
  if (penpot.currentPage?.id === mirrorPage && last) save(last);
  send({ type: 'boards', boards: listBoards() });
});

penpot.on('themechange', (theme) => send({ type: 'theme', theme }));
