import { create } from 'zustand';
import { emptyDoc, isHidden } from '../shared/doc';
import type { StickerName } from '../shared/stickers';
import type { BoardDoc, BoardInfo, ColorKey, Kind, Prefs, RemovedBoard } from '../shared/model';

export type Tool = 'select' | Kind;
export interface Camera { x: number; y: number; z: number }
export type SaveState = 'saved' | 'saving' | 'other-page' | 'gone' | 'changed' | 'failed';
/** The right-click menu. `x`,`y` is on screen, `at` is the same point on the board. */
export interface Menu { x: number; y: number; at: { x: number; y: number }; on: 'board' | 'nodes' | 'edge' }
export type ThemeChoice = 'auto' | 'light' | 'dark';
/** `shapes` turns rough boxes, circles and arrows into real ones. */
export interface Pen { color: ColorKey | 'ink'; width: number; erase: boolean; shapes: boolean }
/** Dropping one per click, until Escape. */
export interface Stamp { kind: Kind; color?: ColorKey; sticker?: StickerName }
export interface Editing { id: string; edge?: boolean; seed?: string; fresh?: boolean; /** Goes away again if nothing is typed. */ passing?: boolean; /** What is typed becomes the placeholder. */ prompt?: boolean }

interface State {
  ready: boolean;
  /** Penpot's own theme, used unless the person chose one. */
  theme: 'light' | 'dark';
  themeChoice: ThemeChoice;
  mode: 'full' | 'compact' | 'popped';
  boards: BoardInfo[];
  boardId: string | null;
  /** The settings of this board and of the plugin are open. */
  settings: boolean;
  /** Boards on their way out. */
  leaving: ReadonlySet<string>;
  /** Boards deleted since the window was opened, the last batch at the end. */
  trash: { boards: RemovedBoard[]; open: string | null; kept: number }[];
  doc: BoardDoc;
  selection: ReadonlySet<string>;
  edge: string | null;
  editing: Editing | null;
  tool: Tool;
  camera: Camera;
  dragging: boolean;
  /** Options next to the selection. Shown for the mouse, out of the way while using the keyboard. */
  pill: boolean;
  menu: Menu | null;
  past: BoardDoc[];
  future: BoardDoc[];
  save: SaveState;
  notice: string | null;
  /** Notes deleted on the Penpot page, waiting for an answer. */
  deleted: string[];
  prefs: Prefs;
  /** The search bar, what matches, and which one is shown. */
  find: { query: string; hits: string[]; at: number } | null;
  /** The link card whose video is on. */
  playing: string | null;
  paused: boolean;
  /** That video fills the window. */
  theater: boolean;
  /** Pictures in memory, by name: where to show them from, or that they are gone. */
  pixels: Record<string, string>;
  help: boolean;
  focus: boolean;
  pen: Pen;
  stamp: Stamp | null;
  /** Where the next one goes when the keyboard moved the ghost there. Without it, the ghost follows the mouse. */
  aim: { x: number; y: number } | null;
  /** The numbered colours are shown because the mouse is on the note tool. */
  strip: boolean;
  /** The type the number keys drop: whichever was used last. */
  hand: Kind;
  /** What was just dropped. As long as it is selected and empty, Tab changes its type. */
  dropped: string | null;
  /** Connecting with the keyboard: where the line starts. */
  linking: string | null;
  /** Shift is down with the pencil in hand: it erases for as long as that lasts. */
  rubbing: boolean;
  /** The template picker: a new board, or added to this one at a point. */
  /** Counts up when other things come onto the page, because the view moved over a big board. */
  inSight: number;
  gallery: { at: { x: number; y: number } | null; /** Opens on your own ones. */ own?: boolean } | null;
}

export const useBoard = create<State>(() => ({
  ready: false,
  theme: 'dark',
  themeChoice: 'auto',
  mode: 'full',
  boards: [],
  boardId: null,
  settings: false,
  leaving: new Set(),
  trash: [],
  doc: emptyDoc('Board'),
  selection: new Set(),
  edge: null,
  editing: null,
  tool: 'select',
  camera: { x: 0, y: 0, z: 1 },
  dragging: false,
  pill: false,
  menu: null,
  past: [],
  future: [],
  save: 'saved',
  notice: null,
  deleted: [],
  prefs: {},
  find: null,
  playing: null,
  paused: false,
  theater: false,
  pixels: {},
  help: false,
  focus: false,
  pen: { color: 'ink', width: 3, erase: false, shapes: false },
  stamp: null,
  aim: null,
  strip: false,
  hand: 'note',
  dropped: null,
  linking: null,
  rubbing: false,
  gallery: null,
  inSight: 0,
}));

export const get = useBoard.getState;
export const set = useBoard.setState;

const HISTORY = 200;

/** Applies an edit. Pass `quiet` for steps that belong to the previous undo step, such as typing. */
export function commit(doc: BoardDoc, quiet = false) {
  const s = get();
  if (doc === s.doc) return;
  set({
    doc: { ...doc, rev: s.doc.rev + 1 },
    ...(!quiet && { past: [...s.past.slice(-HISTORY), s.doc], future: [] }),
  });
}

function travel(from: 'past' | 'future', to: 'past' | 'future') {
  const s = get();
  const target = s[from].at(-1);
  if (!target) return;
  // Where the pictures are stored does not change by undoing something.
  const doc = { ...target, media: s.doc.media, rev: s.doc.rev + 1 };
  set({
    doc, [from]: s[from].slice(0, -1), [to]: [...s[to], s.doc], editing: null, edge: null,
    selection: new Set([...s.selection].filter((id) => doc.nodes[id])),
  });
}
export const undo = () => travel('past', 'future');
export const redo = () => travel('future', 'past');

export const select = (ids: Iterable<string>) => set({ selection: new Set(ids), edge: null });

const seen = new WeakMap<BoardDoc['nodes'], string[]>();
/** Everything that is not folded away, bottom first. The same list as long as the board is the same, so it must not be changed. */
export function visibleIds(doc: BoardDoc): string[] {
  let ids = seen.get(doc.nodes);
  if (!ids) {
    ids = Object.keys(doc.nodes);
    if (ids.some((id) => doc.nodes[id].collapsed)) ids = ids.filter((id) => !isHidden(doc, id));
    seen.set(doc.nodes, ids);
  }
  return ids;
}

let stripTimer = 0;
export function showStrip(on: boolean) {
  clearTimeout(stripTimer);
  if (on) set({ strip: true });
  // Time to get from the tool to the colours.
  else stripTimer = window.setTimeout(() => set({ strip: false }), 600);
}

/** The thing that was just dropped, if nothing else has happened since. */
export const freshDrop = (s: State) =>
  (s.dropped && !s.editing && !s.menu && s.selection.size === 1 && s.selection.has(s.dropped) && s.doc.nodes[s.dropped] && !s.doc.nodes[s.dropped].text ? s.dropped : null);

let noticeTimer = 0;
export function notify(message: string) {
  clearTimeout(noticeTimer);
  set({ notice: message });
  noticeTimer = window.setTimeout(() => set({ notice: null }), 4000);
}
