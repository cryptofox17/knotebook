import * as ops from '../shared/doc';
import { contains, curvePath, distance, linkCurve, overlaps, penBounds } from '../shared/geometry';
import { recognize } from '../shared/recognize';
import { COLORS, DEFAULT_COLOR, matOf, TEXT_SIZES } from '../shared/style';
import { fitting, fittingSet, type NamedColor, parseColors, shades } from '../shared/color';
import type { Style } from '../shared/format';
import { parseLinks } from '../shared/links';
import { STICKER_NAMES, type StickerName } from '../shared/stickers';
import { type Align, type BoardDoc, type ColorKey, isFixed, isMark, isSilent, type Kind, type Mat, type Paper, type Rect } from '../shared/model';
import { reveal, revealRect, show, toWorld } from './camera';
import { landing, park, pointer } from './landing';
import { isEmbedded, post, themeOf } from './host';
import { addLinks } from './links';
import { loadFont } from './measure';
import { commit, freshDrop, get, notify, select, set, undo, visibleIds, type Editing } from './store';

const only = () => (get().selection.size === 1 ? [...get().selection][0] : null);

/** Shows a new node and puts the cursor in it. */
function begin(id: string, passing = false, follow = true) {
  select([id]);
  set({ editing: { id, fresh: true, passing }, tool: 'select', pill: false, menu: null });
  // Something put under the cursor is in view already, and moving the board would pull it away from there.
  if (follow) reveal(id);
  park();
}

export function edit(id: string, extra: Partial<Editing> = {}) {
  const n = get().doc.nodes[id];
  if (!n || isSilent(n.kind) || ops.isNameless(n)) return;
  finish();
  select([id]);
  set({ editing: { id, ...extra }, pill: false, menu: null });
  reveal(id);
}

export function editEdge(id: string) {
  finish();
  set({ edge: id, selection: new Set(), editing: { id, edge: true }, pill: false, menu: null });
}

/**
 * Ends typing. A note that was only just made and never written in leaves again, as if it was never there.
 * `moving` is for going straight on to the next one: then empty ones stay, so a structure can be laid out first.
 */
export function finish(abandon = false, moving = false) {
  const { editing, doc, past } = get();
  if (!editing) return;
  set({ editing: null });
  const n = doc.nodes[editing.id];
  if (editing.prompt && n) {
    commit(ops.toPrompt(doc, n.id), true);
    // An empty placeholder is none, and then the usual rules for something empty hold.
    if (n.text.trim() || n.kind !== 'text') return;
  }
  // Only blank lines is nothing written.
  if (!editing.edge && n?.text && !n.text.trim()) commit(ops.update(get().doc, n.id, { text: '', aligns: undefined }), true);
  if (editing.edge || !n || n.text.trim() || n.tip || moving) return;
  if (n.kind !== 'text' && !editing.passing && !(abandon && editing.fresh && n.kind === 'topic')) return;
  const { parent } = n;
  commit(ops.removeNodes(get().doc, [n.id]), true);
  if (editing.fresh) set({ past: past.slice(0, -1) });
  select(parent ? [parent] : []);
}

export function child(of = only(), side?: 1 | -1) {
  if (!of) return;
  finish(false, true);
  const { doc } = get();
  if (!doc.nodes[of] || doc.nodes[of].kind === 'section' || isMark(doc.nodes[of].kind)) return;
  const made = ops.addChild(doc, of, { side });
  commit(made.doc);
  begin(made.id, true);
}

export function beside(id = only()) {
  if (!id) return;
  // After dropping a batch, this walks through the ones still empty.
  const next = batch.includes(id) && batch.find((b) => b !== id && blank(b));
  if (next) return edit(next);
  finish(false, true);
  if (!get().doc.nodes[id] || isMark(get().doc.nodes[id].kind)) return;
  const made = ops.addBeside(get().doc, id);
  commit(made.doc);
  begin(made.id, true);
}

/** Puts a new one with its middle at a point and starts typing. `quick` ones leave again if nothing is typed. */
export function place(kind: Kind, x: number, y: number, quick = false, follow = false) {
  finish();
  const made = ops.addNodeAt(get().doc, kind, x, y);
  commit(made.doc);
  remember(kind);
  begin(made.id, quick && ['note', 'card', 'topic'].includes(kind), follow);
}

/**
 * A letter key going down: one of that type is there at once, under the cursor or next to what is selected.
 * What happens next depends on the key. Letting go starts typing in it, holding on turns it into a stamp.
 */
export function put(kind: Kind): { id: string; exact: boolean } {
  finish();
  const at = landing(kind);
  const made = ops.addNodeAt(get().doc, kind, at.x, at.y);
  commit(made.doc);
  remember(kind);
  select([made.id]);
  set({ pill: false });
  return { id: made.id, exact: at.exact };
}

export function writeIn(id: string, follow: boolean, seed?: string) {
  const n = get().doc.nodes[id];
  if (!n) return;
  begin(id, ['note', 'card', 'topic'].includes(n.kind), follow);
  if (seed) set((s) => ({ editing: s.editing && { ...s.editing, seed } }));
}

/** The number keys go on with the type used last. */
export const TURN_INTO: Kind[] = ['note', 'card', 'topic', 'rect', 'ellipse', 'diamond', 'text'];
export const remember = (kind: Kind) => { if (TURN_INTO.includes(kind)) set({ hand: kind }); };

/** A section over an area someone dragged out, with whatever is in it. */
export function enclose(box: Rect) {
  finish();
  const made = ops.addNode(get().doc, 'section', box.x, box.y, area(box));
  commit(ops.pickUp(ops.settle(made.doc, [made.id]), made.id));
  begin(made.id, false, false);
}

/** Grows a new thought out of a node, already connected. */
function grow(from: string, x: number, y: number, side?: 1 | -1): string | null {
  const { doc } = get();
  const n = doc.nodes[from];
  if (!n) return null;
  if (ops.inMindMap(doc, from)) {
    const made = ops.addChild(doc, from, { side });
    commit(made.doc);
    return made.id;
  }
  const kind = n.kind === 'text' || isFixed(n.kind) ? 'note' : n.kind;
  const spot = freeSpot(x, y, n.w, n.h);
  const made = ops.addNodeAt(doc, kind, spot.x, spot.y, { color: n.kind === kind ? n.color : undefined, bw: n.kind === kind ? n.bw : undefined });
  commit(ops.connect(made.doc, from, made.id).doc);
  return made.id;
}

/** Pulls a line out of a node into empty space, and starts typing there. */
export function sprout(from: string, x: number, y: number, side?: 1 | -1, exact = false) {
  finish();
  if (get().doc.nodes[from] && ops.inMindMap(get().doc, from)) {
    if (!exact) return child(from, side);
    // Pulled out to a place: that is where it goes.
    const made = ops.addChild(get().doc, from, { side });
    commit(ops.placeBranch(made.doc, made.id, x, y));
    return begin(made.id, true);
  }
  const id = grow(from, x, y);
  if (id) begin(id);
}

/** Moves a connected note down until it does not cover another one. */
function freeSpot(x: number, y: number, w: number, h: number) {
  const nodes = Object.values(get().doc.nodes).filter((n) => n.kind !== 'section');
  for (let i = 0; i < 12; i++) {
    const hit = nodes.find((n) => overlaps(n, { x: x - w / 2, y: y - h / 2, w, h }));
    if (!hit) break;
    y = hit.y + hit.h + 24 + h / 2;
  }
  return { x, y };
}

export function link(from: string, to: string) {
  const made = ops.connect(get().doc, from, to);
  if (!made.id) return;
  commit(made.doc);
  // Say how they relate while it is fresh. Leaving it empty is fine.
  editEdge(made.id);
}

export function remove() {
  const { doc, selection, edge } = get();
  if (edge) {
    const { [edge]: _gone, ...edges } = doc.edges;
    commit({ ...doc, edges });
    return set({ edge: null });
  }
  if (!selection.size) return;
  const first = doc.nodes[[...selection][0]];
  // Stay in the flow: after deleting a branch, its neighbour or parent is selected.
  const peers = first?.parent ? ops.childrenOf(doc, first.parent) : [];
  const next = peers[peers.findIndex((p) => p.id === first.id) - 1]?.id ?? first?.parent;
  commit(ops.removeNodes(doc, selection));
  select(next && get().doc.nodes[next] ? [next] : []);
}

const each = (fn: (doc: ReturnType<typeof get>['doc'], id: string) => ReturnType<typeof get>['doc']) =>
  commit([...get().selection].reduce(fn, get().doc));

export function group() {
  const { doc, selection } = get();
  if (!selection.size) return;
  const made = ops.group(doc, selection);
  commit(made.doc);
  begin(made.id);
}

export function ungroup() {
  const { doc, selection } = get();
  const inside = Object.values(doc.nodes).filter((n) => n.group && selection.has(n.group)).map((n) => n.id);
  commit(ops.ungroup(doc, selection));
  select(inside);
}

/** Lines up what is in the selected sections, or lets it lie freely. */
export const flow = (to: 'row' | 'column' | undefined) => each((d, id) => ops.setFlow(d, id, to));
export const nameless = (on: boolean) => {
  each((d, id) => (d.nodes[id]?.kind === 'section' ? ops.update(d, id, { bare: on || undefined }) : d));
  const [id] = get().selection;
  if (!on && get().selection.size === 1) begin(id);
};

export function outdent(id = only()) {
  if (!id) return;
  commit(ops.outdent(get().doc, id));
}

export function flip(id: string) {
  const { doc } = get();
  const e = doc.edges[id];
  if (e) commit({ ...doc, edges: { ...doc.edges, [id]: { ...e, from: e.to, to: e.from } } });
}

export function insert(starter: ops.Starter, x: number, y: number) {
  finish();
  const made = ops.insertStarter(get().doc, starter, x, y);
  commit(made.doc);
  select(made.ids);
  show(made.ids);
}

export async function setFont(font: string) {
  await loadFont(font);
  commit(ops.relayout({ ...get().doc, font }));
}
export const setAlign = (align: Align) => commit(ops.relayout({ ...get().doc, align }));
/** Another pattern on the same colour. */
export const setPaper = (paper: Paper) => {
  const { doc, prefs } = get();
  commit({ ...doc, paper, mat: matOf(doc, prefs, themeOf(get())) ?? 'paper' });
};
/** Its lines fainter or stronger. */
export const setLines = (lines: number, live = false) => commit({ ...get().doc, lines }, live);
/** Another colour under the same pattern. */
export const setMat = (mat: Mat, live = false) => commit({ ...get().doc, mat }, live);
export const setHand = (hand: boolean) => commit(ops.relayout({ ...get().doc, hand }));

export const recolor = (color: ColorKey) => {
  each((d, id) => ops.update(d, id, { color, tint: undefined, ...(d.nodes[id]?.strokes && { strokes: d.nodes[id].strokes!.map((s) => ({ ...s, color })) }) }));
};
/** A colour of someone's own. `mixing` is while the picker is still open: that is one step to undo. */
export function tint(hex: string, live = false) {
  const { doc, selection } = get();
  const own = hex.toUpperCase() as `#${string}`;
  commit([...selection].reduce((d, id) => ops.update(d, id, { tint: own, ...(d.nodes[id]?.strokes && { strokes: d.nodes[id].strokes!.map((s) => ({ ...s, color: own })) }) }), doc), live && mixing);
  mixing = live;
}
/** The colours made for this board: on notes and shapes, and the swatches lying on it. The presets are always there as well. */
export function ownColors(doc: BoardDoc): string[] {
  const found = Object.values(doc.nodes).reverse().flatMap((n) => [n.tint, n.kind === 'color' ? n.hex : undefined]).filter((h): h is string => !!h);
  return [...new Set(found.map((h) => h.toUpperCase()))].slice(0, 7);
}
export const outline = (on: boolean) => each((d, id) => (d.nodes[id] && ops.canLine(d.nodes[id]) ? ops.update(d, id, { line: on === !!ops.lookOf(ops.update(d, id, { line: undefined }), id).stroke ? undefined : on }) : d));
export const tidy = () => { const [id] = get().selection; if (id) commit(ops.tidy(get().doc, id)); };
export const reshape = (kind: Kind) =>
  each((d, id) => (!d.nodes[id] || isFixed(d.nodes[id].kind) ? d : ops.turnInto(d, id, kind)));
export const format = (style: Style) => each((d, id) => ops.format(d, id, style));
export const align = (to: Align) => each((d, id) => ops.alignText(d, id, to));
/** Letters in one of the named sizes, on everything selected that has text. */
export const textSize = (size: number | undefined) => each((d, id) => (ops.canSize(d.nodes[id]) ? ops.update(d, id, { size }) : d));
export function nextSize(by: 1 | -1) {
  const n = [...get().selection].map((id) => get().doc.nodes[id]).find((q) => q && ops.canSize(q));
  if (!n) return;
  const at = TEXT_SIZES.findIndex((t) => t.size === n.size);
  textSize(TEXT_SIZES[Math.max(0, Math.min(TEXT_SIZES.length - 1, (at < 0 ? 1 : at) + by))].size);
}

/** Whether what is selected, or being typed in, shows a placeholder of someone's own or is one being written. */
export const promptable = (id: string) => { const n = get().doc.nodes[id]; return !!n && ops.canPrompt(n); };
/** Writes the placeholder of something, the way its text is written. */
export function editPrompt(id: string) {
  if (!promptable(id)) return;
  finish();
  if (!get().doc.nodes[id]) return;
  // Back to text for as long as it is worked on. Together that is one step to undo.
  commit(ops.fromPrompt(get().doc, id));
  edit(id, { prompt: true });
}
/** The button in the bar while typing: is this text, or what stands there until there is text? */
export function togglePrompt() {
  const { editing } = get();
  if (!editing || editing.edge || !promptable(editing.id)) return;
  const n = get().doc.nodes[editing.id];
  if (!editing.prompt && !n.text.trim() && n.tip) return editPrompt(n.id);
  set({ editing: { ...editing, prompt: !editing.prompt } });
}
/** What is written on these becomes their placeholder. */
export const makePrompts = () => each((d, id) => (d.nodes[id]?.text.trim() ? ops.toPrompt(d, id) : d));

export const collapse = (id: string) => commit(ops.update(get().doc, id, { collapsed: !get().doc.nodes[id].collapsed }));

export function gather() {
  const made = ops.gather(get().doc, [...get().selection]);
  commit(made.doc);
  edit(made.id);
}

export function duplicate() {
  const made = ops.duplicate(get().doc, get().selection);
  commit(made.doc);
  select(made.ids);
}

export function nudge(dx: number, dy: number) {
  const { doc, selection } = get();
  if (!selection.size) return;
  const [id] = selection;
  commit((selection.size === 1 && ops.swap(doc, id, dx, dy)) || ops.drop(doc, [...selection], dx, dy, null));
}

/** Arrow keys: along the branches inside a mind map, otherwise to the nearest thing that way. */
export function walk(key: Arrow, more = false) {
  const { doc, selection } = get();
  park();
  const id = [...selection].at(-1);
  const n = id && doc.nodes[id];
  if (!n) {
    // Nothing selected yet: start with what is in the middle of the screen.
    const p = toWorld(innerWidth / 2, innerHeight / 2);
    const off = (q: string) => Math.hypot(doc.nodes[q].x + doc.nodes[q].w / 2 - p.x, doc.nodes[q].y + doc.nodes[q].h / 2 - p.y);
    const first = visibleIds(doc).filter((q) => doc.nodes[q].kind !== 'section').sort((a, b) => off(a) - off(b))[0];
    if (first) { select([first]); reveal(first); }
    return;
  }
  const [vx, vy] = WAY[key];
  let target: string | undefined;
  if (vx && (n.parent || ops.childrenOf(doc, id).length)) {
    const kids = n.collapsed ? [] : ops.childrenOf(doc, id).filter((c) => (ops.sideOf(doc, c.id) === vx));
    const outward = !n.parent || ops.sideOf(doc, id) === vx;
    target = outward ? kids[Math.floor((kids.length - 1) / 2)]?.id : n.parent;
  }
  if (!target) {
    const [cx, cy] = [n.x + n.w / 2, n.y + n.h / 2];
    let best = Infinity;
    for (const o of Object.values(doc.nodes)) {
      // A sticker belongs to what it is on, so the arrows go from thing to thing.
      if (o.on || selection.has(o.id) || ops.isHidden(doc, o.id) || (o.kind === 'section') !== (n.kind === 'section')) continue;
      const [dx, dy] = [o.x + o.w / 2 - cx, o.y + o.h / 2 - cy];
      const ahead = dx * vx + dy * vy;
      const aside = Math.abs(dx * vy) + Math.abs(dy * vx);
      const score = ahead + aside * 2.5;
      if (ahead > 4 && score < best) [best, target] = [score, o.id];
    }
  }
  if (!target) return;
  select(more ? [...selection, target] : [target]);
  reveal(target);
}

// ---- batches: things dropped or drawn first and written in later ----------

let batch: string[] = [];
const blank = (id: string) => !!get().doc.nodes[id] && !get().doc.nodes[id].text.trim() && !isSilent(get().doc.nodes[id].kind);

/** From here on, Space or a click drops one after another. `aim` is where the first goes, or null for under the mouse. */
export function startStamp(kind: Kind, color?: ColorKey, aim: { x: number; y: number } | null = null) {
  startBatch();
  way = [1, 0];
  remember(kind);
  set({ tool: kind, stamp: { kind, color }, aim, strip: false, pill: false, menu: null, edge: null, selection: new Set() });
}

/** Holding a letter key: what was just put there becomes the ghost of the first one. */
export function holdToStamp(id: string, exact: boolean) {
  const { doc, past } = get();
  const n = doc.nodes[id];
  if (!n) return;
  commit(ops.removeNodes(doc, [id]), true);
  set({ past: past.slice(0, -1) });
  if (!exact) park();
  startStamp(n.kind, undefined, exact ? null : { x: n.x + (n.kind === 'text' ? ops.TEXT_START : n.w / 2), y: n.y + n.h / 2 });
}

const blanks = new Map<string, { w: number; h: number }>();
/** The exact size a new one will have, so the ghost does not promise something else. */
export function blankSize(kind: Kind) {
  const { font, hand } = get().doc;
  const key = `${kind}|${font}|${hand}`;
  let size = blanks.get(key);
  if (!size) {
    const made = ops.addNode({ ...ops.emptyDoc(''), font, hand }, kind, 0, 0);
    const { w, h } = made.doc.nodes[made.id];
    blanks.set(key, (size = { w, h }));
  }
  return size;
}

/** The direction the ghost moves on in after a drop: the one it was last sent in. */
let way: readonly [number, number] = [1, 0];
export const aimPoint = () => get().aim ?? toWorld(pointer.x, pointer.y);

function dropStamp(x: number, y: number) {
  const { stamp: s, doc } = get();
  if (!s) return;
  const made = ops.addNodeAt(doc, s.kind, x, y, s.kind === 'sticker' ? { sticker: s.sticker } : { color: s.color });
  commit(made.doc);
  batch.push(made.id);
}

/** A click drops it right there, and the ghost stays with the mouse. */
export function stamp(x: number, y: number) {
  dropStamp(x, y);
  set({ aim: null });
}

/** Space drops it where the ghost is. The ghost then moves on to the next free place, until the mouse takes it back. */
export function stampHere() {
  const { stamp: s, aim } = get();
  if (!s) return;
  const at = aimPoint();
  dropStamp(at.x, at.y);
  // Under the mouse a sticker stays there. Sent on by the arrows, it makes a row.
  if (s.kind === 'section' || (s.kind === 'sticker' && !aim)) return;
  if (s.kind === 'sticker') return aimAt({ x: at.x + way[0] * STICKER_STEP * 2, y: at.y + way[1] * STICKER_STEP * 2 });
  const size = blankSize(s.kind);
  const next = { ...at };
  const others = Object.values(get().doc.nodes).filter((n) => n.kind !== 'section');
  do {
    next.x += way[0] * (size.w + STAMP_GAP);
    next.y += way[1] * (size.h + STAMP_GAP);
  } while (others.some((o) => overlaps(o, { x: next.x - size.w / 2, y: next.y - size.h / 2, ...size })));
  // With a hand on the mouse, the board stays still: sliding it would move the place being aimed at.
  aimAt(next, !!aim);
}
const STAMP_GAP = 24;
/** Stickers go on things, so the arrows place them more finely. */
const STICKER_STEP = 24;

function aimAt(p: { x: number; y: number }, follow = true) {
  const { stamp: s } = get();
  if (!s) return;
  const size = blankSize(s.kind);
  park();
  set({ aim: p });
  if (follow) revealRect({ x: p.x - size.w / 2, y: p.y - size.h / 2, ...size });
}

/** Arrows move the ghost by one whole place, with Shift by a little. */
export function moveStamp(key: Arrow, little: boolean) {
  const { stamp: s } = get();
  if (!s) return;
  const size = blankSize(s.kind);
  const at = aimPoint();
  way = WAY[key];
  if (s.kind === 'sticker') return aimAt({ x: at.x + way[0] * (little ? 4 : STICKER_STEP), y: at.y + way[1] * (little ? 4 : STICKER_STEP) });
  aimAt({ x: at.x + way[0] * (little ? STAMP_GAP : size.w + STAMP_GAP), y: at.y + way[1] * (little ? STAMP_GAP : size.h + STAMP_GAP) });
}

export const stampColor = (color: ColorKey) => set((s) => ({ stamp: s.stamp && { ...s.stamp, color } }));
export function nextColor(step: 1 | -1) {
  const { stamp: s } = get();
  if (s?.kind === 'sticker') return stampSticker(STICKER_NAMES[(STICKER_NAMES.indexOf(s.sticker ?? lastSticker) + step + STICKER_NAMES.length) % STICKER_NAMES.length]);
  if (s) stampColor(COLORS[(COLORS.indexOf(s.color ?? DEFAULT_COLOR[s.kind]) + step + COLORS.length) % COLORS.length]);
}

/** Drops one without typing. It stays selected, so Tab, Enter and the arrows go on from it. */
export function dropAt(kind: Kind, color: ColorKey | undefined, x: number, y: number, follow = false) {
  finish();
  // One after another counts as a batch, to be written in afterwards.
  if (!freshDrop(get())) batch = [];
  const made = ops.addNodeAt(get().doc, kind, x, y, { color });
  commit(made.doc);
  batch.push(made.id);
  remember(kind);
  select([made.id]);
  set({ dropped: made.id, pill: false });
  if (follow) reveal(made.id);
  park();
}

/** A number key: one in that colour. */
export function toss(color: ColorKey) {
  const { hand } = get();
  const at = landing(hand);
  dropAt(hand, color, at.x, at.y, !at.exact);
}

/** Tab, right after dropping one: note, card, mind map, box and so on. */
export function turn(step: 1 | -1) {
  const s = get();
  const next = (kind: Kind) => TURN_INTO[(TURN_INTO.indexOf(kind) + step + TURN_INTO.length) % TURN_INTO.length];
  const id = freshDrop(s);
  if (id) turnTo(next(s.doc.nodes[id].kind));
}
export function turnTo(kind: Kind) {
  const s = get();
  const id = freshDrop(s);
  if (id) {
    commit(ops.turnInto(s.doc, id, kind), true);
    remember(kind);
  } else if (s.stamp) holdKind(kind);
  else remember(kind);
}
export const holdKind = (kind: Kind) => {
  remember(kind);
  set((s) => ({ tool: kind, stamp: { ...s.stamp, kind } }));
};

type Arrow = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';
const WAY = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as const;

/** Cmd+arrow: another one on that side, ready to type. In a mind map that means a branch or a neighbour. */
export function extend(key: Arrow, id = only()) {
  const n = id && get().doc.nodes[id];
  if (!n || n.kind === 'section' || isMark(n.kind)) return;
  finish(false, true);
  const { doc } = get();
  const [vx, vy] = WAY[key];
  const map = ops.inMindMap(doc, id);
  if (map && vx) {
    // Back towards the root there is nothing to add, so go there instead.
    if (n.parent && ops.sideOf(doc, id) !== vx) return edit(n.parent);
    return child(id, n.parent ? undefined : (vx as 1 | -1));
  }
  const made = map && n.parent ? ops.addChild(doc, n.parent, vy > 0 ? { after: id } : { before: id }) : ops.addToward(doc, id, vx, vy);
  commit(made.doc);
  begin(made.id, true);
}

/** Connects two things without the mouse: L, walk to the other one, Enter. */
export function startLink() {
  const id = only();
  if (!id || get().doc.nodes[id].kind === 'section') return;
  set({ linking: id, pill: false });
  notify('Use the arrows to get to the other one, then press Enter.');
}
export function endLink() {
  const { linking } = get();
  const to = only();
  set({ linking: null, notice: null });
  if (linking && to && to !== linking) link(linking, to);
}

/** Alt+Shift+arrow: bigger or smaller. */
export function stretch(dw: number, dh: number) {
  each((d, id) => {
    const n = d.nodes[id];
    if (!n || ['topic', 'text'].includes(n.kind) || isSilent(n.kind)) return d;
    return ops.update(d, id, { bw: Math.max(80, n.w + dw), bh: Math.max(40, n.h + dh), ...(n.kind === 'section' && { bx: n.x, by: n.y }) });
  });
}

export function startBatch() {
  finish();
  batch = [];
}

/** Selects what was just made, ready to be moved together or written in. */
export function endBatch() {
  const { doc } = get();
  batch = batch.filter((id) => doc.nodes[id]);
  set({ stamp: null, aim: null, strip: false, tool: 'select' });
  if (!batch.length) return;
  select(batch);
  if (batch.filter(blank).length > 1) notify(`Press Enter to write in them, ${ENTER_NEXT} for the next one.`);
}
const ENTER_NEXT = /Mac/.test(navigator.platform) ? '⌘Enter' : 'Ctrl+Enter';

/** Enter: type in what is selected. After dropping several, or with several selected, start with the first empty one. */
export function write() {
  const s = get();
  if (s.selection.size > 1) batch = [...s.selection];
  const first = s.selection.size > 1 || freshDrop(s) ? batch.find(blank) : only();
  if (first) edit(first);
}

/** What a rough drawing stands for: its clean outline, and what to do when it is accepted. */
export function understand(raw: { x: number; y: number }[]): { d: string; run: () => void } | null {
  const guess = recognize(raw);
  if (!guess) return null;
  const { doc, camera, pen } = get();
  const color = pen.color === 'ink' ? undefined : pen.color;
  const near = 18 / camera.z;

  if (guess.kind === 'line') {
    const at = (p: { x: number; y: number }) => visibleIds(doc).findLast((id) => {
      const n = doc.nodes[id];
      return n.kind !== 'section' && !isMark(n.kind) && contains({ x: n.x - near, y: n.y - near, w: n.w + near * 2, h: n.h + near * 2 }, p.x, p.y);
    });
    const [from, to] = [at(guess.from), at(guess.to)];
    if (!from || from === to) return null;
    const a = doc.nodes[from];
    if (to) {
      return {
        d: curvePath(linkCurve(a, doc.nodes[to])),
        run() {
          const made = ops.connect(get().doc, from, to);
          if (made.id) commit(made.doc);
          else notify('Those two are already connected.');
        },
      };
    }
    // A line that wanders off is a drawing. A clear stroke out of a note pulls a new one out.
    if (guess.straight < 0.85 || distance(a, { ...guess.to, w: 0, h: 0 }) < 40) return null;
    const { x, y } = guess.to;
    const size = { w: Math.min(a.w, 176), h: Math.min(a.h, 176) };
    return {
      d: curvePath(linkCurve(a, { x: x - size.w / 2, y: y - size.h / 2, ...size })),
      run() {
        const id = grow(from, x, y, x < a.x + a.w / 2 ? -1 : 1);
        if (id) batch.push(id);
      },
    };
  }

  const { box, kind } = guess;
  const inside = Object.values(doc.nodes).filter((n) => !n.parent && !isMark(n.kind) && covers(box, n) > 0.7);
  if (inside.length || (kind === 'rect' && box.w >= 420 && box.h >= 300)) {
    return {
      d: rectPath(box),
      run() {
        const made = ops.addNode(get().doc, 'section', box.x, box.y, { color, ...area(box) });
        commit(ops.pickUp(ops.settle(made.doc, [made.id]), made.id));
        batch.push(made.id);
      },
    };
  }
  const [w, h] = [Math.max(80, Math.round(box.w)), Math.max(50, Math.round(box.h))];
  return {
    d: kind === 'rect' ? rectPath(box) : kind === 'ellipse' ? ellipsePath(box) : diamondPath(box),
    run() {
      const made = ops.addNodeAt(get().doc, kind, box.x + box.w / 2, box.y + box.h / 2, { bw: w, bh: h, color });
      commit(made.doc);
      batch.push(made.id);
    },
  };
}

const area = (b: Rect) => ({ bx: Math.round(b.x), by: Math.round(b.y), bw: Math.round(b.w), bh: Math.round(b.h) });
/** How much of `n` lies inside `box`, from 0 to 1. */
const covers = (box: Rect, n: Rect) =>
  (Math.max(0, Math.min(box.x + box.w, n.x + n.w) - Math.max(box.x, n.x)) * Math.max(0, Math.min(box.y + box.h, n.y + n.h) - Math.max(box.y, n.y))) / (n.w * n.h);
const rectPath = (b: Rect) => `M${b.x},${b.y} h${b.w} v${b.h} h${-b.w} Z`;
const diamondPath = (b: Rect) => `M${b.x + b.w / 2},${b.y} l${b.w / 2},${b.h / 2} l${-b.w / 2},${b.h / 2} l${-b.w / 2},${-b.h / 2} Z`;
const ellipsePath = (b: Rect) => `M${b.x},${b.y + b.h / 2} a${b.w / 2},${b.h / 2} 0 1 0 ${b.w},0 a${b.w / 2},${b.h / 2} 0 1 0 ${-b.w},0`;

let copied: { text: string; clip: ops.Clip } | null = null;

export function copy(data: DataTransfer | null) {
  const { doc, selection } = get();
  if (!selection.size || !data) return false;
  copied = { text: ops.toOutline(doc, selection), clip: ops.clip(doc, selection) };
  data.setData('text/plain', copied.text);
  return true;
}

/** Swatches where new things go, or around a point. */
export function addColors(colors: NamedColor[], at?: { x: number; y: number }, title?: string) {
  finish();
  const spot = at ? { ...at, exact: true } : landing('color');
  const made = ops.addSwatches(get().doc, colors, spot.x - 66, spot.y - 66, title);
  commit(made.doc);
  select(made.section ? [made.section] : made.ids);
  set({ pill: true });
  park();
  if (!spot.exact || made.ids.length > 1) show(made.ids);
  return made.ids;
}

/**
 * K: a colour to play with. It goes with the ones that are there, the selected one most of all. Tab rolls again,
 * Enter or # types a code over it.
 */
export function newColor(at?: { x: number; y: number }) {
  const { doc, selection } = get();
  const chosen = new Set(swatchesIn(selection).map((n) => n.id));
  const others = Object.values(doc.nodes).filter((n) => n.kind === 'color' && n.hex).sort((a, b) => Number(chosen.has(a.id)) - Number(chosen.has(b.id)));
  addColors([{ hex: fitting(others.map((n) => n.hex!)) }], at);
}

let rolled = -1;
/** Tab on swatches: other colours, that go together and with the rest of the board. */
export function roll(back = false) {
  const { doc, selection } = get();
  if (back) {
    if (doc.rev === rolled) undo();
    return;
  }
  const list = swatchesIn(selection);
  if (!list.length) return;
  const mine = new Set(list.map((n) => n.id));
  // Only what is nearby counts: the same section, or all loose ones.
  const others = Object.values(doc.nodes).filter((n) => n.kind === 'color' && n.hex && !mine.has(n.id) && n.group === list[0].group).map((n) => n.hex!);
  const fresh = fittingSet(list.length, others);
  commit(list.reduce((d, n, i) => ops.setHex(d, n.id, fresh[i]), doc));
  rolled = get().doc.rev;
}
/** Whether Tab rolls colours for what is selected. */
export const rolls = () => {
  const { doc, selection } = get();
  return selection.size > 0 && [...selection].every((id) => ['color', 'section'].includes(doc.nodes[id]?.kind)) && swatchesIn(selection).length > 0;
};

let lastSticker: StickerName = STICKER_NAMES[0];
/** The sticker in your hand. You see it before it sticks, and it stays in your hand for the next one. */
export function startSticker(aim: { x: number; y: number } | null = null) {
  startStamp('sticker', undefined, aim);
  set((s) => ({ stamp: s.stamp && { ...s.stamp, sticker: lastSticker } }));
}
export function stampSticker(sticker: StickerName) {
  lastSticker = sticker;
  set((s) => ({ stamp: s.stamp && { ...s.stamp, sticker } }));
}
/** X: with something selected and the mouse at rest it goes on the corner of that. Otherwise you aim it first. */
export function stickerKey() {
  const spot = landing('sticker');
  if (!spot.exact && get().selection.size) return newSticker();
  startSticker(spot.exact ? null : spot);
}
/** Puts one at a point, or on the corner of what is selected. Tab changes it. */
export function newSticker(at?: { x: number; y: number }) {
  finish();
  const { doc, selection } = get();
  const last = doc.nodes[[...selection].at(-1) ?? ''];
  const under = last && (ops.hostOfSticker(doc, last) ?? last);
  const spot = at ?? landing('sticker');
  const corner = !at && under && !(spot as { exact?: boolean }).exact && under.kind !== 'section' && under.kind !== 'sticker';
  // Several on the same thing line up from the corner inwards.
  const there = corner ? Object.values(doc.nodes).filter((n) => n.on === under.id).length : 0;
  const { x, y } = corner ? { x: Math.max(under.x + 8, under.x + under.w - 6 - there * 44), y: under.y + 2 } : spot;
  const made = ops.addNodeAt(doc, 'sticker', x, y, { sticker: lastSticker });
  commit(made.doc);
  select([made.id]);
  set({ pill: true });
  park();
}
/** A timer or a dice, under the mouse or beside what is selected. */
export function newWidget(kind: 'timer' | 'dice', at?: { x: number; y: number }) {
  finish();
  const spot = at ?? landing(kind);
  const made = ops.addNodeAt(get().doc, kind, spot.x, spot.y);
  commit(made.doc);
  select([made.id]);
  set({ pill: true });
  park();
}
/** Tools with nothing to aim: a click makes one at once. */
export const MAKE: Partial<Record<Kind | 'select', (at?: { x: number; y: number }) => void>> = {
  color: newColor, sticker: (at) => (at ? newSticker(at) : startSticker()), timer: (at) => newWidget('timer', at), dice: (at) => newWidget('dice', at),
};
export const stickersIn = (ids: Iterable<string>) => [...ids].map((id) => get().doc.nodes[id]).filter((n) => n?.kind === 'sticker');
export function setSticker(sticker: StickerName) {
  lastSticker = sticker;
  commit(stickersIn(get().selection).reduce((d, n) => ops.update(d, n.id, { sticker }), get().doc));
}
export function nextSticker(by: 1 | -1) {
  const now = stickersIn(get().selection)[0]?.sticker ?? lastSticker;
  setSticker(STICKER_NAMES[(STICKER_NAMES.indexOf(now) + by + STICKER_NAMES.length) % STICKER_NAMES.length]);
}

export const swatchesIn = (ids: Iterable<string>) => {
  const { doc } = get();
  const all = ops.movingSet(doc, ids);
  return Object.values(doc.nodes).filter((n) => all.has(n.id) && n.kind === 'color' && n.hex).sort((a, b) => a.y - b.y || a.x - b.x);
};

export function shadesOf(id: string) {
  const { doc } = get();
  const n = doc.nodes[id];
  if (!n?.hex) return;
  const name = ops.swatchName(n);
  const label = name === n.hex ? '' : `${name} `;
  const list = shades(n.hex).map((s) => ({ name: `${label}${s.step}`, hex: s.hex }));
  const at = ops.clearBelow(doc, n.group && doc.nodes[n.group] ? n.group : id, list.length);
  const made = ops.addSwatches(doc, list, at.x, at.y, `${name} shades`);
  commit(made.doc);
  if (made.section) select([made.section]);
  show(made.ids);
}

let mixing = false;
/** The picker reports every little move. Together they are one step to undo. */
export function mixColor(hex: string) {
  const { doc, selection } = get();
  commit([...selection].reduce((d, id) => ops.setHex(d, id, hex.toUpperCase()), doc), mixing);
  mixing = true;
}
export const mixed = () => { mixing = false; };

export function toPenpot(ids: Iterable<string>, to: 'library' | 'tokens') {
  const list = swatchesIn(ids);
  if (!list.length) return;
  if (!isEmbedded) return notify('This works when the board is open in Penpot.');
  const [first] = [...ids].map((id) => get().doc.nodes[id]);
  const section = first?.kind === 'section' ? first : first?.group ? get().doc.nodes[first.group] : undefined;
  post({ type: 'library', to, group: section?.text.trim() || get().doc.name, colors: list.map((n) => ({ name: ops.swatchName(n), hex: n.hex! })) });
}

export function pasteText(text: string, x: number, y: number) {
  const colors = copied?.text === text ? null : parseColors(text);
  if (colors) return void addColors(colors);
  const links = copied?.text === text ? null : parseLinks(text);
  if (links) return addLinks(links);
  const { doc } = get();
  const id = only();
  const parent = id && ops.inMindMap(doc, id) ? id : null;
  const items = ops.parseOutline(text);
  if (!items.length) return;
  const made = copied?.text === text ? ops.paste(doc, copied.clip, x, y, parent) : ops.addOutline(doc, items, parent, x, y);
  commit(made.doc);
  select(made.ids);
}

// ---- pencil --------------------------------------------------------------

let sketch: string | null = null;
const NEAR = 80;

/** Lines drawn close together in one go become one sketch, which then moves as a whole. */
export function pencil(p: number[]) {
  const { doc, pen } = get();
  const box = penBounds(p);
  const last = sketch ? doc.nodes[sketch] : undefined;
  const made = ops.addStroke(doc, { p, color: pen.color, width: pen.width }, last && distance(last, box) < NEAR ? last.id : null);
  sketch = made.id;
  commit(made.doc);
}
export const endSketch = () => { sketch = null; };
/** Puts the pencil away and selects the shapes made with it. */
export function endPencil() {
  endSketch();
  endBatch();
}
export const rub = (id: string, index: number, quiet: boolean) => commit(ops.removeStroke(get().doc, id, index), quiet);
